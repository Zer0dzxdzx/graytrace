from __future__ import annotations

import ast
import json
import re
from pathlib import Path
from time import perf_counter

import pytest

from contracts.enums import EntityType, EvidenceType, RedactionStatus, RiskLevel, RiskType
from contracts.models import CleanIntel

from backend.agents import classify_extract, meaning_parts, risk_rules
from backend.agents.classify_extract import run
from backend.core.pseudonym import code_in
from backend.core.safety import contains_unmasked_sensitive_value, mask_sensitive_text


def _clean(
    text: str,
    *,
    id: str = "clean-001",
    raw_intel_id: str = "intel-001",
    pii_flags: list[str] | None = None,
) -> CleanIntel:
    return CleanIntel(
        id=id,
        raw_intel_id=raw_intel_id,
        clean_text_masked=text,
        redaction_status=RedactionStatus.REDACTED,
        pii_flags=pii_flags or [],
    )


def test_extracts_account_entity() -> None:
    entities, _, _ = run([_clean("联系 wx_****abc 看资料")])

    assert any(
        entity.type == EntityType.ACCOUNT and "wx_" in entity.value_masked
        for entity in entities
    )


@pytest.mark.parametrize("text", ["高价收四件套，加微信500元一个", "加微信2000人群", "微信8.0 更新了"])
def test_plain_numbers_after_an_app_name_are_not_accounts(text: str) -> None:
    """进来的文字已经打过码，没有星号的就不是号。"""
    entities, _, _ = run([_clean(text)])

    assert EntityType.ACCOUNT not in {entity.type for entity in entities}


@pytest.mark.parametrize(
    "tail", ["加微信500元一个人进群有意的找我", "加微信2000人群里都是老客户", "加QQ10000人群里面都是自己人"]
)
def test_every_quote_is_cut_from_the_message_word_for_word(tail: str) -> None:
    """从哪里切都和原话一样；「微信500元」也不能切成「微信500」，那样像没打码的号，案件存不进去。"""
    filler = "收四件套当天结算不拖欠外地也可以做包邮老客户还有优惠"
    for length in range(len(filler)):
        message = _clean(f"高价收微信号加wx_****{filler[:length]}{tail}")
        _, _, evidence = run([message])
        for quote in (item.quote_masked for item in evidence):
            assert quote in message.clean_text_masked
            assert not contains_unmasked_sensitive_value(quote)


def test_extracts_link_amount_group_and_slang_entities() -> None:
    entities, _, _ = run(
        [
            _clean(
                "群号:**** 发 https://example.com/****，首单 199元，老师带看纯C源"
            )
        ]
    )

    entity_types = {entity.type for entity in entities}

    assert EntityType.LINK in entity_types
    assert EntityType.AMOUNT in entity_types
    assert EntityType.GROUP in entity_types
    assert EntityType.SLANG in entity_types


def test_extracts_contextual_amount_without_currency_unit() -> None:
    entities, _, _ = run([_clean("首单只要 199，就能体验内部策略")])

    assert any(
        entity.type == EntityType.AMOUNT and "199" in entity.value_masked
        for entity in entities
    )


@pytest.mark.parametrize(
    ("text", "amount_value"),
    [
        ("首单只要 199 元体验内部策略", "199 元"),
        ("先做一个 39 元任务单", "39 元"),
        ("先试试 99 元体验单", "99 元"),
        ("首单 1,999元 起", "1,999 元"),
        ("￥199 体验一次", "￥ 199"),
        ("押金10,500元", "10,500 元"),
        ("合同金额260,800元", "260,800 元"),
        ("培训费用3.5万元", "3.5万 元"),
        ("首付30万元", "30万 元"),
        ("微信200元，现金100元", "200 元"),
        ("鸡蛋10元3斤", "10 元"),
        ("充值档位100,200,500元", "500 元"),
    ],
)
def test_amount_entity_keeps_currency_unit(
    text: str,
    amount_value: str,
) -> None:
    entities, _, _ = run([_clean(text)])

    assert (EntityType.AMOUNT, amount_value) in {
        (entity.type, entity.value_masked) for entity in entities
    }


def test_masked_phone_after_wechat_keyword_is_contact_not_account() -> None:
    entities, _, _ = run(
        [_clean("加微信 **** 看老师带", pii_flags=["phone"])]
    )

    typed_values = {(entity.type, entity.value_masked) for entity in entities}

    assert (EntityType.CONTACT, "****") in typed_values
    assert all(entity.type != EntityType.ACCOUNT for entity in entities)


