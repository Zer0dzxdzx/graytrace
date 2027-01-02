from __future__ import annotations

import json
import re
import sys
from time import perf_counter
from types import ModuleType
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx import Response

from backend import graph
from backend.agents import cluster_link, compliance_clean, report_generate
from backend.agents.report_generate import FAILED_NOTE, FALLBACK_REPORT_TITLE, UNWRITTEN_NOTE
from backend.api.analyze import MAX_CONTENT_CHARS, MAX_ITEMS, MAX_TOTAL_CHARS
from backend.core.pseudonym import code_in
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
    masked = body["data"]["cleanIntels"][0]["cleanTextMasked"]
    assert re.fullmatch(r"加微信 \*{4}[a-z]{4} 看纯C源", masked)
    assert body["data"]["cleanIntels"][0]["piiFlags"] == ["phone"]
    assert body["data"]["entities"][0]["type"] == "contact"
    assert body["data"]["entities"][0]["evidenceIds"] == ["evidence-001"]
    assert body["data"]["relations"] == []
    assert body["data"]["riskFindings"][0]["riskType"] == "fraud_traffic"
    assert body["data"]["riskFindings"][0]["riskLevel"] == "high"
    assert body["data"]["riskFindings"][0]["evidenceIds"] == ["evidence-001"]
    assert body["data"]["evidenceItems"][0]["quoteMasked"] == masked
    assert body["data"]["report"]["title"] == FALLBACK_REPORT_TITLE
    assert body["data"]["report"]["sections"][0]["heading"] == "风险摘要"
    assert f"「{masked}」" in body["data"]["report"]["sections"][0]["body"]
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
    [link] = [item["valueMasked"] for item in data["entities"] if item["type"] == "link"]
    assert link == f"****{code_in(link)}"
    assert "group" in entity_types
    assert "slang" in entity_types
    assert data["riskFindings"][0]["riskType"] == "fraud_traffic"
    assert data["riskFindings"][0]["riskLevel"] == "medium"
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


