"""案件库的表。旧库打开时自动补齐，旧案件的内容和时间不动。"""

from __future__ import annotations

import json
import sqlite3
from itertools import chain

from backend.cases.errors import InvalidCase
from backend.cases.models import CaseSummary, ReviewDecision
from backend.cases.review import summarize
from backend.cases.snapshot import read_snapshot

_BASE_TABLE = """
CREATE TABLE IF NOT EXISTS cases (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    status TEXT NOT NULL,
    analysis_snapshot_json TEXT NOT NULL,
    review_decisions_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
)
"""

# 第 0 版到第 1 版
_ADD_SUMMARIES_AND_EVENTS = (
    "ALTER TABLE cases ADD COLUMN owner TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE cases ADD COLUMN closed_at TEXT",
    "ALTER TABLE cases ADD COLUMN report_id TEXT",
    "ALTER TABLE cases ADD COLUMN message_count INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE cases ADD COLUMN suspicious_count INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE cases ADD COLUMN high_count INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE cases ADD COLUMN open_count INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE cases ADD COLUMN open_high_count INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE cases ADD COLUMN unread_count INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE cases ADD COLUMN top_risk_json TEXT",
    "CREATE INDEX cases_by_owner ON cases (owner, updated_at)",
    """
    CREATE TABLE case_events (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        case_id TEXT NOT NULL REFERENCES cases (id) ON DELETE CASCADE,
        at TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT,
        target_id TEXT,
        decision TEXT,
        reason TEXT,
        note TEXT
    )
    """,
    "CREATE INDEX case_events_by_case ON case_events (case_id, seq)",
    # 记录只增不改：改不了，也不能单独删，只会跟着整个案件一起删
    """
    CREATE TRIGGER case_events_no_update BEFORE UPDATE ON case_events
    BEGIN SELECT RAISE(ABORT, 'case_events is append-only'); END
    """,
    """
    CREATE TRIGGER case_events_no_delete BEFORE DELETE ON case_events
    WHEN EXISTS (SELECT 1 FROM cases WHERE id = OLD.case_id)
    BEGIN SELECT RAISE(ABORT, 'case_events is append-only'); END
    """,
)

# 第 n 项把第 n 版升到下一版。新库也先建旧表再走这里，新旧两种库的结构就一定一样
_UPGRADES = (
    _ADD_SUMMARIES_AND_EVENTS,
    ("ALTER TABLE cases ADD COLUMN failed_count INTEGER NOT NULL DEFAULT 0",),
    ("ALTER TABLE cases ADD COLUMN missed_count INTEGER NOT NULL DEFAULT 0",),
)
SCHEMA_VERSION = len(_UPGRADES)


def _version(conn: sqlite3.Connection) -> int:
    return conn.execute("PRAGMA user_version").fetchone()[0]


def ensure_schema(conn: sqlite3.Connection) -> None:
    if _version(conn) >= SCHEMA_VERSION:
        return
    conn.execute("BEGIN IMMEDIATE")
    # 等锁的时候，可能别人已经升级好了
    version = _version(conn)
    if version < SCHEMA_VERSION:
        conn.execute(_BASE_TABLE)
        for statement in chain.from_iterable(_UPGRADES[version:]):
            conn.execute(statement)
        # 每次升级都多一种数字，已经存着的案件重新数一遍
        _fill_summaries(conn)
        conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
    conn.execute("COMMIT")


def _fill_summaries(conn: sqlite3.Connection) -> None:
    for case_id in [row["id"] for row in conn.execute("SELECT id FROM cases").fetchall()]:
        row = conn.execute(
            "SELECT analysis_snapshot_json, review_decisions_json FROM cases WHERE id = ?", (case_id,)
        ).fetchone()
        try:
            snapshot = read_snapshot(row["analysis_snapshot_json"])
        except InvalidCase:
            # 读不懂的旧快照数字留 0，别让它挡住其他案件
            continue
        write_summary(conn, case_id, summarize(snapshot, read_decisions(row)))


def read_decisions(row: sqlite3.Row) -> list[ReviewDecision]:
    return [ReviewDecision.model_validate(item) for item in json.loads(row["review_decisions_json"])]


def write_summary(conn: sqlite3.Connection, case_id: str, summary: CaseSummary) -> None:
    values = summary.model_dump(exclude={"top_risk"})
    top_risk_json = summary.top_risk.model_dump_json() if summary.top_risk else None
    conn.execute(
        """
        UPDATE cases SET
            report_id = :report_id,
            message_count = :message_count,
            suspicious_count = :suspicious_count,
            high_count = :high_count,
            open_count = :open_count,
            open_high_count = :open_high_count,
            unread_count = :unread_count,
            failed_count = :failed_count,
            missed_count = :missed_count,
            top_risk_json = :top_risk_json
        WHERE id = :id
        """,
        {**values, "top_risk_json": top_risk_json, "id": case_id},
    )