def test_wechat_label_is_dropped_when_the_masked_account_says_it_already() -> None:
    entities, _, _ = run([_clean("微信 wx_****k27 满了，就加 wx_****k27 的小号 tg_****k28。")])

    assert [
        entity.value_masked for entity in entities if entity.type == EntityType.ACCOUNT
    ] == ["wx_****k27", "tg_****k28"]


def test_masked_account_and_link_are_listed_as_evidence_of_the_finding() -> None:
    entities, findings, evidence = run(
        [
            _clean(
                "兼职刷单日结 30 元，加微信 **** 或者 QQ ****，进群 **** 找老师带单。",
                pii_flags=["url", "account"],
            )
        ]
    )

    assert [
        (entity.type, entity.value_masked)
        for entity in entities
        if "*" in entity.value_masked
    ] == [
        (EntityType.ACCOUNT, "微信 ****"),
        (EntityType.ACCOUNT, "QQ ****"),
        (EntityType.LINK, "****"),
    ]
    assert findings[0].evidence_ids == [item.id for item in evidence]


@pytest.mark.parametrize(
    ("text", "pii_flags", "expected"),
    [
        ("社团报名加微信 ****，满员为止。", ["account"], [(EntityType.ACCOUNT, "微信 ****")]),
        ("咨询加 vx：****，周末也在。", [], [(EntityType.ACCOUNT, "vx：****")]),
        ("志愿者名单找 wx_**** 要。", [], [(EntityType.ACCOUNT, "wx_****")]),
        ("点开 **** 填表。", [], [(EntityType.LINK, "****")]),
        ("取件电话 ****，放门口就行。", [], [(EntityType.CONTACT, "****")]),
        ("官网客服 ****，有事打这个。", ["phone"], [(EntityType.CONTACT, "****")]),
        ("把报名链接发 **** 就行。", ["email"], [(EntityType.CONTACT, "****")]),
        # 上下文看不出是什么，就用脱敏时记下的类别
        ("今天的通知 **** 记得看。", ["url"], [(EntityType.LINK, "****")]),
        ("今天的通知 **** 记得看。", [], []),
    ],
)
def test_masked_value_is_listed_without_raising_risk(
    text: str,
    pii_flags: list[str],
    expected: list[tuple[EntityType, str]],
) -> None:
    entities, findings, _ = run([_clean(text, pii_flags=pii_flags)])

    assert [(entity.type, entity.value_masked) for entity in entities] == expected
    assert findings == []


def test_evidence_shows_every_masked_value_when_they_cannot_be_told_apart() -> None:
    _, _, evidence = run(
        [
            _clean(
                "名单去问小王 ****，他这周都在三楼值班，拿到以后再对一遍，资料在 **** 里。",
                pii_flags=["url", "account"],
            )
        ]
    )

    assert len(evidence) == 2
    assert all(item.quote_masked.count("****") == 2 for item in evidence)


def test_masked_email_placeholder_is_contact_entity() -> None:
    entities, _, _ = run(
        [_clean("联系 **** 领取资料", pii_flags=["email"])]
    )

    typed_values = {(entity.type, entity.value_masked) for entity in entities}

    assert (EntityType.CONTACT, "****") in typed_values
    assert all(entity.type != EntityType.ACCOUNT for entity in entities)


def test_ocr_masked_contact_and_transfer_context_creates_risk() -> None:
    entities, findings, evidence = run(
        [
            _clean(
                "来做洗钱 一小时3000\n"
                "来做洗钱 一小时3000 ****\n"
                "请您先添加我 ****\n"
                "并且对我发送/start — 国\n"
                "1TRX转账"
            )
        ]
    )

    typed_values = {(entity.type, entity.value_masked) for entity in entities}
    evidence_ids = {item.id for item in evidence}

    assert (EntityType.CONTACT, "****") in typed_values
    assert findings
    assert findings[0].risk_type == RiskType.ACCOUNT_TRADE
    assert findings[0].risk_level == RiskLevel.MEDIUM
    assert set(findings[0].evidence_ids) <= evidence_ids


def test_masked_send_placeholder_without_contact_context_is_not_contact() -> None:
    entities, findings, _ = run([_clean("并且对我发送 **** 作为验证码")])

    assert all(entity.type != EntityType.CONTACT for entity in entities)
    assert findings == []


def test_partially_masked_phone_is_contact_not_account() -> None:
    entities, _, _ = run([_clean("加微信 138****1234 看资料")])

    typed_values = {(entity.type, entity.value_masked) for entity in entities}

    assert (EntityType.CONTACT, "138****1234") in typed_values
    assert all(entity.type != EntityType.ACCOUNT for entity in entities)


def test_extracts_platform_and_tool_entities() -> None:
    entities, _, _ = run(
        [
            _clean(
                "这里不方便细说，你换个平台聊。下载我们专用 App 看实时收益。"
            )
        ]
    )

    typed_values = {(entity.type, entity.value_masked) for entity in entities}

    assert (EntityType.PLATFORM, "外部平台") in typed_values
    assert (EntityType.TOOL, "专用 App") in typed_values


@pytest.mark.parametrize(
    ("text", "tool_value"),
    [
        ("下载我们专用App看实时收益", "专用 App"),
        ("下载我们专用软件看实时收益", "专用软件"),
        ("下载我们内部App看实时收益", "内部App"),
    ],
)
def test_tool_regex_prevents_duplicate_slang_for_same_span(
    text: str,
    tool_value: str,
) -> None:
    entities, findings, _ = run([_clean(text)])

    typed_values = [(entity.type, entity.value_masked) for entity in entities]

    assert typed_values == [(EntityType.TOOL, tool_value)]
    assert [finding.risk_type for finding in findings] == [RiskType.TOOL_TRADE]


def test_jargon_hit_raises_risk_level() -> None:
    _, findings, _ = run([_clean("老师带你看纯C源, 进群拿内部机会")])

    assert len(findings) == 1
    assert findings[0].risk_level == RiskLevel.HIGH


def test_no_jargon_no_entity_is_low_risk() -> None:
    entities, findings, _ = run([_clean("今天天气很好")])

    assert entities == []
    assert findings == []


def test_plain_group_or_short_jargon_words_do_not_raise_risk() -> None:
    entities, findings, _ = run([_clean("群众讨论普通学习机会和资料整理")])

    assert entities == []
    assert findings == []


def test_emoji_only_does_not_create_entities_or_risk() -> None:
    entities, findings, _ = run([_clean("📈🚀💰🧧🔥✅")])

    assert entities == []
    assert findings == []


def test_contact_and_promised_gain_create_risk() -> None:
    entities, findings, _ = run([_clean("加 wx_****abc 看收益 📈🚀")])

    typed_values = {(entity.type, entity.value_masked) for entity in entities}

    assert (EntityType.ACCOUNT, "wx_****abc") in typed_values
    assert all(entity.value_masked not in {"📈", "🚀"} for entity in entities)
    assert findings
    assert findings[0].risk_level == RiskLevel.MEDIUM


def test_benign_emoji_chat_does_not_create_risk() -> None:
    entities, findings, _ = run([_clean("今天课程结束啦 ✅ 同学们辛苦了 😊")])

    assert entities == []
    assert findings == []


@pytest.mark.parametrize(
    "text",
    [
        "群公告：课程签到完成 ✅",
        "交流群公告：课程签到完成 ✅",
        "加群看课程资料 ✅",
        "联系老师确认课程 ✅",
    ],
)
def test_benign_course_and_group_checkmark_emoji_does_not_create_risk(
    text: str,
) -> None:
    _, findings, _ = run([_clean(text)])

    assert findings == []


def test_masked_url_entry_context_still_creates_fraud_traffic_risk() -> None:
    _, findings, evidence = run(
        [
            _clean(
                "新手入口在 ****，进去后按页面提示找助理。",
                pii_flags=["url"],
            )
        ]
    )

    assert findings
    assert findings[0].risk_level == RiskLevel.MEDIUM
    assert findings[0].evidence_ids
    assert {item.id for item in evidence} >= set(findings[0].evidence_ids)


