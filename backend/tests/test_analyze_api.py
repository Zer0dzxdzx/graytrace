from __future__ import annotations

import json
import sys
from types import ModuleType

import pytest
from fastapi.testclient import TestClient

from backend.agents.report_generate import FALLBACK_REPORT_TITLE
from backend.api.analyze import MAX_CONTENT_CHARS
from backend.main import app
from contracts.enums import (
    ClusterType,
    EntityType,
    EvidenceType,
    RiskLevel,
    RiskType,
    SourcePolicy,
)
from contracts.models import CleanIntel, Entity, EvidenceItem, IntelCluster, RiskFinding


@pytest.fixture
def fake_classify_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    def fake_run(
        clean_intels: list[CleanIntel],
        **kwargs: object,
    ) -> tuple[list[Entity], list[RiskFinding], list[EvidenceItem]]:
        evidence = EvidenceItem(
            id="evidence-001",
            source_intel_id=clean_intels[0].raw_intel_id,
            quote_masked=clean_intels[0].clean_text_masked,
            evidence_type=EvidenceType.SOURCE_QUOTE,
            created_at="2026-05-20T10:00:00Z",
        )
        entity = Entity(
            id="entity-001",
            type=EntityType.CONTACT,
            value_masked="微信",
            confidence=0.91,
            evidence_ids=[evidence.id],
        )
        finding = RiskFinding(
            id="risk-001",
            risk_type=RiskType.FRAUD_TRAFFIC,
            risk_level=RiskLevel.HIGH,
            confidence=0.87,
            evidence_ids=[evidence.id],
        )
        return [entity], [finding], [evidence]

    module = ModuleType("backend.agents.classify_extract")
    module.run = fake_run  # type: ignore[attr-defined]
    module.resolve_llm_model = lambda: "test-model"  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, module.__name__, module)


@pytest.mark.usefixtures("fake_classify_extract")
def test_analyze_run_returns_clean_intels_and_agent_steps() -> None:
    client = TestClient(app)

    response = client.post(
        "/api/analyze/run",
        json=[{"content": "加微信 13812341234 看纯C源", "sourceType": "simulated"}],
    )

    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["error"] is None
    assert body["data"]["cleanIntels"][0]["cleanTextMasked"] == "加微信 **** 看纯C源"
    assert body["data"]["cleanIntels"][0]["piiFlags"] == ["phone"]
    assert body["data"]["entities"][0]["type"] == "contact"
    assert body["data"]["entities"][0]["evidenceIds"] == ["evidence-001"]
    assert body["data"]["relations"] == []
    assert body["data"]["riskFindings"][0]["riskType"] == "fraud_traffic"
    assert body["data"]["riskFindings"][0]["riskLevel"] == "high"
    assert body["data"]["riskFindings"][0]["evidenceIds"] == ["evidence-001"]
    assert body["data"]["evidenceItems"][0]["quoteMasked"] == "加微信 **** 看纯C源"
    assert body["data"]["report"]["title"] == FALLBACK_REPORT_TITLE
    assert body["data"]["report"]["sections"][0]["heading"] == "风险摘要"
    assert "「加微信 **** 看纯C源」" in body["data"]["report"]["sections"][0]["body"]
    assert [step["agentName"] for step in body["data"]["agentSteps"]] == [
        "compliance_clean",
        "classify_extract",
        "cluster_link",
        "report_qa",
    ]


def test_analyze_run_integrates_real_classify_extract_outputs() -> None:
    client = TestClient(app)

    response = client.post(
        "/api/analyze/run",
        json=[
            {
                "content": "群号:123456 发 https://example.com/evil 老师带看纯C源",
                "sourceType": "simulated",
            }
        ],
    )

    assert response.status_code == 200
    body = response.json()
    response_text = json.dumps(body, ensure_ascii=False)
    data = body["data"]
    entity_types = {entity["type"] for entity in data["entities"]}
    evidence_ids = {item["id"] for item in data["evidenceItems"]}

    assert "https://example.com/evil" not in response_text
    # 列出有一条链接，但地址已经脱敏
    assert [item["valueMasked"] for item in data["entities"] if item["type"] == "link"] == ["****"]
    assert "group" in entity_types
    assert "slang" in entity_types
    assert data["riskFindings"][0]["riskType"] == "fraud_traffic"
    assert data["riskFindings"][0]["riskLevel"] == "high"
    assert evidence_ids
    assert data["riskFindings"][0]["evidenceIds"]
    assert set(data["riskFindings"][0]["evidenceIds"]) <= evidence_ids
    for entity in data["entities"]:
        assert entity["evidenceIds"]
        assert set(entity["evidenceIds"]) <= evidence_ids


