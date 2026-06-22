from __future__ import annotations

import re
from dataclasses import dataclass

from contracts.enums import RiskLevel


ACCOUNT_OR_CONTACT_RE = re.compile(r"(?:wx|qq|tg|telegram|微信|QQ|联系|加\s*)", re.IGNORECASE)
CHANNEL_RE = re.compile(r"(?:群号|进群|加群|入群|体验群|正式群|群文件|群资料|群公告|群内|群里|交流群)")
PAYMENT_RE = re.compile(
    r"(?:首单\s*\d+|首单|金额|价格|\d+\s*(?:元|块|RMB|人民币)|"
    r"\d+\s*(?:TRX|USDT)|(?<!不收)费用|(?<!不引导)转账|付款|垫付)",
    re.IGNORECASE,
)
CONVERSION_RE = re.compile(
    r"(?:首单|体验|按流程|不用垫付|先不用付费|导师带|老师带|内部机会|"
    r"稳赚|回本)"
)
STRONG_MONEY_LAUNDERING_RE = re.compile(
    r"(?:来做|招募|招聘|兼职|日结).{0,8}(?<!反)洗钱",
    re.IGNORECASE,
)
MONEY_LAUNDERING_PAYMENT_RE = re.compile(
    r"(?<!反)洗钱.{0,16}(?:一小时|\d+\s*(?:元|块|RMB|人民币|TRX|USDT)|转账|"
    r"招募|招聘|兼职|日结|报酬|佣金)",
    re.IGNORECASE,
)
TOOLING_RE = re.compile(r"(?:内部\s*App|专用\s*App|下载包|安装包|脚本|激活码|设备指纹|完播率)", re.IGNORECASE)
EVASION_RE = re.compile(r"(?:反检测|规避|绕过|设备指纹|真人操作|回放)")
BENIGN_CONTEXT_RE = re.compile(r"(?:安全培训|反洗钱|合规培训|反诈宣传|安全教育|禁止广告|禁止私下交易|不收费用|不引导转账)")
STRONG_EMOJI_SIGNAL_RE = re.compile(r"[💰🧧📈🚀🔒🔥]")
CHECKMARK_EMOJI_RE = re.compile(r"✅")
STRONG_EMOJI_CONTEXT_RE = re.compile(
    r"(?:收益|返|回水|锁仓|首单|体验|名额|机会|保证金|转账|提现|付款|"
    r"垫付|口令|权限|内部|稳赚)"
)


@dataclass(frozen=True)
class SignalProfile:
    has_contact_or_account: bool
    has_channel: bool
    has_payment: bool
    has_conversion: bool
    has_tooling: bool
    has_evasion: bool
    has_emoji_signal: bool
    has_benign_context: bool


def classify_signal_profile(text: str) -> SignalProfile:
    has_benign_context = BENIGN_CONTEXT_RE.search(text) is not None
    has_contact_or_account = ACCOUNT_OR_CONTACT_RE.search(text) is not None
    has_channel = CHANNEL_RE.search(text) is not None
    has_payment = PAYMENT_RE.search(text) is not None
    has_conversion_context = CONVERSION_RE.search(text) is not None
    has_tooling = TOOLING_RE.search(text) is not None
    has_evasion = EVASION_RE.search(text) is not None
    has_money_laundering_recruitment = (
        STRONG_MONEY_LAUNDERING_RE.search(text) is not None
        or (
            not has_benign_context
            and MONEY_LAUNDERING_PAYMENT_RE.search(text) is not None
        )
    )
    has_conversion = has_conversion_context or has_money_laundering_recruitment
    has_strong_context = (
        not has_benign_context
        and (
            has_payment
            or has_conversion
            or has_tooling
            or has_evasion
            or (
                (has_contact_or_account or has_channel)
                and STRONG_EMOJI_CONTEXT_RE.search(text) is not None
            )
        )
    )
    has_emoji_signal = (
        has_strong_context
        and (
            STRONG_EMOJI_SIGNAL_RE.search(text) is not None
            or CHECKMARK_EMOJI_RE.search(text) is not None
        )
    )
    return SignalProfile(
        has_contact_or_account=has_contact_or_account,
        has_channel=has_channel,
        has_payment=has_payment,
        has_conversion=has_conversion,
        has_tooling=has_tooling,
        has_evasion=has_evasion,
        has_emoji_signal=has_emoji_signal,
        has_benign_context=has_benign_context,
    )


def risk_level_for_profile(profile: SignalProfile, *, jargon_hits: int) -> RiskLevel | None:
    if (
        profile.has_benign_context
        and not profile.has_payment
        and not profile.has_conversion
        and not profile.has_tooling
        and not profile.has_evasion
    ):
        return None
    if profile.has_evasion and (profile.has_tooling or profile.has_channel):
        return RiskLevel.HIGH
    if profile.has_payment and profile.has_conversion and profile.has_contact_or_account:
        return RiskLevel.HIGH
    if (
        profile.has_conversion
        and (profile.has_contact_or_account or profile.has_channel)
        and jargon_hits >= 2
        and not profile.has_payment
    ):
        return RiskLevel.HIGH
    if profile.has_payment and profile.has_conversion and profile.has_channel:
        return RiskLevel.MEDIUM
    if profile.has_conversion and (profile.has_contact_or_account or profile.has_channel):
        return RiskLevel.MEDIUM
    if profile.has_tooling and (profile.has_channel or profile.has_contact_or_account):
        return RiskLevel.MEDIUM
    if jargon_hits >= 2 and (profile.has_channel or profile.has_contact_or_account):
        return RiskLevel.MEDIUM
    if profile.has_emoji_signal and (
        profile.has_contact_or_account
        or profile.has_channel
        or profile.has_payment
        or profile.has_conversion
        or profile.has_tooling
        or profile.has_evasion
    ):
        return RiskLevel.LOW
    return None