def test_benign_masked_url_context_does_not_create_risk() -> None:
    entities, findings, _ = run(
        [
            _clean(
                "测试链接 **** 仅用于安全教育页面。",
                pii_flags=["url"],
            )
        ]
    )

    assert [(entity.type, entity.value_masked) for entity in entities] == [
        (EntityType.LINK, "****")
    ]
    assert findings == []


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("会议资料在链接 ****，请大家查收。", None),
        ("报名链接 **** ，咨询电话 ****。", None),
        ("课件链接 **** 我放群里了。", None),
        ("会议链接找 **** 要，进群加微信 ****。", None),
        ("邮件里的链接 **** 不要直接点，收到请删除。", None),
        # 链接之外还有一样可疑的：同时留了联系方式和群、换入口、把人引到站外
        ("报名链接 ****，进群前先联系 ****。", RiskLevel.MEDIUM),
        ("备用入口换成 ****，流程一样。", RiskLevel.MEDIUM),
        ("去外部平台看教程，链接 ****。", RiskLevel.MEDIUM),
        ("不要直接点链接，复制 **** 到浏览器再进。", RiskLevel.MEDIUM),
    ],
)
def test_link_needs_another_cue_to_be_risky(text: str, expected: RiskLevel | None) -> None:
    _, findings, _ = run([_clean(text)])

    assert [finding.risk_level for finding in findings] == ([expected] if expected else [])


def test_teacher_opportunity_group_context_creates_risk_without_generic_opportunity() -> None:
    _, findings, _ = run([_clean("交流群里老师每天讲机会，你进来看看就知道了。")])

    assert findings
    assert findings[0].risk_level == RiskLevel.LOW


def test_masked_contact_and_inside_material_create_medium_risk() -> None:
    _, findings, _ = run(
        [
            _clean(
                "加微信 **** 看内部资料，先了解一下，不合适也不用急着进群。",
                pii_flags=["phone"],
            )
        ]
    )

    assert findings
    assert findings[0].risk_level == RiskLevel.MEDIUM


def test_account_without_other_signal_does_not_create_risk() -> None:
    entities, findings, _ = run([_clean("联系 wx_****abc 看公开资料")])

    typed_values = {(entity.type, entity.value_masked) for entity in entities}

    assert (EntityType.ACCOUNT, "wx_****abc") in typed_values
    assert findings == []


def test_group_phrase_does_not_match_inside_longer_word() -> None:
    entities, findings, _ = run([_clean("社群运营复盘，学习群体画像和普通交流")])

    assert entities == []
    assert findings == []


@pytest.mark.parametrize(
    ("text", "slang_value"),
    [
        ("内部学习群", "内部学习群"),
        ("内部交流群", "内部交流群"),
        ("学习群", "学习群"),
        ("群文件", "群文件"),
        ("群资料", "群资料"),
        ("群公告", "群公告"),
    ],
)
def test_group_jargon_phrases_keep_slang_entity_priority(
    text: str,
    slang_value: str,
) -> None:
    entities, findings, _ = run([_clean(text)])

    typed_values = {(entity.type, entity.value_masked) for entity in entities}

    assert (EntityType.SLANG, slang_value) in typed_values
    assert all(entity.type != EntityType.GROUP for entity in entities)
    assert findings == []


@pytest.mark.parametrize("text", ["交流群", "体验群", "正式群", "观察群", "进群"])
def test_group_operational_phrases_keep_group_entity_priority(text: str) -> None:
    entities, findings, _ = run([_clean(text)])

    typed_values = {(entity.type, entity.value_masked) for entity in entities}

    assert (EntityType.GROUP, text) in typed_values
    assert all(entity.type != EntityType.SLANG for entity in entities)
    assert findings == []


@pytest.mark.parametrize(
    ("text", "risk_level", "expected_account"),
    [
        ("内部学习群号:123456", None, None),
        ("内部学习群号:123456 加 wx_****abc 领资料", RiskLevel.MEDIUM, "wx_****abc"),
    ],
)
def test_group_jargon_prefix_preserves_group_id_suffix(
    text: str,
    risk_level: RiskLevel | None,
    expected_account: str | None,
) -> None:
    entities, findings, _ = run([_clean(text)])

    typed_values = {(entity.type, entity.value_masked) for entity in entities}

    assert (EntityType.SLANG, "内部学习群") in typed_values
    assert (EntityType.GROUP, "群号:123456") in typed_values
    if expected_account is not None:
        assert (EntityType.ACCOUNT, expected_account) in typed_values
    if risk_level is None:
        assert findings == []
    else:
        assert findings[0].risk_level == risk_level


@pytest.mark.parametrize(
    ("text", "slang_value"),
    [
        ("内部学习群", "内部学习群"),
        ("内部交流群", "内部交流群"),
        ("群资料", "群资料"),
        ("群公告", "群公告"),
    ],
)
def test_group_jargon_priority_uses_fallback_when_lexicon_unavailable(
    monkeypatch: pytest.MonkeyPatch,
    text: str,
    slang_value: str,
) -> None:
    monkeypatch.setattr(classify_extract.Path, "exists", lambda self: False)

    entities, findings, _ = run([_clean(text)])

    typed_values = {(entity.type, entity.value_masked) for entity in entities}

    assert (EntityType.SLANG, slang_value) in typed_values
    assert all(entity.type != EntityType.GROUP for entity in entities)
    assert findings == []


def test_transaction_inducement_terms_are_extracted_from_intel_030() -> None:
    entities, findings, _ = run(
        [_clean("先不用付费，群内说明观察两天，再按流程做首单体验。")]
    )

    typed_values = {(entity.type, entity.value_masked) for entity in entities}

    assert (EntityType.SLANG, "群内说明") in typed_values
    assert (EntityType.SLANG, "按流程做") in typed_values
    assert (EntityType.SLANG, "首单体验") in typed_values
    assert (EntityType.GROUP, "群内") not in typed_values
    assert findings[0].risk_level == RiskLevel.MEDIUM


def test_jargon_variants_allow_internal_spaces_and_separators() -> None:
    entities, findings, _ = run(
        [_clean("下载专用 APP 后看纯 C 源，群里只发首 单 体 验名额。")]
    )

    typed_values = {(entity.type, entity.value_masked) for entity in entities}

    assert (EntityType.SLANG, "纯 C 源") in typed_values
    assert (EntityType.SLANG, "首 单 体 验") in typed_values
    assert findings[0].risk_level == RiskLevel.HIGH


def test_promoted_candidate_jargon_terms_are_extracted() -> None:
    entities, findings, _ = run(
        [_clean("先交保证金，群里只发脱敏截图和下一步口令。")]
    )

    typed_values = {(entity.type, entity.value_masked) for entity in entities}

    assert (EntityType.SLANG, "保证金") in typed_values
    assert (EntityType.SLANG, "下一步口令") in typed_values
    assert findings[0].risk_level == RiskLevel.MEDIUM


def test_money_laundering_jargon_requires_suspicious_context() -> None:
    suspicious_entities, suspicious_findings, _ = run(
        [_clean("来做洗钱，一小时3000，先添加我 ****。", pii_flags=["phone"])]
    )
    benign_entities, benign_findings, _ = run(
        [_clean("反洗钱培训资料群里有人发案例，禁止私下交易。")]
    )

    assert (EntityType.SLANG, "洗钱") in {
        (entity.type, entity.value_masked) for entity in suspicious_entities
    }
    assert suspicious_findings
    assert all(entity.type != EntityType.SLANG for entity in benign_entities)
    assert benign_findings == []


def test_short_jargon_context_guards_prevent_common_phrase_false_positive() -> None:
    entities, findings, _ = run([_clean("请跟上课程进度，明天交学习资料。")])

    assert entities == []
    assert findings == []


@pytest.mark.parametrize(
    ("text", "tool_value"),
    [
        ("样例里出现安装包和群资料", "安装包"),
        ("下载包晚点发", "下载包"),
        ("专属包在群文件里", "专属包"),
    ],
)
def test_download_package_terms_are_tool_entities(
    text: str,
    tool_value: str,
) -> None:
    entities, findings, _ = run([_clean(text)])

    typed_values = {(entity.type, entity.value_masked) for entity in entities}

    assert (EntityType.TOOL, tool_value) in typed_values
    assert (EntityType.SLANG, tool_value) not in typed_values
    assert findings == []


def test_uses_jargon_fallback_when_lexicon_file_is_unavailable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(classify_extract.Path, "exists", lambda self: False)

    entities, findings, _ = run([_clean("老师带你看纯C源")])

    slang_values = {
        entity.value_masked for entity in entities if entity.type == EntityType.SLANG
    }
    assert {"老师带", "纯C源"} <= slang_values
    assert findings == []