def test_analyze_run_never_returns_unmasked_wechat_account() -> None:
    client = TestClient(app)

    response = client.post(
        "/api/analyze/run",
        json=[
            {
                "content": "加微信 wx_test_2026，电话 13812341234，访问 https://bad.example/a",
                "sourceType": "simulated",
            }
        ],
    )

    assert response.status_code == 200
    response_text = json.dumps(response.json(), ensure_ascii=False)
    assert "wx_test_2026" not in response_text
    assert "13812341234" not in response_text
    assert "bad.example" not in response_text


def test_analyze_run_returns_generated_relation_edges() -> None:
    client = TestClient(app)

    response = client.post(
        "/api/analyze/run",
        json=[
            {
                "content": "联系 wx_****abc 下载专用 App 进群看资料",
                "sourceType": "simulated",
            }
        ],
    )

    assert response.status_code == 200
    body = response.json()
    relations = body["data"]["relations"]
    relation_types = {relation["relationType"] for relation in relations}

    assert "uses_tool" in relation_types
    assert "lures_to" in relation_types
    assert all(relation["evidenceIds"] for relation in relations)


def test_analyze_run_returns_clusters_from_pipeline(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    entity = Entity(
        id="entity-001",
        type=EntityType.ACCOUNT,
        value_masked="wx_****abc",
        confidence=0.9,
        evidence_ids=[],
    )
    cluster = IntelCluster(
        id="cluster-001",
        cluster_type=ClusterType.SAME_ACCOUNT,
        member_ids=["intel-001"],
        summary="同账号链族",
        confidence=0.86,
    )

    def fake_run_empty_pipeline(state: object) -> dict[str, object]:
        return {
            "clean_intels": [],
            "entities": [entity],
            "relations": [],
            "risk_findings": [],
            "evidence_items": [],
            "agent_steps": [],
            "report": None,
            "clusters": [cluster],
        }

    monkeypatch.setattr("backend.api.analyze.run_empty_pipeline", fake_run_empty_pipeline)
    client = TestClient(app)

    response = client.post(
        "/api/analyze/run",
        json=[{"content": "普通样例", "sourceType": "simulated"}],
    )

    assert response.status_code == 200
    assert response.json()["data"]["clusters"] == [
        {
            "id": "cluster-001",
            "clusterType": "same_account",
            "memberIds": ["intel-001"],
            "summary": "同账号链族",
            "confidence": 0.86,
        }
    ]


def test_analyze_run_treats_public_import_source_type_as_untrusted(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured_policies: list[SourcePolicy] = []

    def fake_run_empty_pipeline(state: dict[str, object]) -> dict[str, object]:
        captured_policies.extend(
            raw.source_policy for raw in state["raw_intels"]  # type: ignore[index, union-attr]
        )
        return {
            "clean_intels": [],
            "entities": [],
            "relations": [],
            "risk_findings": [],
            "evidence_items": [],
            "agent_steps": [],
            "report": None,
            "clusters": [],
        }

    monkeypatch.setattr("backend.api.analyze.run_empty_pipeline", fake_run_empty_pipeline)
    client = TestClient(app)

    response = client.post(
        "/api/analyze/run",
        json=[
            {"content": "未脱敏模拟样例", "sourceType": "simulated"},
            {"content": "已脱敏采集样例", "sourceType": "desensitized"},
            {"content": "自称授权样例", "sourceType": "authorized"},
        ],
    )

    assert response.status_code == 200
    assert captured_policies == [
        SourcePolicy.NEEDS_REDACTION,
        SourcePolicy.NEEDS_REDACTION,
        SourcePolicy.NEEDS_REDACTION,
    ]


def test_analyze_run_preserves_cluster_intel_member_ids_after_entity_dedupe(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    evidence_one = EvidenceItem(
        id="evidence-001",
        source_intel_id="intel-001",
        quote_masked="联系 wx_****abc",
        evidence_type=EvidenceType.SOURCE_QUOTE,
        created_at="2026-05-20T10:00:00Z",
    )
    evidence_two = EvidenceItem(
        id="evidence-002",
        source_intel_id="intel-002",
        quote_masked="继续联系 wx_****abc",
        evidence_type=EvidenceType.SOURCE_QUOTE,
        created_at="2026-05-20T10:00:00Z",
    )
    first = Entity(
        id="entity-account-1",
        type=EntityType.ACCOUNT,
        value_masked="wx_****abc",
        confidence=0.9,
        evidence_ids=[evidence_one.id],
    )
    duplicate = Entity(
        id="entity-account-2",
        type=EntityType.ACCOUNT,
        value_masked="wx_****abc",
        confidence=0.8,
        evidence_ids=[evidence_two.id],
    )
    cluster = IntelCluster(
        id="cluster-001",
        cluster_type=ClusterType.SAME_ACCOUNT,
        member_ids=["intel-001", "intel-002"],
        summary="同账号链族",
        confidence=0.85,
    )

    def fake_run_empty_pipeline(state: object) -> dict[str, object]:
        return {
            "clean_intels": [],
            "entities": [first, duplicate],
            "relations": [],
            "risk_findings": [],
            "evidence_items": [evidence_one, evidence_two],
            "agent_steps": [],
            "report": None,
            "clusters": [cluster],
        }

    monkeypatch.setattr("backend.api.analyze.run_empty_pipeline", fake_run_empty_pipeline)
    client = TestClient(app)

    response = client.post(
        "/api/analyze/run",
        json=[{"content": "普通样例", "sourceType": "simulated"}],
    )

    data = response.json()["data"]
    assert len(data["entities"]) == 1
    assert data["clusters"][0]["memberIds"] == ["intel-001", "intel-002"]


def test_analyze_run_rejects_source_policy_from_public_payload() -> None:
    client = TestClient(app)

    response = client.post(
        "/api/analyze/run",
        json=[
            {
                "content": "外部不能指定 sourcePolicy",
                "sourceType": "simulated",
                "sourcePolicy": "rejected",
            }
        ],
    )

    assert response.status_code == 422


def test_analyze_run_says_plainly_when_a_message_is_too_long() -> None:
    client = TestClient(app)

    def post(length: int) -> object:
        return client.post(
            "/api/analyze/run",
            json=[
                {"content": "第一条", "sourceType": "simulated"},
                {"content": "长" * length, "sourceType": "simulated"},
            ],
        )

    assert post(MAX_CONTENT_CHARS).status_code == 200
    response = post(MAX_CONTENT_CHARS + 1)
    assert response.status_code == 413
    assert response.json() == {"detail": "第 2 条材料超过 5000 字，请拆成几条再分析"}


def test_analyze_run_dedupes_same_type_value_entities_across_intels() -> None:
    """跨 intel 同名实体应被合并：两条同样含"加 wx_****abc"的 intel
    输出的 entities 中 (account, wx_****abc) 只剩 1 个，关系两端重映射到 canonical id。
    """
    client = TestClient(app)

    response = client.post(
        "/api/analyze/run",
        json=[
            {"content": "联系 wx_****abc 下载专用 App 进群", "sourceType": "simulated"},
            {"content": "想了解的话加 wx_****abc 进群", "sourceType": "simulated"},
        ],
    )

    assert response.status_code == 200
    entities = response.json()["data"]["entities"]
    relations = response.json()["data"]["relations"]
    duplicates = [
        (entity["type"], entity["valueMasked"])
        for entity in entities
    ]
    assert len(duplicates) == len(set(duplicates)), "去重后不应残留同 (type, valueMasked)"

    entity_ids = {entity["id"] for entity in entities}
    for relation in relations:
        assert relation["sourceEntityId"] in entity_ids, "关系 source 必须落在去重后的实体集"
        assert relation["targetEntityId"] in entity_ids, "关系 target 必须落在去重后的实体集"
        assert relation["sourceEntityId"] != relation["targetEntityId"], "不应残留自环"


def test_cors_allows_local_vite_import_page() -> None:
    client = TestClient(app)

    response = client.options(
        "/api/analyze/run",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_cors_does_not_allow_other_origins() -> None:
    client = TestClient(app)

    response = client.options(
        "/api/analyze/run",
        headers={
            "Origin": "http://evil.example",
            "Access-Control-Request-Method": "POST",
        },
    )

    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers
