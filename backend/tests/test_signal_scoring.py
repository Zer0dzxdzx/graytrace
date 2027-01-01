from __future__ import annotations

import pytest

from backend.agents.signal_scoring import (
    SignalProfile,
    benign_clause_spans,
    classify_signal_profile,
    outside_benign_clauses,
    risk_level_for_profile,
)
from contracts.enums import RiskLevel


def test_benign_training_group_is_not_high_signal() -> None:
    profile = classify_signal_profile("公开安全培训群今晚讨论账号安全，不收费用，不引导转账。")

    assert profile == SignalProfile(
        has_contact_or_account=False,
        has_channel=False,
        has_payment=False,
        has_conversion=False,
        has_tooling=False,
        has_evasion=False,
        has_emoji_signal=False,
        has_benign_context=True,
    )
    assert risk_level_for_profile(profile, jargon_hits=1) is None


def test_conversion_plus_channel_is_medium_risk() -> None:
    profile = classify_signal_profile("加 wx_****abc 进体验群，首单 39 元，群文件有流程。")

    assert profile.has_contact_or_account is True
    assert profile.has_channel is True
    assert profile.has_payment is True
    assert profile.has_conversion is True
    assert risk_level_for_profile(profile, jargon_hits=2) == RiskLevel.HIGH


def test_tooling_without_payment_stays_medium() -> None:
    profile = classify_signal_profile("内部 App 下载包已更新，进群后按教程装。")

    assert profile.has_tooling is True
    assert profile.has_channel is True
    assert risk_level_for_profile(profile, jargon_hits=1) == RiskLevel.MEDIUM


def test_tooling_without_channel_or_contact_does_not_create_risk() -> None:
    profile = classify_signal_profile("下载我们专用 App 看实时收益。")

    assert profile.has_tooling is True
    assert profile.has_channel is False
    assert profile.has_contact_or_account is False
    assert risk_level_for_profile(profile, jargon_hits=0) is None


def test_jargon_without_channel_or_contact_does_not_create_risk() -> None:
    profile = classify_signal_profile("老师带你看纯C源")

    assert profile.has_conversion is True
    assert profile.has_channel is False
    assert profile.has_contact_or_account is False
    assert risk_level_for_profile(profile, jargon_hits=2) is None


def test_single_jargon_with_channel_does_not_create_risk() -> None:
    profile = classify_signal_profile("交流群里整理群文件")

    assert profile.has_channel is True
    assert risk_level_for_profile(profile, jargon_hits=1) is None


def test_weak_assistant_and_opportunity_words_do_not_create_risk() -> None:
    profile = classify_signal_profile("联系助理进群了解学习机会")

    assert profile.has_contact_or_account is True
    assert profile.has_channel is True
    assert profile.has_conversion is False
    assert risk_level_for_profile(profile, jargon_hits=0) is None


def test_benign_anti_money_laundering_training_is_not_conversion() -> None:
    profile = classify_signal_profile("反洗钱培训：联系我获取资料")

    assert profile.has_contact_or_account is True
    assert profile.has_conversion is False
    assert profile.has_benign_context is True
    assert risk_level_for_profile(profile, jargon_hits=0) is None


@pytest.mark.parametrize(
    "text",
    [
        "做反洗钱合规培训：联系我获取资料",
        "洗钱与转账案例讲解，禁止私下交易",
    ],
)
def test_benign_money_laundering_education_context_is_not_conversion(text: str) -> None:
    profile = classify_signal_profile(text)

    assert profile.has_conversion is False
    assert profile.has_benign_context is True
    assert risk_level_for_profile(profile, jargon_hits=0) is None


def test_money_laundering_recruitment_context_is_conversion() -> None:
    profile = classify_signal_profile("来做洗钱 一小时3000 请您先添加我 **** 1TRX转账")

    assert profile.has_contact_or_account is True
    assert profile.has_payment is True
    assert profile.has_conversion is True
    assert risk_level_for_profile(profile, jargon_hits=0) == RiskLevel.HIGH