def test_every_entity_and_risk_finding_has_evidence_item() -> None:
    entities, findings, evidence = run([_clean("加 wx_****abc 进体验群")])
    evidence_ids = {item.id for item in evidence}

    assert entities
    assert findings
    assert all(item.evidence_type == EvidenceType.SOURCE_QUOTE for item in evidence)
    assert all(item.source_intel_id == "clean-001" for item in evidence)
    for entity in entities:
        assert entity.evidence_ids, f"entity {entity.type} lacks evidence"
        assert set(entity.evidence_ids) <= evidence_ids
    for finding in findings:
        assert finding.evidence_ids, "risk finding lacks evidence"
        assert set(finding.evidence_ids) <= evidence_ids


def test_run_returns_risk_finding_per_clean_intel_without_cross_evidence() -> None:
    clean_intels = [
        _clean(
            "老师带你看纯C源，进体验群",
            id="clean-stock",
            raw_intel_id="intel-stock",
        ),
        _clean(
            "兼职日结，任务单完成后日返，联系 tg_****job 进正式群。",
            id="clean-job",
            raw_intel_id="intel-job",
        ),
        _clean(
            "今天天气很好",
            id="clean-low",
            raw_intel_id="intel-low",
        ),
    ]

    _, findings, evidence = run(clean_intels)
    evidence_by_id = {item.id: item for item in evidence}

    assert [finding.risk_level for finding in findings] == [
        RiskLevel.MEDIUM,
        RiskLevel.HIGH,
    ]
    risky_intels = clean_intels[:2]
    for clean_intel, finding in zip(risky_intels, findings, strict=True):
        assert finding.evidence_ids
        assert {
            evidence_by_id[evidence_id].source_intel_id
            for evidence_id in finding.evidence_ids
        } == {clean_intel.id}


def test_rule_modules_contain_no_account_script_or_card_id_from_the_v0_samples() -> None:
    """样例里的账号名、脚本名、卡号段不能进规则，否则等于把答案写进去。

    查的是两个规则文件里的每一个字符串，不只是关键词表。只管得住带数字、下划线或连字符的
    编号，照抄的中文短语查不出来，那要靠人看。
    """
    samples = json.loads(
        (
            Path(__file__).resolve().parents[2] / "data" / "samples" / "v0" / "v0.json"
        ).read_text(encoding="utf-8")
    )
    identifiers = {
        token.lower()
        for sample in samples
        for token in re.findall(r"[A-Za-z0-9_-]{4,}", sample["content"])
        if re.search(r"[0-9_-]", token)
    }
    rule_strings = {
        fragment.lower()
        for module in (classify_extract, meaning_parts, risk_rules)
        for node in ast.walk(ast.parse(Path(module.__file__).read_text(encoding="utf-8")))
        if isinstance(node, ast.Constant) and isinstance(node.value, str)
        for fragment in re.findall(r"[A-Za-z0-9_-]{4,}", node.value)
    } - {"risk"}  # 英文说明里的普通单词，碰巧是样例域名的一段

    assert {"chain37", "dy_boost_flow", "6228"} <= identifiers
    assert "telegram" in rule_strings
    assert [
        (fragment, token)
        for fragment in rule_strings
        for token in identifiers
        if fragment in token
    ] == []


def test_teacher_and_group_words_alone_do_not_create_risk() -> None:
    _, findings, _ = run([_clean("老师带毕业设计，想问的同学进群看群文件。")])
    _, lure_findings, _ = run(
        [_clean("老师带你做首单，公开区不方便说，想问的进群看群文件。")]
    )

    assert findings == []
    assert lure_findings[0].risk_level == RiskLevel.HIGH


def test_stock_slang_supports_teacher_lead_as_lure() -> None:
    _, findings, _ = run([_clean("群号:**** 老师带看纯C源")])

    assert [finding.risk_level for finding in findings] == [RiskLevel.MEDIUM]


def test_trial_lesson_is_risky_only_with_a_link_and_material_to_collect() -> None:
    _, sign_up, _ = run([_clean("体验课周五晚上开始，报名加 wx_****。")])
    _, with_link, _ = run(
        [_clean("打开 **** 领体验资料，再加 wx_****。", pii_flags=["url"])]
    )

    assert sign_up == []
    assert [finding.risk_level for finding in with_link] == [RiskLevel.MEDIUM]


