"""几条材料里的同一个账号要能对上，原号又不能露。例子里的账号、电话、网址都是编的。"""

from __future__ import annotations

import json
import re
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.api.visitor import VISITOR_COOKIE
from backend.core.pseudonym import code_in
from backend.main import app

# 账号 lanlan_2291 出现在第 1、2、3 条，电话 13800138000 出现在第 4、5、6 条，写法每条都不一样
MESSAGES = [
    "家人们，老师带着做首单体验，先加微信 lanlan_2291 领步骤",
    "昨天那单返了 260 元，公开区不方便说，想做的私聊 wx_lanlan_2291",
    "内部名额最后两个，加V：Lanlan_2291，备注副业",
    "兼职日结，打字员一天 300 元，电话 138 0013 8000 找李姐",
    "宝妈可做，不用垫付，微信同号13800138000，先到先得",
    "报名请致电 +86 138-0013-8000，今晚八点前",
    "下载专用App，链接 https://task.example.com/app/ 注册后找客服",
    "打不开就换这个：task.example.com/app，先进群再说",
    "进群 445547889 领取体验单，群里有老师带",
    "兼职日结，打字员一天 300 元，电话 139 0000 2222 找李姐",
    "高数课件传到群文件了，大家自己下载",
    "明天下午三点开组会，教室 301",
]
SECRETS = ["lanlan", "2291", "13800138000", "0013", "8000", "13900002222", "2222", "445547889",
           "task.example", "example.com"]


@pytest.fixture(autouse=True)
def _settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("P2I_SHARED_CASES", raising=False)


def _visitor(letter: str) -> TestClient:
    return TestClient(app, cookies={VISITOR_COOKIE: letter * 43})


def _analyze(client: TestClient, contents: list[str]) -> dict[str, Any]:
    response = client.post(
        "/api/analyze/run",
        json=[{"content": content, "sourceType": "simulated"} for content in contents],
    )
    assert response.status_code == 200
    return response.json()["data"]


def _appearances(data: dict[str, Any]) -> dict[str, set[int]]:
    """每个带代号的实体，出现在第几条材料里。"""
    order = {item["id"]: at for at, item in enumerate(data["cleanIntels"], 1)}
    source = {item["id"]: order[item["sourceIntelId"]] for item in data["evidenceItems"]}
    return {
        entity["valueMasked"]: {source[item] for item in entity["evidenceIds"]}
        for entity in data["entities"]
        if code_in(entity["valueMasked"])
    }


@pytest.fixture
def analysis() -> dict[str, Any]:
    return _analyze(_visitor("a"), MESSAGES)


def test_each_account_is_one_object_linked_to_all_its_messages(analysis: dict[str, Any]) -> None:
    assert sorted(_appearances(analysis).values(), key=min) == [
        {1, 2, 3},
        {4, 5, 6},
        {7, 8},
        {9},
        {10},
    ]


def test_same_wording_with_another_phone_is_kept(analysis: dict[str, Any]) -> None:
    assert len(analysis["cleanIntels"]) == len(MESSAGES)
    assert analysis["materialNumbers"] == list(range(1, len(MESSAGES) + 1))
    assert "exactDuplicates=0" in analysis["agentSteps"][0]["outputSummary"]


def test_no_original_number_appears_anywhere_in_the_response(analysis: dict[str, Any]) -> None:
    # 随机编号（报告标题里也有）和时间里可能碰巧有同样的数字，不查
    text = re.sub(
        r'\b[0-9a-f]{32}\b|"\w*At": "[^"]*"', "", json.dumps(analysis, ensure_ascii=False)
    )
    assert [secret for secret in SECRETS if secret in text.lower()] == []


def test_report_names_the_accounts_by_code(analysis: dict[str, Any]) -> None:
    bodies = [section["body"] for section in analysis["report"]["sections"]]
    account, phone = (
        next(value for value, seen in _appearances(analysis).items() if seen == messages)
        for messages in ({1, 2, 3}, {4, 5, 6})
    )
    assert f"****{code_in(account)} 在 3 条材料里出现" in bodies[0]
    assert f"****{code_in(phone)} 在 3 条材料里出现" in bodies[0]
    assert f"留下的联系方式是 {phone}" in "".join(bodies)
    assert all(mask in "".join(MESSAGES) or code_in(mask) for mask in re.findall(r"\*{4}\w*", "".join(bodies)))
    assert analysis["report"]["qualityIssues"] == []


def test_codes_stay_the_same_for_a_visitor_and_differ_between_visitors() -> None:
    def codes(client: TestClient) -> set[str]:
        return set(_appearances(_analyze(client, MESSAGES[:3])))

    assert codes(_visitor("a")) == codes(_visitor("a"))
    assert not codes(_visitor("a")) & codes(_visitor("b"))


def test_shared_mode_needs_no_cookie(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("P2I_SHARED_CASES", "1")
    first, second = (_appearances(_analyze(TestClient(app), MESSAGES)) for _ in range(2))
    assert first == second


def test_masked_text_sent_back_keeps_its_codes(analysis: dict[str, Any]) -> None:
    """截图认出来的文字已经打过码，再和粘贴的原文一起分析，也要对得上。"""
    client = _visitor("a")
    masked = analysis["cleanIntels"][1]["cleanTextMasked"]
    again = _analyze(client, [masked, MESSAGES[2]])
    assert again["cleanIntels"][0]["cleanTextMasked"] == masked
    assert list(_appearances(again).values()) == [{1, 2}]
