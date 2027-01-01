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
    r"(?:首单|体验|按流程|不用垫付|先不用付费|导师带|老师带|专人带|一对一带|"
    r"内部机会|稳赚|回本)"
)
# CONVERSION_RE 里有一半是日常用语（老师带、体验、首单、按流程）。这些词单独出现，
# 或者只配上"群"，都不算诱导；要有下面任意一种佐证才算：
#   1. 话术本身就是承诺或分阶段拉人（STRONG_LURE_RE）；
#   2. 同时许诺收益或返钱、带人炒股炒币下注、避开公开区、或给内部渠道（LURE_SUPPORT_RE）；
#   3. 首单有人带着做，或首单之后换到另一个群（见 _has_lure）。
STRONG_LURE_RE = re.compile(r"(?:体验群|体验单|不用垫付|先不用付费|内部机会|稳赚|回本)")
LURE_SUPPORT_RE = re.compile(
    r"(?:收益|赚钱|日赚|提现|返利|返现|返佣|返.{0,4}佣金|佣金.{0,4}(?:到账|秒到|秒结|日结)|"
    r"(?:保证|马上|包|日|秒|立)返(?![还回校程])|"
    r"(?:立马|立即|当天|每单|做完|完成)返\s*(?:\d|[一两二三四五六七八九十百千双]|钱|本金)|"
    r"炒股|荐股|牛股|打新|炒币|虚拟币|USDT|下注|投注|彩金|"
    r"公开区不方便|公开不能讲|不方便细说|不方便细讲|换个平台|"
    r"内部(?:消息|单(?!位)|策略|资料))",
    re.IGNORECASE,
)
FIRST_ORDER_RE = re.compile(r"首单")
FIRST_ORDER_FOLLOW_UP_RE = re.compile(
    r"(?:(?:导师|老师|专人|一对一)带|(?:试听|观察|正式|核心)群)"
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
TOOLING_RE = re.compile(r"(?:内部\s*App|专用\s*App|下载包|安装包|专属包|脚本|激活码|设备指纹|完播率)", re.IGNORECASE)
# "规避 / 绕过" 要说清绕过的是什么；"回放" 多半是课程或会议录像，假流量另有关键词。
# 单说 "绕过验证 / 认证" 不算，软件测试里常见；"调查" 后面接别的名词（问卷、偏差）也不算。
EVASION_RE = re.compile(
    r"(?:反检测|设备指纹|真人操作|"
    r"(?:规避|绕过).{0,6}(?:检测|风控|审核|监管|监测|封号|限流|平台|规则|"
    r"实名|人脸|刷脸|扫脸|侦查|调查(?=的|\W|$)))"
)
BENIGN_CONTEXT_RE = re.compile(r"(?:安全培训|反洗钱|合规培训|反诈宣传|安全教育|禁止广告|禁止私下交易|不收费用|不引导转账)")
# 宣教类短语说的是一个主题。话术词它管不到；链接用途、洗钱、群名这几样，它只管自己所在的
# 分句（见 benign_clause_spans）。"不收费用" 这类否定句不在此列：它否定的词已由 PAYMENT_RE
# 的否定前缀排除，管不到别的信号。
BENIGN_TOPIC_RE = re.compile(
    r"(?:安全培训|反洗钱(?:培训|宣传)?|合规培训|反诈宣传|安全教育)(?:资料群)?|"
    r"洗钱.{0,8}(?:案例|讲解)"
)
# 断句不能只认中文标点，否则【反诈宣传】、"合规培训 | " 这类写法会把后面的话一起盖住。
CLAUSE_BREAK_RE = re.compile(
    r"\n|[^\x00-\x7f\w\s、《》“”]|"  # 中文标点、括号、表情符号
    r"(?<![!-~])[!-)+-/:-@\[-^`{-~]|[!-)+-/:-@\[-^`{-~](?![!-~])|"  # 英文标点，链接和账号内部的不算
    r"(?<![!-~\s])\s+(?![!-~\s])"  # 中文之间的空格；挨着链接、英文、数字的空格只是排版
)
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
    # 有话术词且有佐证；定级看这个，不看 has_conversion
    has_lure: bool = False


def benign_clause_spans(text: str) -> list[tuple[int, int]]:
    """宣教类短语所在分句的位置；短语前后都是空格时只是个标签，只算它自己。"""
    breaks = [match.span() for match in CLAUSE_BREAK_RE.finditer(text)]
    starts = [0, *(end for _, end in breaks)]
    ends = [*(start for start, _ in breaks), len(text)]
    spans: list[tuple[int, int]] = []
    for start, end in zip(starts, ends):
        topic = BENIGN_TOPIC_RE.search(text, start, end)
        if topic is None:
            continue
        is_label = topic.group(0) in text[start:end].split()
        spans.append(topic.span() if is_label else (start, end))
    return spans


def outside_benign_clauses(text: str) -> str:
    """把宣教分句换成等长空白，只留下它管不到的部分。"""
    for start, end in benign_clause_spans(text):
        text = text[:start] + " " * (end - start) + text[end:]
    return text


def _has_lure(text: str) -> bool:
    if STRONG_LURE_RE.search(text) is not None:
        return True
    if CONVERSION_RE.search(text) is None:
        return False
    return LURE_SUPPORT_RE.search(text) is not None or (
        FIRST_ORDER_RE.search(text) is not None
        and FIRST_ORDER_FOLLOW_UP_RE.search(text) is not None
    )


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
        or MONEY_LAUNDERING_PAYMENT_RE.search(outside_benign_clauses(text)) is not None
    )
    has_conversion = has_conversion_context or has_money_laundering_recruitment
    has_lure = has_money_laundering_recruitment or _has_lure(text)
    has_strong_context = (
        has_payment
        or has_lure
        or has_tooling
        or has_evasion
        or (
            (has_contact_or_account or has_channel)
            and STRONG_EMOJI_CONTEXT_RE.search(text) is not None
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
        has_lure=has_lure,
    )


def risk_level_for_profile(profile: SignalProfile, *, jargon_hits: int) -> RiskLevel | None:
    if profile.has_evasion and (profile.has_tooling or profile.has_channel):
        return RiskLevel.HIGH
    if profile.has_payment and profile.has_lure and profile.has_contact_or_account:
        return RiskLevel.HIGH
    if (
        profile.has_lure
        and (profile.has_contact_or_account or profile.has_channel)
        and jargon_hits >= 2
        and not profile.has_payment
    ):
        return RiskLevel.HIGH
    if profile.has_payment and profile.has_lure and profile.has_channel:
        return RiskLevel.MEDIUM
    if profile.has_lure and (profile.has_contact_or_account or profile.has_channel):
        return RiskLevel.MEDIUM
    if profile.has_tooling and (profile.has_channel or profile.has_contact_or_account):
        return RiskLevel.MEDIUM
    if jargon_hits >= 2 and (profile.has_channel or profile.has_contact_or_account):
        return RiskLevel.MEDIUM
    if profile.has_emoji_signal and (
        profile.has_contact_or_account
        or profile.has_channel
        or profile.has_payment
        or profile.has_lure
        or profile.has_tooling
        or profile.has_evasion
    ):
        return RiskLevel.LOW
    return None