def test_benign_clause_does_not_hide_entities_in_other_clauses() -> None:
    text = "加微信 **** 看内部资料，不合适也不用急着进群。"
    expected, expected_findings, _ = run([_clean(text, pii_flags=["phone"])])
    entities, findings, _ = run(
        [_clean(text + "反诈宣传群里有群文件。", pii_flags=["phone"])]
    )

    assert expected_findings[0].risk_level == RiskLevel.MEDIUM
    assert findings[0].risk_level == RiskLevel.MEDIUM
    assert [(entity.type, entity.value_masked) for entity in entities] == [
        (entity.type, entity.value_masked) for entity in expected
    ]


@pytest.mark.parametrize("contact", ["加v ****", "WeChat: ****", "飞机 ****"])
def test_masked_contact_behind_an_app_nickname_is_an_account(contact: str) -> None:
    entities, _, _ = run([_clean(f"首单体验，老师带你做，{contact}")])

    assert EntityType.ACCOUNT in {entity.type for entity in entities}


@pytest.mark.parametrize(
    "text",
    [
        "家长会报名链接 https://a.example.com/x 已发在群里，有事联系（13800138000）",
        "行程链接 https://a.example.com/x 在群公告，飞机 CA1831 周五早上八点起飞",
        "操作教程链接 https://a.example.com/x 在群公告，复制后 Ctrl+V Excel 表格里就行",
    ],
)
def test_masking_does_not_turn_an_ordinary_notice_into_a_risk(text: str) -> None:
    _, findings, _ = run([_clean(mask_sensitive_text(text))])

    assert findings == []


@pytest.mark.parametrize(
    "text",
    ["2027元旦放假通知", "只要10分钟就能填完问卷", "差旅费用50%由项目承担", "价格3天内有效", "12块5一份"],
)
def test_dates_percentages_and_minutes_are_not_amounts(text: str) -> None:
    entities, _, _ = run([_clean(text)])

    assert [entity for entity in entities if entity.type == EntityType.AMOUNT] == []


def test_short_lexicon_words_are_used_only_after_a_person_confirmed_them() -> None:
    def found(entry: dict[str, object]) -> bool:
        return ("接码", "接码") in classify_extract._jargon_terms([entry])

    assert not found({"word": "接码", "aliases": []})
    assert found({"word": "接码", "aliases": [], "confirmed": ["接码"]})


@pytest.mark.parametrize(
    ("text", "flags", "expected"),
    [
        ("想做的加 wx_****kfmt 领步骤", [], (EntityType.ACCOUNT, "wx_****kfmt")),
        ("想做的加微信 ****kfmt 领步骤", [], (EntityType.ACCOUNT, "微信 ****kfmt")),
        ("加微信 ****mfmt 领步骤", ["phone"], (EntityType.CONTACT, "****mfmt")),
        ("有事找 ****mfmt", [], (EntityType.CONTACT, "****mfmt")),
        ("换这个：****tvwx", [], (EntityType.LINK, "****tvwx")),
        ("群号 ****kfmt，进来说", [], (EntityType.GROUP, "群号 ****kfmt")),
        ("加微信 ****trnk 领步骤", [], (EntityType.ACCOUNT, "微信 ****trnk")),
        ("加微信 ****mnpq 领步骤", [], (EntityType.ACCOUNT, "微信 ****mnpq")),
        ("先加 tg_****trnk 领步骤", ["url"], (EntityType.ACCOUNT, "tg_****trnk")),
    ],
    ids=["账号", "只写了微信", "微信同手机号", "电话", "链接", "群号", "送来时打过码像链接", "送来时打过码像电话",
         "写明了应用"],
)
def test_code_says_what_kind_of_number_was_masked(
    text: str, flags: list[str], expected: tuple[EntityType, str]
) -> None:
    entities, _findings, evidence = run([_clean(text, pii_flags=flags)])
    assert [
        (item.type, item.value_masked) for item in entities if code_in(item.value_masked)
    ] == [expected]
    assert any(expected[1] in item.quote_masked for item in evidence)


def test_codes_do_not_change_the_verdict() -> None:
    plain = "公开区不方便说，先加 wx_**** 领首单体验步骤，再打开 **** 注册"
    coded = plain.replace("wx_****", "wx_****kfmt").replace("打开 ****", "打开 ****tvwx")
    verdicts = [
        [(item.risk_type, item.risk_level) for item in run([_clean(text)])[1]]
        for text in (plain, coded)
    ]
    assert verdicts[0] and verdicts[0] == verdicts[1]