def test_strong_money_laundering_recruitment_overrides_benign_terms() -> None:
    profile = classify_signal_profile(
        "反洗钱培训资料群里有人发：来做洗钱 一小时3000 请您先添加我 **** 1TRX转账"
    )

    assert profile.has_benign_context is True
    assert profile.has_contact_or_account is True
    assert profile.has_payment is True
    assert profile.has_conversion is True
    assert risk_level_for_profile(profile, jargon_hits=0) == RiskLevel.HIGH


def test_emoji_only_does_not_create_signal_or_risk() -> None:
    profile = classify_signal_profile("📈🚀💰🧧🔥✅")

    assert profile.has_emoji_signal is False
    assert risk_level_for_profile(profile, jargon_hits=0) is None


def test_strong_emoji_with_contact_is_low_risk_signal() -> None:
    profile = classify_signal_profile("加 wx_****abc 看收益 📈🚀")

    assert profile.has_contact_or_account is True
    assert profile.has_emoji_signal is True
    assert risk_level_for_profile(profile, jargon_hits=0) == RiskLevel.LOW


def test_checkmark_emoji_requires_suspicious_non_contact_context() -> None:
    contact_only = classify_signal_profile("加我确认 ✅")
    payment_context = classify_signal_profile("首单 99 元 ✅")

    assert contact_only.has_contact_or_account is True
    assert contact_only.has_emoji_signal is False
    assert risk_level_for_profile(contact_only, jargon_hits=0) is None
    assert payment_context.has_payment is True
    assert payment_context.has_emoji_signal is True
    assert risk_level_for_profile(payment_context, jargon_hits=0) == RiskLevel.LOW


def test_benign_emoji_context_does_not_create_risk() -> None:
    profile = classify_signal_profile("今天课程结束啦 ✅ 同学们辛苦了 😊")

    assert profile.has_emoji_signal is False
    assert risk_level_for_profile(profile, jargon_hits=0) is None


@pytest.mark.parametrize(
    "text",
    [
        "群公告：课程签到完成 ✅",
        "交流群公告：课程签到完成 ✅",
        "加群看课程资料 ✅",
        "联系老师确认课程 ✅",
    ],
)
def test_course_and_group_checkmark_emoji_context_does_not_create_risk(
    text: str,
) -> None:
    profile = classify_signal_profile(text)

    assert profile.has_emoji_signal is False
    assert risk_level_for_profile(profile, jargon_hits=0) is None


@pytest.mark.parametrize(
    "text",
    [
        "老师带毕业设计，想问的同学进群看群文件。",
        "体验课在周五晚上，进群看教室安排。",
        "新用户首单立减 8 元，有问题联系店员。",
        "请按流程提交申请，审批后联系人事备案。",
    ],
)
def test_everyday_conversion_words_need_support_to_count_as_lure(text: str) -> None:
    profile = classify_signal_profile(text)

    assert profile.has_conversion is True
    assert profile.has_lure is False
    assert risk_level_for_profile(profile, jargon_hits=0) is None


@pytest.mark.parametrize(
    "text",
    [
        "老师带大家做，收益当天提现，进群登记。",
        "老师带你看，公开区不方便说，先进群。",
        "老师带你看内部消息，先进群。",
        "老师带你做首单，先进群。",
        "做完首单再进正式群。",
        "老师带你炒币，先进群看行情。",
        "先体验一单，佣金秒到，进群领。",
        "首单垫一百，立马返一百三，群里排队。",
        "按流程下注，彩金当天结，进群看攻略。",
    ],
)
def test_conversion_words_with_support_count_as_lure(text: str) -> None:
    profile = classify_signal_profile(text)

    assert profile.has_lure is True
    assert risk_level_for_profile(profile, jargon_hits=0) == RiskLevel.MEDIUM


@pytest.mark.parametrize(
    "text",
    [
        "首单返 5 元红包，券发在群里了。",
        "首单做完返图给店员，群里有样例。",
        "老师带队当天返回，家长在群里等通知。",
        "销售佣金按流程申报，明细发在群里。",
    ],
)
def test_everyday_rebate_and_commission_words_do_not_support_a_lure(text: str) -> None:
    profile = classify_signal_profile(text)

    assert profile.has_conversion is True
    assert profile.has_lure is False


@pytest.mark.parametrize(
    "phrase",
    ["不收费用。", "不引导转账。", "禁止广告，禁止私下交易。", "反洗钱培训。", "反诈宣传。"],
)
def test_benign_phrase_does_not_cancel_independent_signals(phrase: str) -> None:
    text = "加 wx_****abc 进体验群，首单 39 元。"
    expected = risk_level_for_profile(classify_signal_profile(text), jargon_hits=0)

    assert expected == RiskLevel.HIGH
    for combined in (text + phrase, phrase + text):
        profile = classify_signal_profile(combined)
        assert profile.has_benign_context is True
        assert risk_level_for_profile(profile, jargon_hits=0) == expected


def test_benign_training_does_not_cancel_laundering_offer_in_another_sentence() -> None:
    profile = classify_signal_profile("反洗钱培训。洗钱一小时3000，转账日结，联系我。")

    assert profile.has_lure is True
    assert risk_level_for_profile(profile, jargon_hits=0) == RiskLevel.HIGH


def test_negated_fee_and_transfer_are_not_payment_signals() -> None:
    assert classify_signal_profile("不收费用，不引导转账。").has_payment is False
    assert classify_signal_profile("不收费用，但要先付款。").has_payment is True


def test_benign_topic_only_covers_its_own_clause() -> None:
    text = "安全教育页面 ****，新手入口在 ****。"

    assert outside_benign_clauses(text).strip() == "，新手入口在 ****。"
    assert len(outside_benign_clauses(text)) == len(text)


@pytest.mark.parametrize(
    ("text", "covered"),
    [
        ("【反诈宣传】群里发了收益截图。", ["反诈宣传"]),
        ("(安全教育)新手入口在 ****。", ["安全教育"]),
        ("合规培训 帮忙洗钱转账。", ["合规培训"]),
        ("合规培训,帮忙洗钱转账。", ["合规培训"]),
        ("合规培训 | 帮忙洗钱转账。", ["合规培训"]),
        ("反诈宣传📢新手入口在 ****。", ["反诈宣传"]),
        ("看群公告里的链接 **** 反洗钱培训", ["反洗钱培训"]),
        # 链接和英文旁边的空格、链接内部的标点不断句
        ("测试链接 **** 仅用于安全教育页面。", ["测试链接 **** 仅用于安全教育页面"]),
        (
            "测试链接 https://example.com/a,b 仅用于安全教育页面。",
            ["测试链接 https://example.com/a,b 仅用于安全教育页面"],
        ),
    ],
)
def test_benign_topic_clause_ends_at_any_separator(text: str, covered: list[str]) -> None:
    assert [text[start:end] for start, end in benign_clause_spans(text)] == covered


def test_laundering_offer_after_a_label_is_high_risk() -> None:
    profile = classify_signal_profile("合规培训 帮忙洗钱转账，每单给你抽佣金，联系我")

    assert risk_level_for_profile(profile, jargon_hits=0) == RiskLevel.HIGH


@pytest.mark.parametrize(
    ("text", "has_evasion"),
    [
        ("网课回放已经上传到群文件。", False),
        ("绕过施工路段，路线见群公告。", False),
        ("教你绕过平台检测，进群看。", True),
        ("规避风控的办法在群文件。", True),
        ("进群教你绕过人脸识别。", True),
        ("绕过实名认证的办法，群里自取。", True),
        ("规避警方调查的话术在群文件。", True),
        ("测试环境可以绕过登录验证，说明在群文件里。", False),
        ("规避调查偏差的方法在第三章，群里讨论。", False),
        ("大家绕过调查问卷第三题，群里说明原因。", False),
    ],
)
def test_evasion_needs_something_to_evade(text: str, has_evasion: bool) -> None:
    assert classify_signal_profile(text).has_evasion is has_evasion