@pytest.mark.parametrize(
    ("contents", "status", "detail"),
    [
        ([], 422, "还没有材料，先放进至少一条再分析"),
        (["在吗"] * (MAX_ITEMS + 1), 413, "一次最多分析 200 条材料，现在有 201 条，请分几次"),
        (
            ["字" * MAX_CONTENT_CHARS] * (MAX_TOTAL_CHARS // MAX_CONTENT_CHARS) + ["字"],
            413,
            "材料合计超过 10 万字，请分几次分析",
        ),
    ],
    ids=["空的", "条数太多", "合计太长"],
)
def test_analyze_run_says_plainly_why_a_batch_is_refused(
    contents: list[str], status: int, detail: str
) -> None:
    response = TestClient(app).post(
        "/api/analyze/run",
        json=[{"content": content, "sourceType": "simulated"} for content in contents],
    )

    assert response.status_code == status
    assert response.json() == {"detail": detail}


@pytest.mark.parametrize("contents", [["\u200b"], [" ", "\ufeff"]], ids=["只有一条", "条条都是"])
def test_analyze_run_says_plainly_when_nothing_is_visible(contents: list[str]) -> None:
    response = TestClient(app).post(
        "/api/analyze/run", json=[{"content": item, "sourceType": "simulated"} for item in contents]
    )

    assert response.status_code == 422
    assert response.json()["detail"] == "放进来的材料里没有能看见的字，没法分析"


@pytest.mark.parametrize("blank", ["", "\u200b"])
@pytest.mark.parametrize("others", [2, 11])
def test_message_with_nothing_visible_does_not_stop_the_others(others: int, blank: str) -> None:
    """看不见字的那条不算材料，写 null；后面的材料编号、证据和说明都还对得上。"""
    first, *rest = [f"{_GOOD}{n}" for n in range(others)]
    data = _analyze(first, blank, *rest)

    assert data["materialNumbers"] == [1, None, *range(2, others + 1)]
    texts = {item["id"]: item["cleanTextMasked"] for item in data["cleanIntels"]}
    assert len(texts) == len(data["riskFindings"]) == others
    assert all(item["quoteMasked"] in texts[item["sourceIntelId"]] for item in data["evidenceItems"])
    assert all(step["status"] == "success" for step in data["agentSteps"])
    source_of = {item["id"]: item["sourceIntelId"] for item in data["evidenceItems"]}
    sections = data["report"]["sections"][-others:]
    assert [{source_of[item] for item in section["evidenceIds"]} for section in sections] == [
        {message_id} for message_id in texts
    ]


def test_analyze_run_of_nothing_but_numbers_stays_small_and_quick() -> None:
    """20 条都写满账号和网址。以前会连出 37 万条关系，结果有 107 MB。"""
    one = "，".join(f"微信 demo{at}x https://demo{at}.example.com" for at in range(200))[:MAX_CONTENT_CHARS]
    imported = [{"content": f"{at} {one}"[:MAX_CONTENT_CHARS], "sourceType": "simulated"} for at in range(20)]

    started_at = perf_counter()
    response = TestClient(app).post("/api/analyze/run", json=imported)

    assert response.status_code == 200
    assert len(response.content) < 6 * 1024 * 1024
    assert perf_counter() - started_at < 20


def test_analyze_run_accepts_a_batch_right_at_the_limit() -> None:
    response = TestClient(app).post(
        "/api/analyze/run",
        json=[{"content": f"第 {n} 条", "sourceType": "simulated"} for n in range(MAX_ITEMS)],
    )

    assert response.status_code == 200
    assert len(response.json()["data"]["cleanIntels"]) == MAX_ITEMS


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


_GOOD = "高价收四件套，当面结清，加我微信 demo_a01"
_BROKEN = "这一条会出错，验证码 1234"


@pytest.fixture
def one_broken_message(monkeypatch: pytest.MonkeyPatch) -> None:
    from backend.agents import classify_extract

    real = classify_extract.judge

    def judge(text: str, *args: object) -> object:
        if "会出错" in text:
            raise IndexError(text)
        return real(text, *args)  # type: ignore[arg-type]

    monkeypatch.setattr(classify_extract, "judge", judge)


def _run(*contents: str) -> Response:
    payload = [
        {"content": content, "sourceType": "simulated", "createdAt": "2026-06-01T00:00:00Z"}
        for content in contents
    ]
    return TestClient(app).post("/api/analyze/run", json=payload)


def _analyze(*contents: str) -> dict[str, Any]:
    response = _run(*contents)
    assert response.status_code == 200
    return response.json()["data"]


@pytest.mark.usefixtures("one_broken_message")
@pytest.mark.parametrize("others", [1, 11])
def test_one_broken_message_does_not_lose_the_others(
    others: int, caplog: pytest.LogCaptureFixture
) -> None:
    """一条出错，别的照样有结果；出错的那条说清楚没有结果，不能写成没有风险。"""
    good = [f"{_GOOD}{n}" for n in range(others)]
    data = _analyze(_BROKEN, *good)

    assert len(data["cleanIntels"]) == others + 1
    assert data["failedIntelIds"] == [data["cleanIntels"][0]["id"]]
    assert len(data["riskFindings"]) == others
    assert [step["status"] for step in data["agentSteps"]] == ["success", "failed", "success", "success"]
    bodies = [section["body"] for section in data["report"]["sections"]]
    overview, notes = bodies[: -others - 1], bodies[-others - 1 :]
    assert notes[0] == FAILED_NOTE
    assert all(body.startswith("判为账号交易") for body in notes[1:])
    # 材料多时前面有总述：数的是有结果的，少了的那条先说清楚
    told = f"有 1 条材料没分析成，不在下面的数里，要人工看。{others} 条材料都判出了风险"
    assert [body.startswith(told) for body in overview] == [True] * (others > 9)
    # 日志里只有错误的种类和位置，没有消息原文
    assert "IndexError at test_analyze_api.py" in caplog.text
    assert "会出错" not in caplog.text


@pytest.mark.usefixtures("one_broken_message")
def test_when_nothing_could_be_analysed_the_request_fails() -> None:
    """一条都没成，多半是程序坏了，要照实报错，不能交一份空结果。"""
    assert _run(_BROKEN).status_code == 500


def test_error_before_masking_leaves_no_raw_text_behind(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """打码时出错，错误信息里可能带着原文：回答和日志里都不能有。"""

    def broken(text: str, *_: object) -> None:
        raise ValueError(text)

    monkeypatch.setattr(compliance_clean, "mask_sensitive_text_with_flags", broken)

    response = _run(_GOOD)

    assert (response.status_code, response.json()) == (500, {"detail": "分析时出了错，请稍后再试"})
    assert "ValueError at test_analyze_api.py" in caplog.text
    assert "demo_a01" not in caplog.text


def test_error_while_linking_keeps_every_verdict(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """对象之间的关系没连出来，结论、证据和说明都还在，这一步记成没做成。"""

    def broken(entities: list[Entity], *_: object, **__: object) -> None:
        raise KeyError(entities[0].value_masked)

    monkeypatch.setattr(cluster_link, "run", broken)

    data = _analyze(_GOOD, f"{_GOOD}1")

    assert len(data["riskFindings"]) == 2
    assert data["entities"] and data["evidenceItems"]
    assert data["relations"] == data["clusters"] == []
    assert [step["status"] for step in data["agentSteps"]] == ["success", "success", "failed", "success"]
    assert all(section["body"].startswith("判为账号交易") for section in data["report"]["sections"])
    assert "KeyError at test_analyze_api.py" in caplog.text
    assert "****" not in caplog.text


_UNWRITTEN = "这一条的说明写不出来"


@pytest.fixture
def one_unwritable_note(monkeypatch: pytest.MonkeyPatch) -> None:
    """写其中一条的说明时出错。条数多时说明由 graph 直接写，所以两处都要换。"""
    real = report_generate.rule_note

    def rule_note(*args: Any) -> str:
        if _UNWRITTEN in args[3].clean_text_masked:
            raise KeyError(args[3].clean_text_masked)
        return real(*args)

    monkeypatch.setattr(report_generate, "rule_note", rule_note)
    monkeypatch.setattr(graph, "rule_note", rule_note)


@pytest.mark.usefixtures("one_unwritable_note")
@pytest.mark.parametrize("others", [0, 1, 11])
def test_error_while_writing_one_note_does_not_lose_anything_else(
    others: int, caplog: pytest.LogCaptureFixture
) -> None:
    """说明没写出来，结论和证据还在。这一步记成没做完，那条的说明里也写清楚。"""
    data = _analyze(f"{_GOOD}，{_UNWRITTEN}", *[f"{_GOOD}{n}" for n in range(others)])

    assert len(data["riskFindings"]) == others + 1
    assert data["failedIntelIds"] == []
    assert [step["status"] for step in data["agentSteps"]] == ["success", "success", "success", "failed"]
    broken, *written = data["report"]["sections"][-others - 1 :]
    assert broken["body"] == UNWRITTEN_NOTE
    own = [item["id"] for item in data["evidenceItems"] if item["sourceIntelId"] == data["cleanIntels"][0]["id"]]
    assert broken["evidenceIds"] == own
    assert all(section["body"].startswith("判为账号交易") for section in written)
    assert "KeyError at test_analyze_api.py" in caplog.text
    assert _UNWRITTEN not in caplog.text


def test_error_while_writing_the_overview_keeps_every_note(monkeypatch: pytest.MonkeyPatch) -> None:
    def broken(*_: object) -> str:
        raise ZeroDivisionError

    monkeypatch.setattr(report_generate, "_batch_note", broken)

    data = _analyze(*[f"{_GOOD}{n}" for n in range(12)])

    overview, *notes = [section["body"] for section in data["report"]["sections"]]
    assert overview == UNWRITTEN_NOTE
    assert len(notes) == 12
    assert all(note.startswith("判为账号交易") for note in notes)
    assert data["agentSteps"][-1]["status"] == "failed"