def test_id_card_code_is_not_listed_as_an_account() -> None:
    entities, _findings, _evidence = run([_clean("身份证 ****zfmt 拍照发我")])
    assert not any(code_in(item.value_masked) for item in entities)


@pytest.mark.parametrize(
    ("text", "found", "quoted"),
    [
        ("手里有一批业主电话，装修公司要的找我", "批业主电话", "一批业主电话"),
        ("人家外公家的茶叶今年卖不掉", "家外公家的茶叶", "人家外公家的茶叶"),
        ("刷二十条好评返现", "条好评", "二十条好评"),
        ("加我个人微信", "个人微信", "个人微信"),
        ("首单最后一天", "最后一天", "最后一天"),
    ],
)
def test_stored_quote_starts_at_the_beginning_of_a_word(
    monkeypatch: pytest.MonkeyPatch, text: str, found: str, quoted: str
) -> None:
    at = text.index(found)
    verdict = risk_rules.Verdict(
        RiskType.FRAUD_TRAFFIC, RiskLevel.MEDIUM, ("测试",), ((at, at + len(found)),)
    )
    monkeypatch.setattr(classify_extract, "judge", lambda *_: verdict)

    _, [finding], evidence = run([_clean(text)])

    assert finding.quotes_masked == [quoted]
    assert any(quoted in item.quote_masked for item in evidence)


@pytest.mark.parametrize("number", ["4001234567", "8001234567", "3004126206479611", "6187905398341414922"])
@pytest.mark.parametrize("unit", ["元", " 元", "块", "块钱", "RMB"])
def test_very_long_amount_does_not_look_like_a_bare_number(number: str, unit: str) -> None:
    """抄金额时数字和单位之间会空一格，不能因此像电话或卡号，那样案件存不进去。"""
    # 前面带点、后面没空格时，打码规则不当它是卡号，数字就会原样留下来
    text = mask_sensitive_text(f"日结兼职刷单，每单佣金.{number}{unit}，再说")
    entities, _, evidence = run([_clean(text)])

    for shown in [item.value_masked for item in entities] + [item.quote_masked for item in evidence]:
        assert not contains_unmasked_sensitive_value(shown)


@pytest.mark.parametrize("label", ["加扣 ", "企鹅：", "加企鹅", "vx_", "VX_", "weixin_", "WeChat_"])
def test_masked_account_is_found_after_every_label(label: str) -> None:
    text = mask_sensitive_text(f"出实名银行卡四件套，{label}728451903", lambda secret: "gtsn")
    entities, _, _ = run([_clean(text)])

    accounts = [item.value_masked for item in entities if item.type == EntityType.ACCOUNT]
    assert len(accounts) == 1 and accounts[0].endswith("****gtsn")
    # 「vx_」这样连着写的标签跟着账号走，报告里才看得出是哪种号
    assert not label.endswith("_") or accounts[0] == f"{label}****gtsn"


@pytest.mark.parametrize("label", ["进裙 ", "加裙", "裙：", "裙号", "进群 ", "群1：", "群→"])
def test_masked_group_number_is_found_after_every_label(label: str) -> None:
    text = mask_sensitive_text(f"老师带单，{label}728 451 903 8点开讲", lambda secret: "gtsn")
    entities, _, _ = run([_clean(text)])

    assert [item.value_masked for item in entities if "gtsn" in item.value_masked and item.type == EntityType.GROUP]


@pytest.mark.parametrize(
    ("text", "account"),
    [
        ("联系 wx_****k27*4001234567元", "wx_****k27"),
        ("联系 wx_****k27*300套", "wx_****k27"),
        ("联系 wx_*****4001234567元", "wx_*****"),
        ("微信 ****4001234567元", "微信 ****"),
    ],
)
def test_masked_account_ends_before_the_money_or_count(text: str, account: str) -> None:
    """号后面的金额、数量不是账号的一部分。带上它，单看就像一个没打码的电话，案件存不进去。"""
    entities, _, _ = run([_clean(text)])

    assert [item.value_masked for item in entities if item.type == EntityType.ACCOUNT] == [account]


@pytest.mark.parametrize("text", ["微信" + "*" * 4_990, "微信" + "\n" * 4_990, "洗钱" + "1" * 4_990], ids=["星号", "换行", "数字"])
def test_long_odd_text_is_read_quickly(text: str) -> None:
    started_at = perf_counter()
    run([_clean(text)])

    assert perf_counter() - started_at < 0.5
