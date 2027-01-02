from __future__ import annotations

import json
import sqlite3
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import Barrier
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.api.analyze import AnalysisRunResult
from backend.api.cases import _db_path_from_env, _ttl_days_from_env, get_case_repository
from backend.api.visitor import SHARED_OWNER
from backend.cases import CaseRepository
from backend.cases.models import DecisionRequest
from backend.cases.snapshot import NewSnapshot
from backend.main import app
from backend.tests.case_samples import create, decide, first_item, make_snapshot, read, visitor

ME = "me"


@pytest.fixture(autouse=True)
def _own_cases_only(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("P2I_SHARED_CASES", raising=False)


@pytest.fixture
def db_path(tmp_path: Path) -> Path:
    return tmp_path / "cases.sqlite3"


@pytest.fixture
def client(db_path: Path) -> TestClient:
    return visitor(CaseRepository(db_path))


def sql(db_path: Path, statement: str, *values: Any) -> list[tuple[Any, ...]]:
    conn = sqlite3.connect(db_path)
    try:
        with conn:
            return conn.execute(statement, values).fetchall()
    finally:
        conn.close()


def actions(case: dict[str, Any]) -> list[str]:
    return [event["action"] for event in case["events"]]


def numbers(item: dict[str, Any]) -> tuple[int, ...]:
    """材料、有风险、高危、没判、没判的高危、没看过。"""
    names = ("messageCount", "suspiciousCount", "highCount", "openCount", "openHighCount", "unreadCount")
    return tuple(item[name] for name in names)


# ---------- 存和读 ----------


def test_cases_router_saves_lists_and_reads_case(client: TestClient, db_path: Path) -> None:
    case_id = create(client, "high", title="首单体验群风险")

    assert first_item(client)["id"] == case_id
    assert read(client, case_id)["analysisSnapshot"] == make_snapshot("high")

    restarted = visitor(CaseRepository(db_path))
    restarted.cookies = client.cookies
    assert read(restarted, case_id) == read(client, case_id)


def test_rejects_malformed_analysis_snapshot(client: TestClient) -> None:
    response = client.post(
        "/api/cases",
        json={"title": "坏快照", "analysisSnapshot": {**make_snapshot("high"), "entities": "not-a-list"}},
    )

    assert response.status_code == 422
    assert response.json()["detail"] == "分析结果的格式不对：entities"
    assert client.get("/api/cases").json()["data"]["items"] == []


@pytest.mark.parametrize("key", ["cleanIntels", "entities", "relations", "riskFindings", "evidenceItems", "agentSteps"])
def test_rejects_snapshot_without_a_required_list(client: TestClient, key: str) -> None:
    snapshot = make_snapshot("high")
    del snapshot[key]

    response = client.post("/api/cases", json={"title": "缺一块", "analysisSnapshot": snapshot})

    assert response.status_code == 422
    assert key in response.json()["detail"]


def test_real_analysis_result_can_be_saved(client: TestClient) -> None:
    """打码的规则和保存前的检查要对得上，不然分析完存不了。"""
    texts = [
        "老师带着做首单体验，先加 wx_demo2024 领群内步骤，进群 123456789",
        "先联系 13812345678 领资料，再看群公告里的链接 https://promo-risk.example/join74。",
        "备用接待号 tg_demochain39，邮箱 demo@example.com，QQ：123456789",
        "中午食堂有红烧肉，记得早点去。",
    ]
    imported = [{"content": text, "sourceType": "simulated"} for text in texts]
    snapshot = TestClient(app).post("/api/analyze/run", json=imported).json()["data"]

    response = client.post("/api/cases", json={"title": "真跑一遍", "analysisSnapshot": snapshot})

    assert response.status_code == 200, response.text
    assert first_item(client)["messageCount"] == len(texts)


def test_a_full_batch_of_messages_with_numbers_can_be_saved(client: TestClient) -> None:
    """200 条，条条都有账号、QQ、电话和链接，是能分析的最多条数。"""
    imported = [
        {
            "content": f"刷单日结，佣金 {at % 70 + 20} 元一单，加微信 demo{at:04}x 进群领任务，QQ {200_000_000 + at * 37}，"
            f"电话 138{at * 7919:08}，入口 https://demo{at}.example.com/r/{at}，先垫付后返，名额有限，"
            "老师一对一带，做完截图发群里结算。",
            "sourceType": "simulated",
        }
        for at in range(200)
    ]
    snapshot = TestClient(app).post("/api/analyze/run", json=imported).json()["data"]

    response = client.post("/api/cases", json={"title": "满满一批", "analysisSnapshot": snapshot})

    assert response.status_code == 200, response.text
    assert first_item(client)["messageCount"] == 200


def test_times_and_origins_of_the_messages_are_kept_in_the_snapshot(client: TestClient) -> None:
    snapshot = {
        **make_snapshot("high", None),
        "messageTimes": ["2026-06-04T08:00:00Z", None],
        "messageOrigins": ["学习群.csv 第 12 行", None],
        # 第 4 条没有能看见的字
        "materialNumbers": [1, 1, 2, None],
        "failedIntelIds": ["message-2"],
    }

    response = client.post("/api/cases", json={"title": "带时间", "analysisSnapshot": snapshot})

    assert read(client, response.json()["data"]["id"])["analysisSnapshot"] == snapshot


def test_number_in_a_written_origin_is_masked_and_does_not_stop_the_case(client: TestClient) -> None:
    snapshot = {**make_snapshot("high", None), "messageOrigins": ["客服工单，来电 13812345678", None]}

    response = client.post("/api/cases", json={"title": "带来源", "analysisSnapshot": snapshot})

    saved = read(client, response.json()["data"]["id"])["analysisSnapshot"]
    assert saved["messageOrigins"] == ["客服工单，来电 ****", None]


@pytest.mark.parametrize(
    "extra",
    [
        {"rawText": "加我 13812345678 拿资料"},
        {"messageTimes": ["加我 13812345678 拿资料"]},
        {"messageTimes": ["13812345678"]},
        {"messageTimes": ["2026-06-04T08:00:00Z"] * 2},
        {"messageOrigins": [None, None]},
        {"materialNumbers": [1, 2]},
        {"materialNumbers": [13812345678]},
        {"failedIntelIds": ["13812345678"]},
        {"messageOrigins": ["长" * 121]},
        {"messageOrigins": [{"raw": "加我 13812345678 拿资料"}]},
        {"clusters": "加我 13812345678 拿资料"},
    ],
    ids=["不认识的字段", "时间里写了字", "时间是一串数字", "时间多一条", "来源多一条", "编号没有这条材料", "编号是手机号", "没分析成的不是这里的材料", "来源太长", "来源不是文字", "分组不是列表"],
)
def test_snapshot_with_anything_unexpected_is_refused(client: TestClient, extra: dict[str, Any]) -> None:
    response = client.post("/api/cases", json={"title": "多了东西", "analysisSnapshot": {**make_snapshot("high"), **extra}})

    assert response.status_code == 422
    assert "1381234" not in response.text
    assert client.get("/api/cases").json()["data"]["total"] == 0


def test_every_part_of_an_analysis_result_has_a_place_in_the_snapshot() -> None:
    """分析结果以后多了字段，这里会提醒把它也加进快照，不然存不了。"""
    assert set(AnalysisRunResult.model_fields) <= set(NewSnapshot.model_fields)


def test_old_snapshot_with_unknown_fields_still_opens(client: TestClient, db_path: Path) -> None:
    case_id = create(client, "high")
    old = {**make_snapshot("high"), "pageNotes": ["以前的版本存的"]}
    sql(db_path, "UPDATE cases SET analysis_snapshot_json = ? WHERE id = ?", json.dumps(old), case_id)

    assert read(client, case_id)["analysisSnapshot"] == old
    assert decide(client, case_id, "message-1", "approved")["reviewDecisions"][0]["decision"] == "approved"


def test_snapshot_with_values_json_cannot_hold_is_refused(client: TestClient) -> None:
    body = json.dumps({"title": "坏数字", "analysisSnapshot": {**make_snapshot(), "extra": float("nan")}})

    response = client.post("/api/cases", content=body, headers={"Content-Type": "application/json"})

    assert response.status_code == 422


@pytest.mark.parametrize("title", ["", "   ", "长" * 121])
def test_title_must_be_one_to_120_characters(client: TestClient, title: str) -> None:
    case_id = create(client, "high")

    assert client.post("/api/cases", json={"title": title, "analysisSnapshot": make_snapshot()}).status_code == 422
    assert client.patch(f"/api/cases/{case_id}", json={"title": title}).status_code == 422


def test_main_app_includes_cases_router() -> None:
    routes = {route.path for route in app.routes}

    assert {"/api/cases", "/api/cases/{case_id}", "/api/cases/{case_id}/decisions"} <= routes


def test_case_db_path_must_stay_under_data_cases(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("P2I_CASE_DB_PATH", str(tmp_path / "outside.sqlite3"))

    with pytest.raises(RuntimeError, match="data/cases"):
        _db_path_from_env()


def test_the_same_database_is_opened_only_once(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """每个请求都来要一次。同一份才记得住上次全库清理的时间。"""
    monkeypatch.setattr("backend.api.cases.CASE_DATA_DIR", tmp_path)
    monkeypatch.setenv("P2I_CASE_DB_PATH", str(tmp_path / "new-folder" / "cases.sqlite3"))

    repository = get_case_repository()

    assert get_case_repository() is repository
    assert repository.list_items(ME) == []


# ---------- 打码 ----------


def test_title_is_masked_when_saved_and_when_renamed(client: TestClient, db_path: Path) -> None:
    case_id = create(client, "high", title="客户 13812345678 微信abc12345")
    client.patch(f"/api/cases/{case_id}", json={"title": "改成 13900001111"})

    assert read(client, case_id)["title"].startswith("改成 ****")
    stored = db_path.read_bytes()
    assert all(secret not in stored for secret in (b"13812345678", b"abc12345", b"13900001111"))


def test_note_is_masked_in_the_decision_and_in_the_event(client: TestClient, db_path: Path) -> None:
    case_id = create(client, "high")

    case = decide(client, case_id, "message-1", "rejected", note="电话 13900001111 已核实")

    assert case["reviewDecisions"][0]["note"].startswith("电话 ****")
    assert case["events"][-1]["note"] == case["reviewDecisions"][0]["note"]
    assert b"13900001111" not in db_path.read_bytes()


def _put(path: str, text: str) -> dict[str, Any]:
    """把快照里的一处文字换掉。path 写「entities.0.valueMasked」。"""
    snapshot = make_snapshot("high") | {
        "messageOrigins": [None],
        "clusters": [
            {"id": "cluster-1", "clusterType": "suspected_gang", "memberIds": ["entity-1"], "summary": "同一伙", "confidence": 0.8}
        ],
        "agentSteps": [
            {"id": "step-1", "agentName": "cluster_link", "status": "success", "inputSummary": "", "outputSummary": "", "durationMs": 1}
        ],
    }
    snapshot["report"]["qualityIssues"] = [{"type": "no_evidence", "severity": "warning", "message": "少一条证据"}]
    *parents, last = [int(part) if part.isdigit() else part for part in path.split(".")]
    place: Any = snapshot
    for part in parents:
        place = place[part]
    place[last] = text
    return snapshot


SHOWN_TEXTS = [
    "cleanIntels.0.cleanTextMasked",
    "cleanIntels.0.piiFlags.0",
    "entities.0.valueMasked",
    "evidenceItems.0.quoteMasked",
    "report.title",
    "report.sections.0.heading",
    "report.sections.0.body",
    "report.qualityIssues.0.message",
    "clusters.0.summary",
    "agentSteps.0.inputSummary",
    "agentSteps.0.outputSummary",
]


@pytest.mark.parametrize("path", SHOWN_TEXTS)
def test_snapshot_with_unmasked_text_is_refused(client: TestClient, path: str) -> None:
    response = client.post(
        "/api/cases", json={"title": "没打码", "analysisSnapshot": _put(path, "加我 13812345678 拿资料")}
    )

    assert response.status_code == 422
    assert "没打码" in response.json()["detail"]
    assert client.get("/api/cases").json()["data"]["total"] == 0


@pytest.mark.parametrize("path", SHOWN_TEXTS)
@pytest.mark.parametrize("text", ["先加 wx_****kfmt 领资料", "电话 ****kfmt，wx_****teach31", "微信：****kfmt 进群 ****abcd"])
def test_masked_text_with_codes_is_accepted(client: TestClient, path: str, text: str) -> None:
    response = client.post("/api/cases", json={"title": "打过码", "analysisSnapshot": _put(path, text)})

    assert response.status_code == 200, response.text


@pytest.mark.parametrize("path", ["cleanIntels.0.id", "cleanIntels.0.rawIntelId", "report.id"])
def test_ids_that_look_like_phone_numbers_are_fine(client: TestClient, path: str) -> None:
    response = client.post("/api/cases", json={"title": "编号", "analysisSnapshot": _put(path, "13812345678")})

    assert response.status_code == 200, response.text


def test_id_in_a_chapter_heading_may_look_like_a_phone_number(client: TestClient) -> None:
    """逐条明细的标题里带着随机编号。200 条材料里常常有一个编号碰巧像手机号，不能因此存不了。"""
    message_id = "04d7fb1fae16445cb9dbb19048758859"
    snapshot = _put("report.sections.0.heading", f"情报 {message_id} 明细")
    assert client.post("/api/cases", json={"title": "别人的编号", "analysisSnapshot": snapshot}).status_code == 422

    text = json.dumps(snapshot).replace("message-1", message_id)
    response = client.post("/api/cases", json={"title": "自己的编号", "analysisSnapshot": json.loads(text)})

    assert response.status_code == 200, response.text


# ---------- 判断 ----------


def test_review_decisions_are_persisted(client: TestClient) -> None:
    case_id = create(client, "high")

    decide(client, case_id, "entity-1", "approved", note="证据充分")

    saved = read(client, case_id)
    assert saved["reviewDecisions"][0]["decision"] == "approved"
    assert saved["reviewDecisions"][0]["note"] == "证据充分"
    assert saved["status"] == "in_review"


def test_one_decision_leaves_the_others_alone(client: TestClient) -> None:
    case_id = create(client, "high", "medium")
    decide(client, case_id, "message-1", "approved")
    decide(client, case_id, "entity-2", "rejected")

    case = decide(client, case_id, "message-2", "rejected", reason="slang")

    assert [(item["targetId"], item["decision"], item["reason"]) for item in case["reviewDecisions"]] == [
        ("message-1", "approved", None),
        ("entity-2", "rejected", None),
        ("message-2", "rejected", "slang"),
    ]
    assert "analysisSnapshot" not in case


def test_the_old_way_to_overwrite_every_decision_is_gone(client: TestClient) -> None:
    case_id = create(client, "high")
    decide(client, case_id, "message-1", "approved")

    response = client.patch(f"/api/cases/{case_id}/review-decisions", json={"decisions": []})

    assert response.status_code == 404
    assert len(read(client, case_id)["reviewDecisions"]) == 1


@pytest.mark.parametrize("field", ["createdAt", "at", "id"])
def test_client_cannot_write_the_time_or_the_id(client: TestClient, field: str) -> None:
    case_id = create(client, "high")
    body = {"targetType": "message", "targetId": "message-1", "decision": "approved", field: "1999-01-01T00:00:00Z"}

    assert client.post(f"/api/cases/{case_id}/decisions", json=body).status_code == 422
    assert actions(read(client, case_id)) == ["created"]


def test_time_comes_from_the_server(client: TestClient) -> None:
    before = datetime.now(timezone.utc)
    case = decide(client, create(client, "high"), "message-1", "approved")
    after = datetime.now(timezone.utc)

    times = [case["events"][-1]["at"], case["reviewDecisions"][0]["createdAt"], case["updatedAt"]]
    assert len(set(times)) == 1
    assert before <= datetime.fromisoformat(times[0]) <= after


@pytest.mark.parametrize(
    ("target_type", "target_id"),
    [("message", "nope"), ("message", "entity-1"), ("entity", "message-1"), ("risk", "risk-1"), ("relation", "nope")],
)
def test_unknown_target_changes_nothing(client: TestClient, target_type: str, target_id: str) -> None:
    case_id = create(client, "high")
    saved = read(client, case_id)

    response = client.post(
        f"/api/cases/{case_id}/decisions",
        json={"targetType": target_type, "targetId": target_id, "decision": "approved"},
    )

    assert response.status_code == 422
    assert read(client, case_id) == saved


@pytest.mark.parametrize(
    "extra", [{"reason": "normal"}, {"decision": "corrected"}, {"note": "长" * 201}, {"reason": "随便写"}]
)
def test_malformed_decision_is_refused(client: TestClient, extra: dict[str, str]) -> None:
    case_id = create(client, "high")
    body = {"targetType": "message", "targetId": "message-1", "decision": "approved", **extra}

    assert client.post(f"/api/cases/{case_id}/decisions", json=body).status_code == 422


def test_changing_a_decision_keeps_both_steps_in_the_record(client: TestClient) -> None:
    case_id = create(client, "high")
    decide(client, case_id, "message-1", "approved")

    case = decide(client, case_id, "message-1", "rejected", reason="normal")

    assert [item["decision"] for item in case["reviewDecisions"]] == ["rejected"]
    assert [(event["action"], event["decision"], event["reason"]) for event in case["events"]] == [
        ("created", None, None),
        ("decided", "approved", None),
        ("decided", "rejected", "normal"),
    ]


def test_withdrawing_takes_back_one_decision_and_is_recorded(client: TestClient) -> None:
    case_id = create(client, "high", "medium")
    decide(client, case_id, "message-1", "approved")
    decide(client, case_id, "message-2", "approved")

    case = decide(client, case_id, "message-1", "withdrawn")

    assert [item["targetId"] for item in case["reviewDecisions"]] == ["message-2"]
    last = case["events"][-1]
    assert (last["action"], last["targetId"], last["decision"]) == ("withdrawn", "message-1", None)
    assert first_item(client)["openCount"] == 1


def test_sending_the_same_thing_twice_is_recorded_once(client: TestClient) -> None:
    case_id = create(client, "high")

    first = decide(client, case_id, "message-1", "rejected", reason="normal")
    assert decide(client, case_id, "message-1", "rejected", reason="normal") == first

    withdrawn = decide(client, case_id, "message-1", "withdrawn")
    assert decide(client, case_id, "message-1", "withdrawn") == withdrawn


# ---------- 结案、重新打开、改名 ----------


def test_case_with_open_risks_cannot_be_closed(client: TestClient) -> None:
    case_id = create(client, "high", "medium", None)
    decide(client, case_id, "message-1", "approved")
    saved = read(client, case_id)

    response = client.post(f"/api/cases/{case_id}/close")

    assert response.status_code == 409
    assert response.json()["detail"] == "还有 1 条风险没判，判完才能结案"
    assert read(client, case_id) == saved


def test_closed_case_refuses_decisions_until_reopened(client: TestClient) -> None:
    case_id = create(client, "high", None)
    decide(client, case_id, "message-1", "approved")
    closed = client.post(f"/api/cases/{case_id}/close").json()["data"]
    assert closed["status"] == "closed"
    assert closed["closedAt"] == closed["events"][-1]["at"] == first_item(client)["closedAt"]

    body = {"targetType": "message", "targetId": "message-1", "decision": "withdrawn"}
    response = client.post(f"/api/cases/{case_id}/decisions", json=body)
    assert response.status_code == 409
    assert response.json()["detail"] == "已结案，重新打开才能改"
    assert read(client, case_id) | {"analysisSnapshot": None} == closed | {"analysisSnapshot": None}

    reopened = client.post(f"/api/cases/{case_id}/reopen").json()["data"]
    assert (reopened["status"], reopened["closedAt"]) == ("in_review", None)
    assert decide(client, case_id, "message-1", "withdrawn")["reviewDecisions"] == []
    assert actions(read(client, case_id)) == ["created", "decided", "closed", "reopened", "withdrawn"]


def test_closing_and_reopening_twice_changes_nothing(client: TestClient) -> None:
    case_id = create(client, None)
    assert client.post(f"/api/cases/{case_id}/reopen").json()["data"]["status"] == "new"

    closed = client.post(f"/api/cases/{case_id}/close").json()
    assert client.post(f"/api/cases/{case_id}/close").json() == closed

    reopened = client.post(f"/api/cases/{case_id}/reopen").json()
    assert client.post(f"/api/cases/{case_id}/reopen").json() == reopened


@pytest.mark.parametrize("status", ["new", "in_review", "closed"])
def test_renaming_does_not_touch_the_status(client: TestClient, status: str) -> None:
    case_id = create(client, "high")
    if status != "new":
        decide(client, case_id, "message-1", "approved")
    if status == "closed":
        client.post(f"/api/cases/{case_id}/close")

    case = client.patch(f"/api/cases/{case_id}", json={"title": "  兼职群引流 "}).json()["data"]

    assert (case["title"], case["status"]) == ("兼职群引流", status)
    assert (case["events"][-1]["action"], case["events"][-1]["note"]) == ("renamed", "兼职群引流")


# ---------- 记录只增不改 ----------


@pytest.mark.parametrize("statement", ["UPDATE case_events SET at = '1999-01-01'", "DELETE FROM case_events"])
def test_database_refuses_to_change_or_drop_events(client: TestClient, db_path: Path, statement: str) -> None:
    case_id = create(client, "high")
    saved = decide(client, case_id, "message-1", "approved")["events"]

    with pytest.raises(sqlite3.IntegrityError, match="append-only"):
        sql(db_path, statement)

    assert read(client, case_id)["events"] == saved


def test_deleting_a_case_removes_its_events_only(client: TestClient, db_path: Path) -> None:
    gone, kept = create(client, "high"), create(client, "high")
    decide(client, gone, "message-1", "approved")

    response = client.delete(f"/api/cases/{gone}")

    assert response.json() == {"ok": True, "data": {"deleted": True}, "error": None}
    assert client.get(f"/api/cases/{gone}").status_code == 404
    assert client.delete(f"/api/cases/{gone}").status_code == 404
    assert sql(db_path, "SELECT DISTINCT case_id FROM case_events") == [(kept,)]


# ---------- 列表上的数字 ----------


def test_list_numbers_follow_every_decision(client: TestClient) -> None:
    case_id = create(client, "high", "high", "medium", "low", None, None)
    assert numbers(first_item(client)) == (6, 4, 2, 4, 2, 2)

    decide(client, case_id, "message-1", "approved")
    decide(client, case_id, "message-3", "rejected", reason="evidence")
    decide(client, case_id, "message-5", "rejected")
    decide(client, case_id, "entity-2", "rejected")
    assert numbers(first_item(client)) == (6, 4, 2, 2, 1, 1)

    decide(client, case_id, "message-6", "approved")
    decide(client, case_id, "message-1", "withdrawn")
    assert numbers(first_item(client)) == (6, 4, 2, 3, 2, 0)


def test_message_that_was_not_analysed_is_counted_apart_until_someone_judges_it(client: TestClient) -> None:
    """没分析成不是没发现风险，不能混在「没看过」里。人看过、判过就不用再提醒。"""
    snapshot = {**make_snapshot("high", None, None), "failedIntelIds": ["message-2"]}
    case_id = client.post("/api/cases", json={"title": "有一条没成", "analysisSnapshot": snapshot}).json()["data"]["id"]
    assert (numbers(first_item(client)), first_item(client)["failedCount"]) == ((3, 1, 1, 1, 1, 1), 1)

    decide(client, case_id, "message-2", "approved")

    assert (numbers(first_item(client)), first_item(client)["failedCount"]) == ((3, 1, 1, 1, 1, 1), 0)


def test_message_a_person_marked_as_a_problem_is_counted(client: TestClient) -> None:
    """系统没判出风险，人标成有问题：列表要数得出来，不能还说没发现风险。"""
    case_id = create(client, "high", None, None)
    assert first_item(client)["missedCount"] == 0

    decide(client, case_id, "message-1", "approved")
    decide(client, case_id, "message-2", "approved")
    decide(client, case_id, "message-3", "rejected")
    assert first_item(client)["missedCount"] == 1

    decide(client, case_id, "message-2", "withdrawn")
    assert first_item(client)["missedCount"] == 0


def test_top_risk_is_the_worst_one_not_marked_as_false_alarm(client: TestClient) -> None:
    case_id = create(client, "low", "high", "high", "medium")

    def top_number() -> int | None:
        top = first_item(client)["topRisk"]
        return top and top["messageNumber"]

    assert first_item(client)["topRisk"] == {
        "level": "high",
        "riskType": "fraud_traffic",
        "messageNumber": 2,
        "quoteMasked": "第 2 条，加 wx_****abc 进群",
    }
    decide(client, case_id, "message-2", "approved")
    assert top_number() == 2
    for rejected, expected in [("message-2", 3), ("message-3", 4), ("message-4", 1), ("message-1", None)]:
        decide(client, case_id, rejected, "rejected", reason="normal")
        assert top_number() == expected


def test_message_with_several_findings_counts_once(client: TestClient) -> None:
    snapshot = make_snapshot("low", None)
    snapshot["riskFindings"].append(
        {**snapshot["riskFindings"][0], "id": "risk-x", "riskType": "job_scam", "riskLevel": "high"}
    )
    # 证据也可以指向打码前那条的编号
    snapshot["evidenceItems"][0]["sourceIntelId"] = "raw-1"
    client.post("/api/cases", json={"title": "一条两个结论", "analysisSnapshot": snapshot})

    item = first_item(client)

    assert numbers(item) == (2, 1, 1, 1, 1, 1)
    assert item["topRisk"]["riskType"] == "job_scam"


def test_list_never_reads_the_snapshot(client: TestClient, db_path: Path) -> None:
    create(client, "high")
    expected = first_item(client)
    sql(db_path, "UPDATE cases SET analysis_snapshot_json = 'broken', review_decisions_json = 'broken'")

    assert first_item(client) == expected


def test_list_puts_the_latest_change_first(client: TestClient) -> None:
    first, second = create(client, "high"), create(client, "high")
    assert [item["id"] for item in client.get("/api/cases").json()["data"]["items"]] == [second, first]

    decide(client, first, "message-1", "approved")

    page = client.get("/api/cases").json()["data"]
    assert [item["id"] for item in page["items"]] == [first, second]
    assert page["total"] == 2


def test_list_item_has_exactly_the_agreed_fields(client: TestClient) -> None:
    create(client, "high")

    item = first_item(client)

    assert item["reportId"] == "report-1"
    assert set(item) == {
        "id", "title", "status", "createdAt", "updatedAt", "closedAt", "reportId", "messageCount",
        "suspiciousCount", "highCount", "openCount", "openHighCount", "unreadCount", "failedCount",
        "missedCount", "topRisk",
    }  # fmt: skip


def test_case_without_a_report_still_lists(client: TestClient) -> None:
    client.post("/api/cases", json={"title": "没有报告", "analysisSnapshot": {**make_snapshot(), "report": None}})

    item = first_item(client)

    assert (item["reportId"], item["topRisk"], numbers(item)) == (None, None, (0, 0, 0, 0, 0, 0))


# ---------- 旧库 ----------

OLD_TIME = "2026-06-22T08:00:00+00:00"


def old_decision(target_id: str, decision: str) -> dict[str, Any]:
    return {
        "id": f"old-{target_id}",
        "targetType": target_id.split("-")[0],
        "targetId": target_id,
        "decision": decision,
        "note": "",
        "correctedValueMasked": None,
        "createdAt": OLD_TIME,
    }


def build_old_database(db_path: Path, snapshot_json: str, decisions: list[dict[str, Any]], case_id: str = "old") -> None:
    """照升级前的样子手工建表，放进一个旧案件。"""
    sql(
        db_path,
        """
        CREATE TABLE IF NOT EXISTS cases (
            id TEXT PRIMARY KEY, title TEXT NOT NULL, status TEXT NOT NULL, analysis_snapshot_json TEXT NOT NULL,
            review_decisions_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        )
        """,
    )
    sql(
        db_path,
        "INSERT INTO cases VALUES (?, '旧案件', 'in_review', ?, ?, ?, ?)",
        case_id, snapshot_json, json.dumps(decisions), OLD_TIME, OLD_TIME,
    )  # fmt: skip


@pytest.fixture
def old_client(db_path: Path, monkeypatch: pytest.MonkeyPatch) -> Callable[..., TestClient]:
    """旧案件没有主人，要开着「本机自己用」才看得到。"""
    monkeypatch.setenv("P2I_SHARED_CASES", "1")

    def build(*levels: str | None, decisions: list[dict[str, Any]]) -> TestClient:
        build_old_database(db_path, json.dumps(make_snapshot(*levels)), decisions)
        return visitor(CaseRepository(db_path))

    return build


def test_old_database_is_upgraded_in_place(old_client: Callable[..., TestClient]) -> None:
    decisions = [old_decision("risk-1", "approved"), old_decision("entity-2", "corrected")]

    client = old_client("high", "medium", None, decisions=decisions)

    item, case = first_item(client), read(client, "old")
    assert numbers(item) == (3, 2, 1, 1, 0, 1)
    assert (item["reportId"], item["topRisk"]["messageNumber"]) == ("report-1", 1)
    assert case["analysisSnapshot"] == make_snapshot("high", "medium", None)
    assert [(old["targetType"], old["decision"]) for old in case["reviewDecisions"]] == [
        ("risk", "approved"),
        ("entity", "corrected"),
    ]
    assert case["events"] == []
    assert datetime.fromisoformat(case["createdAt"]) == datetime.fromisoformat(case["updatedAt"])
    assert datetime.fromisoformat(case["updatedAt"]) == datetime.fromisoformat(OLD_TIME)


@pytest.mark.parametrize(
    ("verdicts", "open_count", "top_risk_type"),
    [
        (("approved", "approved"), 0, "fraud_traffic"),
        (("rejected", "rejected"), 0, None),
        (("approved", "rejected"), 1, "fraud_traffic"),
        (("approved",), 1, "fraud_traffic"),
        (("corrected", "corrected"), 1, "fraud_traffic"),
    ],
)
def test_old_risk_decisions_count_only_when_they_agree(
    db_path: Path, monkeypatch: pytest.MonkeyPatch, verdicts: tuple[str, ...], open_count: int, top_risk_type: str | None
) -> None:
    monkeypatch.setenv("P2I_SHARED_CASES", "1")
    snapshot = make_snapshot("high")
    snapshot["riskFindings"].append({**snapshot["riskFindings"][0], "id": "risk-2", "riskLevel": "low"})
    decisions = [old_decision(f"risk-{number}", verdict) for number, verdict in enumerate(verdicts, start=1)]
    build_old_database(db_path, json.dumps(snapshot), decisions)

    item = first_item(visitor(CaseRepository(db_path)))

    assert item["openCount"] == open_count
    assert (item["topRisk"] and item["topRisk"]["riskType"]) == top_risk_type


def test_new_decision_wins_over_the_old_one_until_it_is_withdrawn(old_client: Callable[..., TestClient]) -> None:
    client = old_client("high", decisions=[old_decision("risk-1", "approved")])
    before = read(client, "old")["reviewDecisions"]

    decide(client, "old", "message-1", "rejected", reason="normal")
    assert (first_item(client)["openCount"], first_item(client)["topRisk"]) == (0, None)

    case = decide(client, "old", "message-1", "withdrawn")
    assert case["reviewDecisions"] == before
    assert actions(case) == ["decided", "withdrawn"]
    assert (first_item(client)["openCount"], first_item(client)["topRisk"]["messageNumber"]) == (0, 1)


@pytest.mark.parametrize(("version", "missing"), [(1, ["failed_count", "missed_count"]), (2, ["missed_count"])])
def test_database_from_before_some_numbers_were_kept_is_counted_again(
    client: TestClient, db_path: Path, version: int, missing: list[str]
) -> None:
    """早先的库少几列。升级时给已经存着的案件补上，内容和时间不动。"""
    case_id = create(client, "high", None)
    decide(client, case_id, "message-2", "approved")
    before = (first_item(client), read(client, case_id))
    for column in missing:
        sql(db_path, f"ALTER TABLE cases DROP COLUMN {column}")
    sql(db_path, f"PRAGMA user_version = {version}")

    upgraded = visitor(CaseRepository(db_path))
    upgraded.cookies = client.cookies

    assert (first_item(upgraded), read(upgraded, case_id)) == before
    assert (first_item(upgraded)["failedCount"], first_item(upgraded)["missedCount"]) == (0, 1)


def test_old_database_is_filled_in_only_once(old_client: Callable[..., TestClient], db_path: Path) -> None:
    first_item(old_client("high", decisions=[]))
    sql(db_path, "UPDATE cases SET message_count = 99")

    assert first_item(visitor(CaseRepository(db_path)))["messageCount"] == 99


def test_one_unreadable_old_case_does_not_block_the_others(
    old_client: Callable[..., TestClient], db_path: Path
) -> None:
    client = old_client("high", decisions=[])
    build_old_database(db_path, "{}", [], case_id="broken")

    items = client.get("/api/cases").json()["data"]["items"]

    assert {item["id"]: item["messageCount"] for item in items} == {"old": 1, "broken": 0}


def test_two_threads_can_open_the_same_old_database(db_path: Path) -> None:
    build_old_database(db_path, json.dumps(make_snapshot("high")), [])
    ready = Barrier(4)

    def open_and_list(_: int) -> int:
        repository = CaseRepository(db_path)
        ready.wait()
        return repository.list_items(SHARED_OWNER)[0].message_count

    with ThreadPoolExecutor(4) as pool:
        assert list(pool.map(open_and_list, range(4))) == [1, 1, 1, 1]


# ---------- 同时来 ----------


def test_decisions_made_at_the_same_time_are_all_kept(db_path: Path) -> None:
    count = 8
    case_id = CaseRepository(db_path).create(ME, "同时判", make_snapshot(*["high"] * count)).id
    ready = Barrier(count)

    def approve(number: int) -> None:
        repository = CaseRepository(db_path)
        request = DecisionRequest(target_type="message", target_id=f"message-{number}", decision="approved")
        ready.wait()
        repository.decide(ME, case_id, request)

    with ThreadPoolExecutor(count) as pool:
        list(pool.map(approve, range(1, count + 1)))

    repository = CaseRepository(db_path)
    case = repository.get(ME, case_id)
    assert {item.target_id for item in case.review_decisions} == {f"message-{n}" for n in range(1, count + 1)}
    assert [event.action for event in case.events] == ["created"] + ["decided"] * count
    assert repository.list_items(ME)[0].open_count == 0


# ---------- 上限和到期 ----------


def test_fifty_cases_at_most(client: TestClient, db_path: Path) -> None:
    case_id = create(client, "high")
    columns = "title, status, analysis_snapshot_json, review_decisions_json, created_at, updated_at, owner"
    for number in range(49):
        sql(db_path, f"INSERT INTO cases (id, {columns}) SELECT 'copy-{number}', {columns} FROM cases LIMIT 1")
    body = {"title": "第 51 个", "analysisSnapshot": make_snapshot("high")}

    response = client.post("/api/cases", json=body)
    assert response.status_code == 409
    assert response.json()["detail"] == "最多存 50 个案件，先删几个再存"
    assert client.get("/api/cases").json()["data"]["total"] == 50

    client.delete(f"/api/cases/{case_id}")
    assert client.post("/api/cases", json=body).status_code == 200
    assert visitor(CaseRepository(db_path)).post("/api/cases", json=body).status_code == 200


def test_snapshot_over_three_megabytes_is_refused(client: TestClient) -> None:
    snapshot = make_snapshot("high")
    snapshot["cleanIntels"][0]["cleanTextMasked"] = "中" * (1024 * 1024)

    response = client.post("/api/cases", json={"title": "太大", "analysisSnapshot": snapshot})

    assert response.status_code == 413
    assert response.json()["detail"] == "分析结果超过 3 MB，请少放几条材料再分析"
    assert client.get("/api/cases").json()["data"]["total"] == 0


def test_huge_request_is_refused_before_it_is_read(client: TestClient) -> None:
    response = client.post("/api/cases", content=b"{}", headers={"Content-Length": str(100 * 1024 * 1024)})

    assert response.status_code == 413
    assert "太大" in response.json()["detail"]


def move_back(db_path: Path, case_id: str, days: float) -> None:
    """假装这个案件已经 days 天没动。"""
    at = datetime.now(timezone.utc) - timedelta(days=days)
    sql(db_path, "UPDATE cases SET updated_at = ? WHERE id = ?", at.isoformat(), case_id)


def stored_ids(db_path: Path) -> set[str]:
    return {case_id for (case_id,) in sql(db_path, "SELECT id FROM cases")}


@pytest.mark.parametrize("action", ["list", "create"])
def test_cases_untouched_for_seven_days_are_removed(client: TestClient, db_path: Path, action: str) -> None:
    expired, fresh = create(client, "high"), create(client, "high")
    move_back(db_path, expired, 7.01)
    move_back(db_path, fresh, 6.99)

    if action == "list":
        client.get("/api/cases")
    else:
        create(client, "high")

    assert expired not in stored_ids(db_path)
    assert fresh in stored_ids(db_path)
    assert sql(db_path, "SELECT COUNT(*) FROM case_events WHERE case_id = ?", expired) == [(0,)]


def test_other_visitors_expired_cases_are_removed_once_an_hour(
    db_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    repository = CaseRepository(db_path)
    now = datetime.now(timezone.utc)
    repository.list_items(ME)
    other = repository.create("other", "别人的", make_snapshot("high")).id
    move_back(db_path, other, 8)

    repository.list_items(ME)
    assert stored_ids(db_path) == {other}

    monkeypatch.setattr("backend.cases.repository._now", lambda: now + timedelta(hours=1, minutes=1))
    repository.list_items(ME)
    assert stored_ids(db_path) == set()


@pytest.mark.parametrize("action", ["get", "rename", "decide", "close", "reopen"])
def test_expired_case_cannot_be_opened_even_before_it_is_removed(
    client: TestClient, db_path: Path, action: str
) -> None:
    case_id = create(client, "high")
    move_back(db_path, case_id, 7.01)
    url = f"/api/cases/{case_id}"
    decision = {"targetType": "message", "targetId": "message-1", "decision": "approved"}
    send = {
        "get": lambda: client.get(url),
        "rename": lambda: client.patch(url, json={"title": "改名"}),
        "decide": lambda: client.post(f"{url}/decisions", json=decision),
        "close": lambda: client.post(f"{url}/close"),
        "reopen": lambda: client.post(f"{url}/reopen"),
    }

    response = send[action]()

    assert (response.status_code, response.json()["detail"]) == (404, "没有这个案件")


def test_starting_up_removes_everybody_s_expired_cases(
    db_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """没人来的时候不会顺便清理，重启时补上。"""
    repository = CaseRepository(db_path)
    expired = repository.create("other", "别人的", make_snapshot("high")).id
    move_back(db_path, expired, 8)
    monkeypatch.setattr("backend.main.get_case_repository", lambda: repository)

    with TestClient(app):
        assert stored_ids(db_path) == set()


def test_deleted_text_is_wiped_from_the_file(client: TestClient, db_path: Path) -> None:
    case_id = create(client, "high", title="抹掉这个标题")
    assert "抹掉这个标题".encode() in db_path.read_bytes()

    client.delete(f"/api/cases/{case_id}")

    assert "抹掉这个标题".encode() not in db_path.read_bytes()


def test_busy_database_says_try_again(
    client: TestClient, db_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    case_id = create(client, "high")
    monkeypatch.setattr("backend.cases.repository.LOCK_TIMEOUT", 0.05)
    holder = sqlite3.connect(db_path, isolation_level=None)
    holder.execute("BEGIN IMMEDIATE")
    try:
        assert client.get("/api/cases").status_code == 200
        response = client.patch(f"/api/cases/{case_id}", json={"title": "改名"})
    finally:
        holder.close()

    assert response.status_code == 503
    assert response.json()["detail"] == "现在用的人太多，没存上，请稍等一下再试"
    assert client.patch(f"/api/cases/{case_id}", json={"title": "改名"}).status_code == 200


def test_zero_days_means_never_removed(db_path: Path) -> None:
    repository = CaseRepository(db_path, ttl_days=0)
    case_id = repository.create(ME, "一直留着", make_snapshot("high")).id
    move_back(db_path, case_id, 400)

    assert [item.id for item in repository.list_items(ME)] == [case_id]


def test_cases_without_an_owner_are_never_removed(old_client: Callable[..., TestClient], db_path: Path) -> None:
    client = old_client("high", decisions=[])
    move_back(db_path, "old", 400)

    assert first_item(client)["id"] == "old"
    CaseRepository(db_path).list_items(ME)
    assert stored_ids(db_path) == {"old"}


def test_days_to_keep_come_from_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("P2I_CASE_TTL_DAYS", raising=False)
    assert _ttl_days_from_env() == 7
    monkeypatch.setenv("P2I_CASE_TTL_DAYS", "0")
    assert _ttl_days_from_env() == 0
    monkeypatch.setenv("P2I_CASE_TTL_DAYS", "-1")
    with pytest.raises(RuntimeError, match="P2I_CASE_TTL_DAYS"):
        _ttl_days_from_env()
