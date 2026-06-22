from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

import pytest

from backend.api.cases import _db_path_from_env, create_cases_app
from backend.cases.repository import CaseRepository
from backend.main import app


def test_cases_router_saves_lists_and_reads_case(tmp_path: Path) -> None:
    db_path = tmp_path / "cases.sqlite3"
    repo = CaseRepository(db_path)
    client = TestClient(create_cases_app(repo))

    response = client.post(
        "/api/cases",
        json={
            "title": "首单体验群风险",
            "analysisSnapshot": {
                "entities": [
                    {
                        "id": "entity-1",
                        "type": "account",
                        "valueMasked": "wx_****abc",
                        "confidence": 0.9,
                        "evidenceIds": ["ev-1"],
                    }
                ],
                "relations": [],
                "riskFindings": [],
                "evidenceItems": [
                    {
                        "id": "ev-1",
                        "sourceIntelId": "intel-1",
                        "quoteMasked": "加 wx_****abc",
                        "evidenceType": "source_quote",
                        "createdAt": "2026-06-04T08:00:00Z",
                    }
                ],
                "agentSteps": [],
                "cleanIntels": [],
                "report": None,
            },
        },
    )

    assert response.status_code == 200
    case_id = response.json()["data"]["id"]

    list_response = client.get("/api/cases")
    assert list_response.status_code == 200
    assert list_response.json()["data"]["items"][0]["id"] == case_id

    detail_response = client.get(f"/api/cases/{case_id}")
    assert detail_response.status_code == 200
    assert detail_response.json()["data"]["analysisSnapshot"]["entities"][0]["valueMasked"] == "wx_****abc"

    restarted_client = TestClient(create_cases_app(CaseRepository(db_path)))
    restarted_response = restarted_client.get(f"/api/cases/{case_id}")
    assert restarted_response.status_code == 200
    assert restarted_response.json()["data"]["id"] == case_id


def test_review_decisions_are_persisted(tmp_path: Path) -> None:
    repo = CaseRepository(tmp_path / "cases.sqlite3")
    client = TestClient(create_cases_app(repo))
    case_id = client.post(
        "/api/cases",
        json={
            "title": "复核测试",
            "analysisSnapshot": {
                "entities": [],
                "relations": [],
                "riskFindings": [],
                "evidenceItems": [],
                "agentSteps": [],
                "cleanIntels": [],
                "report": None,
            },
        },
    ).json()["data"]["id"]

    response = client.patch(
        f"/api/cases/{case_id}/review-decisions",
        json={
            "decisions": [
                {"targetType": "entity", "targetId": "entity-1", "decision": "approved", "note": "证据充分"}
            ]
        },
    )

    assert response.status_code == 200
    detail = client.get(f"/api/cases/{case_id}").json()["data"]
    assert detail["reviewDecisions"][0]["decision"] == "approved"


def test_rejects_malformed_analysis_snapshot(tmp_path: Path) -> None:
    repo = CaseRepository(tmp_path / "cases.sqlite3")
    client = TestClient(create_cases_app(repo))

    response = client.post(
        "/api/cases",
        json={
            "title": "坏快照",
            "analysisSnapshot": {
                "entities": "not-a-list",
                "relations": [],
                "riskFindings": [],
                "evidenceItems": [],
                "agentSteps": [],
                "cleanIntels": [],
                "report": None,
            },
        },
    )

    assert response.status_code == 422
    assert repo.list() == []


def test_main_app_includes_cases_router() -> None:
    routes = {route.path for route in app.routes}

    assert "/api/cases" in routes


def test_case_db_path_must_stay_under_data_cases(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("P2I_CASE_DB_PATH", str(tmp_path / "outside.sqlite3"))

    with pytest.raises(RuntimeError, match="data/cases"):
        _db_path_from_env()
