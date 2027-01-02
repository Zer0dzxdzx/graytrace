"""案件存取。每个方法都要说清是谁的案件，漏传会直接报错；别人的案件当作不存在。"""

from __future__ import annotations

import json
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

from backend.cases.errors import CaseBusy, CaseConflict, CaseNotFound, InvalidCase
from backend.cases.models import (
    AnalysisCase,
    CaseAction,
    CaseEvent,
    CaseListItem,
    CaseProgress,
    DecisionRequest,
    ReviewDecision,
    TopRisk,
)
from backend.cases.review import apply_decision, summarize
from backend.cases.schema import ensure_schema, read_decisions, write_summary
from backend.cases.snapshot import check_snapshot, read_snapshot
from backend.core.safety import mask_sensitive_text

MAX_CASES_PER_OWNER = 50
DEFAULT_TTL_DAYS = 7
SWEEP_EVERY = timedelta(hours=1)
# 几十个人同时存时排队等写锁，最多等这么多秒
LOCK_TIMEOUT = 30


class CaseRepository:
    def __init__(self, db_path: Path, ttl_days: int = DEFAULT_TTL_DAYS) -> None:
        self._db_path = db_path
        self._ttl_days = ttl_days
        self._next_sweep = datetime.min.replace(tzinfo=timezone.utc)
        db_path.parent.mkdir(parents=True, exist_ok=True)

    def create(self, owner: str, title: str, analysis_snapshot: dict[str, Any]) -> AnalysisCase:
        snapshot, snapshot_json = check_snapshot(analysis_snapshot)
        summary = summarize(snapshot, [])
        self._remove_expired(owner)
        case_id, now = uuid4().hex, _now()
        with self._transaction("IMMEDIATE") as conn:
            count = conn.execute("SELECT COUNT(*) FROM cases WHERE owner = ?", (owner,)).fetchone()[0]
            if count >= MAX_CASES_PER_OWNER:
                raise CaseConflict(f"最多存 {MAX_CASES_PER_OWNER} 个案件，先删几个再存")
            conn.execute(
                """
                INSERT INTO cases
                    (id, owner, title, status, analysis_snapshot_json, review_decisions_json, created_at, updated_at)
                VALUES (?, ?, ?, 'new', ?, '[]', ?, ?)
                """,
                (case_id, owner, mask_sensitive_text(title), snapshot_json, now.isoformat(), now.isoformat()),
            )
            write_summary(conn, case_id, summary)
            _add_event(conn, case_id, now, "created")
        # 读出来要拆开整份结果，比较慢，放在写锁外面，别让后面的人等
        return self.get(owner, case_id)

    def list_items(self, owner: str) -> list[CaseListItem]:
        self._remove_expired(owner)
        with self._transaction("DEFERRED") as conn:
            rows = conn.execute(
                """
                SELECT id, title, status, created_at, updated_at, closed_at, report_id, message_count,
                       suspicious_count, high_count, open_count, open_high_count, unread_count,
                       failed_count, missed_count, top_risk_json
                FROM cases WHERE owner = ? ORDER BY updated_at DESC, rowid DESC
                """,
                (owner,),
            ).fetchall()
        return [_list_item(row) for row in rows]

    def get(self, owner: str, case_id: str) -> AnalysisCase:
        with self._transaction("DEFERRED") as conn:
            return self._read_case(conn, owner, case_id)

    def rename(self, owner: str, case_id: str, title: str) -> CaseProgress:
        title = mask_sensitive_text(title)
        with self._transaction("IMMEDIATE") as conn:
            if self._row(conn, owner, case_id)["title"] != title:
                now = _now()
                conn.execute(
                    "UPDATE cases SET title = ?, updated_at = ? WHERE id = ?", (title, now.isoformat(), case_id)
                )
                _add_event(conn, case_id, now, "renamed", note=title)
            return self._read_progress(conn, owner, case_id)

    def decide(self, owner: str, case_id: str, request: DecisionRequest) -> CaseProgress:
        request = request.model_copy(update={"note": mask_sensitive_text(request.note)})
        with self._transaction("IMMEDIATE") as conn:
            row = self._row(conn, owner, case_id)
            if row["status"] == "closed":
                raise CaseConflict("已结案，重新打开才能改")
            snapshot = read_snapshot(row["analysis_snapshot_json"])
            if not snapshot.has_target(request.target_type, request.target_id):
                raise InvalidCase("这个案件里没有这条材料或对象")
            before, now = read_decisions(row), _now()
            after = apply_decision(before, request, now)
            if after != before:
                _save_decisions(conn, case_id, now, after)
                write_summary(conn, case_id, summarize(snapshot, after))
                _add_decision_event(conn, case_id, now, request)
            return self._read_progress(conn, owner, case_id)

    def close(self, owner: str, case_id: str) -> CaseProgress:
        with self._transaction("IMMEDIATE") as conn:
            row, now = self._row(conn, owner, case_id), _now()
            if row["open_count"]:
                raise CaseConflict(f"还有 {row['open_count']} 条风险没判，判完才能结案")
            if row["status"] != "closed":
                conn.execute(
                    "UPDATE cases SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ?",
                    (now.isoformat(), now.isoformat(), case_id),
                )
                _add_event(conn, case_id, now, "closed")
            return self._read_progress(conn, owner, case_id)

    def reopen(self, owner: str, case_id: str) -> CaseProgress:
        with self._transaction("IMMEDIATE") as conn:
            if self._row(conn, owner, case_id)["status"] == "closed":
                now = _now()
                conn.execute(
                    "UPDATE cases SET status = 'in_review', closed_at = NULL, updated_at = ? WHERE id = ?",
                    (now.isoformat(), case_id),
                )
                _add_event(conn, case_id, now, "reopened")
            return self._read_progress(conn, owner, case_id)

    def delete(self, owner: str, case_id: str) -> None:
        """案件的记录跟着一起删，见表里的 ON DELETE CASCADE。"""
        with self._transaction("IMMEDIATE") as conn:
            if not conn.execute("DELETE FROM cases WHERE id = ? AND owner = ?", (case_id, owner)).rowcount:
                raise CaseNotFound

    def sweep(self) -> None:
        """删掉所有人太久没动的案件。启动时跑一次，之后每小时顺便跑一次。"""
        self._next_sweep = _now() + SWEEP_EVERY
        self._delete_expired("owner <> ''")

    def _remove_expired(self, owner: str) -> None:
        """平时只看这位访客的。owner 为空的是旧案件，或者本机自己用的，永远不自动删。"""
        if _now() >= self._next_sweep:
            self.sweep()
        elif owner:
            self._delete_expired("owner = ?", owner)

    def _delete_expired(self, whose: str, *owner: str) -> None:
        expired = f"FROM cases WHERE {whose} AND updated_at < ?"
        values = (*owner, self._oldest_kept())
        # 先看有没有，没有就不占写锁：每次打开列表都会走到这里
        with self._transaction("DEFERRED") as conn:
            if conn.execute(f"SELECT 1 {expired} LIMIT 1", values).fetchone() is None:
                return
        with self._transaction("IMMEDIATE") as conn:
            conn.execute(f"DELETE {expired}", values)

    def _oldest_kept(self) -> str:
        """比这个时间还早的算过期。空字符串比什么时间都早，所以不限天数时谁也不过期。"""
        return (_now() - timedelta(days=self._ttl_days)).isoformat() if self._ttl_days else ""

    def _row(self, conn: sqlite3.Connection, owner: str, case_id: str) -> sqlite3.Row:
        """过期了还没来得及删的，也当作没有。"""
        row = conn.execute(
            "SELECT * FROM cases WHERE id = ? AND owner = ? AND (owner = '' OR updated_at >= ?)",
            (case_id, owner, self._oldest_kept()),
        ).fetchone()
        if row is None:
            raise CaseNotFound
        return row

    def _read_progress(self, conn: sqlite3.Connection, owner: str, case_id: str) -> CaseProgress:
        return CaseProgress(**_progress_fields(conn, self._row(conn, owner, case_id)))

    def _read_case(self, conn: sqlite3.Connection, owner: str, case_id: str) -> AnalysisCase:
        row = self._row(conn, owner, case_id)
        return AnalysisCase(**_progress_fields(conn, row), analysis_snapshot=json.loads(row["analysis_snapshot_json"]))

    @contextmanager
    def _transaction(self, kind: Literal["DEFERRED", "IMMEDIATE"]) -> Iterator[sqlite3.Connection]:
        """要写就用 IMMEDIATE，先占住写锁再读：同时判同一个案件时，后一个等前一个写完，不会互相盖掉。"""
        conn = sqlite3.connect(self._db_path, timeout=LOCK_TIMEOUT, isolation_level=None)
        try:
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys = ON")
            # 删掉的内容马上抹掉。不开的话只是标成空位，原来的字还留在文件里
            conn.execute("PRAGMA secure_delete = ON")
            ensure_schema(conn)
            conn.execute(f"BEGIN {kind}")
            yield conn
            conn.execute("COMMIT")
        except sqlite3.OperationalError as exc:
            if exc.sqlite_errorcode & 0xFF == sqlite3.SQLITE_BUSY:
                raise CaseBusy from exc
            raise
        finally:
            # 中途出错就没有提交，关掉等于全部撤回
            conn.close()


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _progress_fields(conn: sqlite3.Connection, row: sqlite3.Row) -> dict[str, Any]:
    events = conn.execute(
        """
        SELECT seq, at, action, target_type, target_id, decision, reason, note
        FROM case_events WHERE case_id = ? ORDER BY seq
        """,
        (row["id"],),
    ).fetchall()
    return {
        **{name: row[name] for name in ("id", "title", "status", "created_at", "updated_at", "closed_at")},
        "review_decisions": read_decisions(row),
        "events": [CaseEvent(**dict(event)) for event in events],
    }


