from __future__ import annotations

import pytest

from backend.agents.signal_scoring import SignalProfile, classify_signal_profile, risk_level_for_profile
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
