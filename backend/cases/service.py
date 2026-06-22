from __future__ import annotations

from typing import Any

from backend.cases.models import AnalysisCase


REQUIRED_SNAPSHOT_KEYS = {"entities", "relations", "riskFindings", "evidenceItems", "agentSteps", "cleanIntels"}
LIST_SNAPSHOT_KEYS = REQUIRED_SNAPSHOT_KEYS


def create_case_from_snapshot(title: str, snapshot: dict[str, Any]) -> AnalysisCase:
    missing = REQUIRED_SNAPSHOT_KEYS - set(snapshot)
    if missing:
        raise ValueError(f"analysisSnapshot missing keys: {', '.join(sorted(missing))}")
    invalid_lists = [key for key in sorted(LIST_SNAPSHOT_KEYS) if not isinstance(snapshot.get(key), list)]
    if invalid_lists:
        raise ValueError(f"analysisSnapshot list keys invalid: {', '.join(invalid_lists)}")
    report = snapshot.get("report")
    if report is not None and not isinstance(report, dict):
        raise ValueError("analysisSnapshot report must be an object or null")
    return AnalysisCase(title=title, analysis_snapshot=snapshot)
