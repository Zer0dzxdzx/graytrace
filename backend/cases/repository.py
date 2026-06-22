from __future__ import annotations

import json
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

from backend.cases.models import AnalysisCase, CaseListItem, ReviewDecision


class CaseRepository:
    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def create(self, case: AnalysisCase) -> AnalysisCase:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO cases (id, title, status, analysis_snapshot_json, review_decisions_json, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    case.id,
                    case.title,
                    case.status,
                    json.dumps(case.analysis_snapshot, ensure_ascii=False, sort_keys=True),
                    json.dumps(
                        [decision.model_dump(mode="json", by_alias=True) for decision in case.review_decisions],
                        ensure_ascii=False,
                        sort_keys=True,
                    ),
                    case.created_at.isoformat(),
                    case.updated_at.isoformat(),
                ),
            )
        return case

    def list(self) -> list[CaseListItem]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, title, status, analysis_snapshot_json, review_decisions_json, created_at, updated_at "
                "FROM cases ORDER BY updated_at DESC"
            ).fetchall()
        return [self._list_item(row) for row in rows]

    def get(self, case_id: str) -> AnalysisCase | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT id, title, status, analysis_snapshot_json, review_decisions_json, created_at, updated_at "
                "FROM cases WHERE id = ?",
                (case_id,),
            ).fetchone()
        return self._case(row) if row else None

    def update_decisions(self, case_id: str, decisions: list[ReviewDecision]) -> AnalysisCase | None:
        case = self.get(case_id)
        if case is None:
            return None
        updated = datetime.now(timezone.utc)
        next_case = case.model_copy(update={"review_decisions": decisions, "status": "in_review", "updated_at": updated})
        with self._connect() as conn:
            conn.execute(
                "UPDATE cases SET status = ?, review_decisions_json = ?, updated_at = ? WHERE id = ?",
                (
                    next_case.status,
                    json.dumps(
                        [decision.model_dump(mode="json", by_alias=True) for decision in decisions],
                        ensure_ascii=False,
                        sort_keys=True,
                    ),
                    updated.isoformat(),
                    case_id,
                ),
            )
        return next_case

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        try:
            with conn:
                yield conn
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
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
            )

    def _case(self, row: sqlite3.Row) -> AnalysisCase:
        return AnalysisCase(
            id=row["id"],
            title=row["title"],
            status=row["status"],
            analysis_snapshot=json.loads(row["analysis_snapshot_json"]),
            review_decisions=[
                ReviewDecision.model_validate(item)
                for item in json.loads(row["review_decisions_json"])
            ],
            created_at=datetime.fromisoformat(row["created_at"]),
            updated_at=datetime.fromisoformat(row["updated_at"]),
        )

    def _list_item(self, row: sqlite3.Row) -> CaseListItem:
        snapshot = json.loads(row["analysis_snapshot_json"])
        decisions = json.loads(row["review_decisions_json"])
        return CaseListItem(
            id=row["id"],
            title=row["title"],
            status=row["status"],
            entity_count=len(snapshot.get("entities", [])),
            risk_count=len(snapshot.get("riskFindings", [])),
            review_decision_count=len(decisions),
            created_at=datetime.fromisoformat(row["created_at"]),
            updated_at=datetime.fromisoformat(row["updated_at"]),
        )
