"""案件测试共用：编一份分析结果，开一个用临时库的客户端。号码全是编的。"""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.api.cases import get_case_repository, router
from backend.cases import CaseRepository


def make_snapshot(*levels: str | None) -> dict[str, Any]:
    """一个等级对应一条材料，None 是没判出风险。编号都是「什么-第几条」。"""
    numbers = range(1, len(levels) + 1)
    risky = [(number, level) for number, level in zip(numbers, levels) if level]
    return {
        "cleanIntels": [
            {
                "id": f"message-{number}",
                "rawIntelId": f"raw-{number}",
                "cleanTextMasked": f"第 {number} 条，加 wx_****abc 进群",
                "redactionStatus": "redacted",
                "piiFlags": ["account"],
            }
            for number in numbers
        ],
        "entities": [
            {
                "id": f"entity-{number}",
                "type": "account",
                "valueMasked": "wx_****abc",
                "confidence": 0.9,
                "evidenceIds": [f"evidence-{number}"],
            }
            for number in numbers
        ],
        "relations": [],
        "riskFindings": [
            {
                "id": f"risk-{number}",
                "riskType": "fraud_traffic",
                "riskLevel": level,
                "confidence": 0.8,
                "evidenceIds": [f"evidence-{number}"],
            }
            for number, level in risky
        ],
        "evidenceItems": [
            {
                "id": f"evidence-{number}",
                "sourceIntelId": f"message-{number}",
                "quoteMasked": "加 wx_****abc",
                "evidenceType": "source_quote",
                "createdAt": "2026-06-04T08:00:00Z",
            }
            for number in numbers
        ],
        "agentSteps": [],
        "report": {
            "id": "report-1",
            "title": "引流研判",
            "sections": [{"heading": "材料 1", "body": "老师带人进群", "evidenceIds": ["evidence-1"]}],
        },
    }


def visitor(repository: CaseRepository) -> TestClient:
    """一个新的浏览器：自己的 cookie，连同一个库。"""
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_case_repository] = lambda: repository
    return TestClient(app)


def create(client: TestClient, *levels: str | None, title: str = "学习群引流") -> str:
    response = client.post("/api/cases", json={"title": title, "analysisSnapshot": make_snapshot(*levels)})
    assert response.status_code == 200, response.text
    return response.json()["data"]["id"]


def decide(client: TestClient, case_id: str, target_id: str, decision: str, **extra: Any) -> dict[str, Any]:
    """targetId 写「message-1」「entity-1」，类型就是前半截。"""
    body = {"targetType": target_id.split("-")[0], "targetId": target_id, "decision": decision, **extra}
    response = client.post(f"/api/cases/{case_id}/decisions", json=body)
    assert response.status_code == 200, response.text
    return response.json()["data"]


def read(client: TestClient, case_id: str) -> dict[str, Any]:
    response = client.get(f"/api/cases/{case_id}")
    assert response.status_code == 200, response.text
    return response.json()["data"]


def first_item(client: TestClient) -> dict[str, Any]:
    return client.get("/api/cases").json()["data"]["items"][0]