def _list_item(row: sqlite3.Row) -> CaseListItem:
    fields = dict(row)
    top_risk_json = fields.pop("top_risk_json")
    return CaseListItem(**fields, top_risk=TopRisk.model_validate_json(top_risk_json) if top_risk_json else None)


def _save_decisions(conn: sqlite3.Connection, case_id: str, at: datetime, decisions: list[ReviewDecision]) -> None:
    text = json.dumps([item.model_dump(mode="json", by_alias=True) for item in decisions], ensure_ascii=False)
    conn.execute(
        "UPDATE cases SET status = 'in_review', review_decisions_json = ?, updated_at = ? WHERE id = ?",
        (text, at.isoformat(), case_id),
    )


def _add_event(
    conn: sqlite3.Connection,
    case_id: str,
    at: datetime,
    action: CaseAction,
    *,
    target_type: str | None = None,
    target_id: str | None = None,
    decision: str | None = None,
    reason: str | None = None,
    note: str | None = None,
) -> None:
    conn.execute(
        """
        INSERT INTO case_events (case_id, at, action, target_type, target_id, decision, reason, note)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (case_id, at.isoformat(), action, target_type, target_id, decision, reason, note),
    )


def _add_decision_event(conn: sqlite3.Connection, case_id: str, at: datetime, request: DecisionRequest) -> None:
    withdrawn = request.decision == "withdrawn"
    _add_event(
        conn,
        case_id,
        at,
        "withdrawn" if withdrawn else "decided",
        target_type=request.target_type,
        target_id=request.target_id,
        decision=None if withdrawn else request.decision,
        reason=request.reason,
        note=request.note or None,
    )
