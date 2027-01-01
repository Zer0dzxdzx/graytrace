from __future__ import annotations

import json
import logging
import os
import re
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from functools import lru_cache
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from backend.agents.signal_scoring import (
    BENIGN_TOPIC_RE,
    LURE_SUPPORT_RE,
    SignalProfile,
    benign_clause_spans,
    classify_signal_profile,
    outside_benign_clauses,
    risk_level_for_profile,
)
from backend.core.amounts import split_price_lists
from backend.core.llm import call_llm
from backend.core.safety import (
    ACCOUNT_WORD,
    ADD_Q_LABEL,
    CHAT_APP_LABEL,
    contains_unmasked_sensitive_value,
    mask_sensitive_text,
)
from backend.lexicon.candidates import register_candidate
from contracts.enums import EntityType, EvidenceType, RiskLevel, RiskType
from contracts.models import CleanIntel, Entity, EvidenceItem, RiskFinding

JargonEntry = dict[str, object]

DEFAULT_LLM_MODEL = "offline-demo-model"
LLM_MODEL_ENV_VAR = "LLM_MODEL"


def resolve_llm_model() -> str:
    """Return the LLM model name to use at runtime.

    Reads ``LLM_MODEL`` from the environment so deployments can switch
    providers (e.g. ``deepseek-v4-flash``) without code changes. Falls back to
    ``DEFAULT_LLM_MODEL`` (the offline-demo placeholder used by tests and the
    fully-offline cache path).
    """
    value = os.environ.get(LLM_MODEL_ENV_VAR, "").strip()
    return value or DEFAULT_LLM_MODEL
SLANG_PRIORITY_CANONICALS = {"内部学习群", "群文件", "统一说明", "正式操作"}
SHORT_JARGON_CANONICALS = {"首单"}
CONTEXTUAL_SHORT_JARGON_CANONICALS = {"跟上", "洗钱"}
OVERLAPPING_JARGON_CANONICALS = {"群文件"}
PROTECTED_DUPLICATE_SLANG_CANONICALS = {"换个平台聊"}
# 词库里日常群聊也常用的词。话术没有佐证（profile.has_lure 为假）时不计入黑话命中数，
# 否则 "老师带" + "群文件" 会绕过佐证要求，靠凑够两个命中再次升级。
# 例外是最后兜底的 _has_account_channel_jargon_signal：半脱敏的账号、群和词库词都有时，日常词也算。
EVERYDAY_JARGON_CANONICALS = {
    "老师带", "专人带", "首单", "正式操作", "体验一下流程", "群文件", "内部学习群",
}
JARGON_VARIANT_SEPARATOR_RE = r"[\s\-_·.]*"
JARGON_CONTEXT_WINDOW = 12
MASK_CONTEXT_WINDOW = 12

_JARGON_FALLBACK: list[JargonEntry] = [
    {"word": "纯C源", "aliases": ["C源", "纯c源"]},
    {"word": "老师带", "aliases": ["导师带", "专人带"]},
    {"word": "内部机会", "aliases": ["内部消息", "内部单"]},
    {"word": "进群", "aliases": ["拉群", "入群"]},
    {"word": "体验群", "aliases": ["试听群", "观察群"]},
    {"word": "内部学习群", "aliases": ["内部交流群", "学习群"]},
    {"word": "群文件", "aliases": ["群资料", "群公告"]},
]

ACCOUNT_RE = re.compile(
    r"(?<![A-Za-z0-9_*])"
    r"(?:(?:wx|qq|tg|telegram)[_-]?[A-Za-z0-9_*]{3,24}|"
    r"(?:微信|QQ)\s*[:：_-]?\s*[A-Za-z0-9_*]{3,24})"
    r"(?![A-Za-z0-9_*])",
    re.IGNORECASE,
)
CONTACT_RE = re.compile(r"(?<!\d)1\d{2}(?:\d{8}|\*{4}\d{4})(?!\d)")
CONTACT_LABEL = (
    r"(?:添加我|加我|联系我|联系|私信|找我|加好友|添加好友|致电|拨打|电话|手机号?|邮箱)\s*[:：]?\s*"
)
MASKED_CONTACT_CONTEXT_RE = re.compile(rf"{CONTACT_LABEL}\*{{4}}")
MASKED_CONTACT_BEFORE_RE = re.compile(rf"{CONTACT_LABEL}$")
ACCOUNT_LABEL = (
    rf"(?:{ACCOUNT_WORD}|{CHAT_APP_LABEL}|{ADD_Q_LABEL})"
    r"(?:\s*[:：@_-])?\s*"
)
# 整段脱敏后剩下的 ****；前面带着 "wx_"、"微信" 这类写法的，能看出是账号。
MASKED_VALUE_RE = re.compile(
    r"(?:(?P<account>(?<![A-Za-z0-9_*])"
    rf"(?:(?:wx|qq|tg|telegram)[_-]?|(?P<label>{ACCOUNT_LABEL})))|(?<![A-Za-z0-9_*/.]))"
    r"\*{4,}(?![A-Za-z0-9_*])",
    re.IGNORECASE,
)
MASKED_GROUP_BEFORE_RE = re.compile(r"(?:群号|qq群|微信群)\s*[:：]?\s*$", re.IGNORECASE)
# "官网客服 ****"、"链接找 **** 要" 里的 **** 是人的联系方式，不是链接。
MASKED_LINK_BEFORE_RE = re.compile(
    r"(?:(?:入口|链接|域名|网址|网站|官网|页面)[^，。；！？,;!?\n*找问发给客员]{0,6}|"
    r"(?:打开|点开|点击|访问|下载|复制|看)\s*)$"
)
MASKED_LINK_AFTER_RE = re.compile(r"/|\s*(?:到浏览器|打不开)")
LINK_RE = re.compile(r"https?://[^\s，。；、]+", re.IGNORECASE)
_NUMBER = r"(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s*[万亿wW](?![A-Za-z]))?"
# 「2027元旦」的元不是钱
_YUAN = r"元(?![旦宵])"
# 「费用50%」「价格3天内有效」「只要10分钟」里的数不是钱
_NOT_MONEY = (
    r"(?!\d|[.,]\d|\s*(?:[%％年月日号天周次步折倍成位人名分秒斤]|个|小时|[万亿wW]))"
)
AMOUNT_RE = re.compile(
    rf"(?<!\d)(?:[¥￥]\s*)?(?P<amount_suffix>{_NUMBER})"
    rf"\s*(?P<amount_suffix_unit>{_YUAN}|块(?!\d)|RMB|rmb|人民币)|"
    r"(?P<amount_prefix_unit>RMB|rmb|人民币|[¥￥])\s*"
    rf"(?P<amount_prefix>{_NUMBER})(?!\d)|"
    r"(?:首单只要|首单|只要|金额|费用|价格)\s*"
    rf"(?P<amount_context>{_NUMBER})"
    rf"(?:\s*(?P<amount_context_unit>{_YUAN}|块|RMB|rmb|人民币)(?!\d)|{_NOT_MONEY})"
)
GROUP_RE = re.compile(
    r"(?:群号|qq群|微信群)\s*[:：]?\s*(?:\*{2,}|\d{6,12})",
    re.IGNORECASE,
)
GROUP_PHRASE_RE = re.compile(
    r"(?:内部学习群|内部交流群|体验群|试听群|观察群|正式群|核心群|"
    r"交流群|学习群|微信群|QQ群|群里|群内|群文件|群资料|群公告|"
    r"进群|加群|入群|拉群)(?!体|众)"
)
PLATFORM_RE = re.compile(
    r"(?:外部平台|换个平台聊|换个平台|换平台|换地方说|转别处聊)"
)
TOOL_RE = re.compile(
    r"(?:专用\s*App|内部\s*App|专用软件|内部软件|下载包|安装包|专属包)",
    re.IGNORECASE,
)
MASKED_ENTRY_CONTEXT_RE = re.compile(
    r"(?:入口|链接|域名|路径|页面|引导页|备用路径|口令|客服号|回访|浏览器)"
)
# 换着入口发、绕开直接点击、把人引到站外或让人进了页面再找人：正常通知发链接很少这么写。
ENTRY_DODGE_RE = re.compile(
    r"(?:备用|真实)(?:入口|域名|路径)|(?:入口|域名|页面).{0,12}(?:换成|换到|迁到)|"
    r"(?:不要|别)直接点.{0,12}复制|新口令|提示找(?:助理|专员|客服)|去外部平台"
)
TEACHER_OPPORTUNITY_CONTEXT_RE = re.compile(
    r"(?:老师|导师|讲师).{0,12}(?:机会|进来看看)"
)
FOLLOW_UP_JARGON_CONTEXT_RE = re.compile(
    r"(?:群|收益|名额|老师|导师|内部|首单|体验|机会|返|稳)"
)
MONEY_LAUNDERING_JARGON_CONTEXT_RE = re.compile(
    r"(?:来做|招募|招聘|兼职|日结|一小时|\d+\s*(?:元|块|RMB|人民币|TRX|USDT)|"
    r"转账|添加|联系|报酬|佣金|/start)",
    re.IGNORECASE,
)
STRONG_FRAUD_CONTEXT_RE = re.compile(
    r"(?:公开区不方便|公开不能讲|不方便细说|不方便细讲|换个平台|外部平台|"
    r"完整步骤|完整流程|收益截图|收益图|"
    r"开通资格|专员账号|客服回访|资料群|绝对不会亏)"
)
JOB_CONTEXT_RE = re.compile(r"(?:兼职|日结|任务单|专员账号|日返|收益)")
CHEATING_CONTEXT_RE = re.compile(r"(?:假流量|完播率)")
LABELED_ACCOUNT_VALUE_RE = re.compile(
    r"(?:微信号|微信|vx|v信|qq号|qq|tg号|tg|telegram)"
    r"\s*[:：_-]?\s*(?!\*{2,})[A-Za-z0-9._-]{3,32}",
    re.IGNORECASE,
)
# 脱敏后的私人账号（wx_****、微信 **** 等）。只说 "联系老师" 不算给了账号。
PRIVATE_ACCOUNT_RE = re.compile(
    rf"(?:wx|qq(?:号码?)?|tg|telegram|微信(?:号码?|\s?ID)?|扣扣号?|vx|v信|{CHAT_APP_LABEL}|{ADD_Q_LABEL})"
    r"(?:\s*[:：@_-]|[是为](?:\s*[:：])?|(?:\s*[:：])?\s*[（(【「“])?\s*[A-Za-z0-9_]*\*{2,}",
    re.IGNORECASE,
)
CONTACT_PII_FLAGS = {"phone", "email"}
# 脱敏时记下的类别 → 实体类型，上下文看不出 **** 是什么时用。
MASKED_TYPE_PII_FLAGS = (
    (EntityType.LINK, {"url"}),
    (EntityType.CONTACT, CONTACT_PII_FLAGS),
    (EntityType.ACCOUNT, {"account"}),
)
LOGGER = logging.getLogger(__name__)

# Online 多条情报时,逐条 LLM fallback 调用串行会线性叠加延迟(N×~3s)。
# 每条情报的抽取在 unique intel.id 下相互独立(去重键含 source_intel_id),
# 故可并行发起网络调用、再按原顺序拼接,输出与串行字节等价。并发上限防限流。
_DEFAULT_LLM_MAX_CONCURRENCY = 8


def _llm_max_concurrency() -> int:
    raw = os.environ.get("CLASSIFY_LLM_MAX_CONCURRENCY", "").strip()
    if not raw:
        return _DEFAULT_LLM_MAX_CONCURRENCY
    try:
        value = int(raw)
    except ValueError:
        LOGGER.warning(
            "CLASSIFY_LLM_MAX_CONCURRENCY=%r is not an int; falling back to %d",
            raw,
            _DEFAULT_LLM_MAX_CONCURRENCY,
        )
        return _DEFAULT_LLM_MAX_CONCURRENCY
    if value < 1:
        LOGGER.warning(
            "CLASSIFY_LLM_MAX_CONCURRENCY=%d < 1 is invalid; falling back to %d",
            value,
            _DEFAULT_LLM_MAX_CONCURRENCY,
        )
        return _DEFAULT_LLM_MAX_CONCURRENCY
    return value


class _LLMEntityCandidate(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    type: EntityType
    value_masked: str = Field(alias="valueMasked", min_length=1)
    confidence: float = Field(default=0.75, ge=0.0, le=1.0)


class _LLMRiskFindingCandidate(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    risk_type: RiskType = Field(alias="riskType")
    risk_level: RiskLevel = Field(alias="riskLevel")
    confidence: float = Field(default=0.75, ge=0.0, le=1.0)


class _LLMExtractionCandidate(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    entities: list[_LLMEntityCandidate] = Field(default_factory=list)
    risk_finding: _LLMRiskFindingCandidate | None = Field(
        default=None,
        alias="riskFinding",
    )
    risk_findings: list[_LLMRiskFindingCandidate] = Field(
        default_factory=list,
        alias="riskFindings",
    )


def _load_lexicon() -> list[JargonEntry]:
    """Load the local jargon lexicon, falling back to the Day 3 bootstrap list."""
    path = Path(__file__).resolve().parents[2] / "data" / "lexicon" / "jargon_v0.json"
    if not path.exists():
        return _JARGON_FALLBACK

    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return _JARGON_FALLBACK

    if not isinstance(payload, list):
        return _JARGON_FALLBACK

    entries: list[JargonEntry] = []
    for item in payload:
        if not isinstance(item, dict):
            continue
        word = item.get("word")
        aliases = item.get("aliases", [])
        if not isinstance(word, str) or not word:
            continue
        if not isinstance(aliases, list):
            aliases = []
        entry: JargonEntry = {
            "word": word,
            "aliases": [alias for alias in aliases if isinstance(alias, str)],
        }
        confirmed = item.get("confirmed")
        if isinstance(confirmed, list):
            entry["confirmed"] = [term for term in confirmed if isinstance(term, str)]
        category = item.get("category")
        if isinstance(category, str) and category:
            entry["category"] = category
        entries.append(entry)
    return entries or _JARGON_FALLBACK


def _quote_for_match(text: str, start: int, end: int, window: int = 16) -> str:
    quote_start = max(0, start - window)
    quote_end = min(len(text), end + window)
    return text[quote_start:quote_end].strip()


def _match_value(match: re.Match[str]) -> str:
    return match.group(0)


def _amount_value(match: re.Match[str]) -> str:
    groups = match.groupdict()
    if groups.get("amount_suffix"):
        return f"{groups['amount_suffix']} {groups['amount_suffix_unit']}"
    if groups.get("amount_prefix"):
        return f"{groups['amount_prefix_unit']} {groups['amount_prefix']}"
    if groups.get("amount_context"):
        unit = groups.get("amount_context_unit")
        return f"{groups['amount_context']} {unit}" if unit else groups["amount_context"]
    return match.group(0)


def _account_credential(value: str) -> str:
    normalized = value.strip()
    normalized = re.sub(r"^(?:微信|qq)\s*[:：_-]?", "", normalized, flags=re.IGNORECASE)
    normalized = re.sub(
        r"^(?:wx|qq|tg|telegram)[_-]?", "", normalized, flags=re.IGNORECASE
    )
    return normalized.strip()


def _is_phone_token(value: str) -> bool:
    compact = re.sub(r"\s+", "", value)
    return CONTACT_RE.fullmatch(compact) is not None


def _account_value(match: re.Match[str]) -> str:
    value = _match_value(match)
    credential = _account_credential(value)
    compact_credential = re.sub(r"[\s_:-]+", "", credential)
    if not compact_credential:
        return ""
    if set(compact_credential) == {"*"}:
        return ""
    if _is_phone_token(compact_credential):
        return ""
    return value


def _without_account_label(value: str) -> str:
    """"微信 wx_****k27" 和 "wx_****k27" 是同一个账号，统一写成后一种。"""
    return re.sub(
        r"^(?:微信|qq)\s*[:：_-]?\s*(?=(?:wx|qq|tg|telegram)[_-]?\*{2,})",
        "",
        value,
        flags=re.IGNORECASE,
    )


def _account_key(value: str) -> str:
    return re.sub(rf"^{ACCOUNT_LABEL}", "", value.lower())


def _platform_value(_match: re.Match[str]) -> str:
    return "外部平台"


def _tool_value(match: re.Match[str]) -> str:
    value = re.sub(r"\s+", " ", _match_value(match)).strip()
    if value.lower().endswith("app"):
        return "专用 App" if "专用" in value else value
    return value


def _dedupe_value(entity_type: EntityType, value: str) -> str:
    """去重用的写法：金额不看空格，"199 元" 和 "199元" 算同一个。"""
    if entity_type == EntityType.AMOUNT:
        value = re.sub(r"\s+", "", value)
    return value.lower()


def _make_evidence(
    clean_intel: CleanIntel,
    quote_masked: str,
    *,
    sanitize_quote: bool = False,
) -> EvidenceItem:
    quote = quote_masked or clean_intel.clean_text_masked
    if sanitize_quote and LABELED_ACCOUNT_VALUE_RE.search(quote):
        quote = mask_sensitive_text(quote)
    return EvidenceItem(
        source_intel_id=clean_intel.id,
        quote_masked=quote,
        evidence_type=EvidenceType.SOURCE_QUOTE,
    )


def _add_entity(
    *,
    clean_intel: CleanIntel,
    entity_type: EntityType,
    value_masked: str,
    quote_start: int,
    quote_end: int,
    confidence: float,
    seen: set[tuple[str, str, str]],
    entities: list[Entity],
    evidence_items: list[EvidenceItem],
) -> Entity | None:
    safe_value = (
        mask_sensitive_text(value_masked)
        if entity_type == EntityType.ACCOUNT
        and LABELED_ACCOUNT_VALUE_RE.search(value_masked)
        else value_masked
    )
    value = safe_value.strip(" \t\r\n，。；、,.;")
    if entity_type in (EntityType.ACCOUNT, EntityType.CONTACT):
        value = _without_account_label(value)
    if not value:
        return None

    dedupe_key = (clean_intel.id, entity_type.value, _dedupe_value(entity_type, value))
    if dedupe_key in seen:
        return None
    seen.add(dedupe_key)

    evidence = _make_evidence(
        clean_intel,
        _quote_for_match(clean_intel.clean_text_masked, quote_start, quote_end),
        sanitize_quote=entity_type in (EntityType.ACCOUNT, EntityType.CONTACT),
    )
    evidence_items.append(evidence)
    entity = Entity(
        type=entity_type,
        value_masked=value,
        confidence=confidence,
        evidence_ids=[evidence.id],
    )
    entities.append(entity)
    return entity


def _extract_regex_entities(
    clean_intel: CleanIntel,
    entities: list[Entity],
    evidence_items: list[EvidenceItem],
    seen: set[tuple[str, str, str]],
    suppressed_group_spans: list[tuple[int, int]],
    suppressed_spans: list[tuple[int, int]] | None = None,
) -> list[tuple[int, int]]:
    extractors = (
        (CONTACT_RE, EntityType.CONTACT, 0.9, _match_value),
        (ACCOUNT_RE, EntityType.ACCOUNT, 0.9, _account_value),
        (LINK_RE, EntityType.LINK, 0.9, _match_value),
        (AMOUNT_RE, EntityType.AMOUNT, 0.82, _amount_value),
        (GROUP_RE, EntityType.GROUP, 0.86, _match_value),
        (GROUP_PHRASE_RE, EntityType.GROUP, 0.78, _match_value),
        (PLATFORM_RE, EntityType.PLATFORM, 0.78, _platform_value),
        (TOOL_RE, EntityType.TOOL, 0.82, _tool_value),
    )
    text = clean_intel.clean_text_masked
    occupied_spans: list[tuple[int, int]] = []
    for pattern, entity_type, confidence, value_getter in extractors:
        for match in pattern.finditer(split_price_lists(text) if pattern is AMOUNT_RE else text):
            span = (match.start(), match.end())
            overlaps_suppressed_group = _overlaps(span, suppressed_group_spans)
            if pattern is GROUP_PHRASE_RE and _overlaps(span, suppressed_spans or []):
                continue
            if pattern is GROUP_PHRASE_RE and overlaps_suppressed_group:
                continue
            value = value_getter(match)
            _add_entity(
                clean_intel=clean_intel,
                entity_type=entity_type,
                value_masked=value,
                quote_start=match.start(),
                quote_end=match.end(),
                confidence=confidence,
                seen=seen,
                entities=entities,
                evidence_items=evidence_items,
            )
            if value.strip(" \t\r\n，。；、,.;") and not (
                pattern is GROUP_RE and overlaps_suppressed_group
            ):
                occupied_spans.append(span)

    for match in MASKED_CONTACT_CONTEXT_RE.finditer(text):
        masked_at = match.group(0).rfind("****")
        if masked_at < 0:
            continue
        quote_start = match.start() + masked_at
        entity = _add_entity(
            clean_intel=clean_intel,
            entity_type=EntityType.CONTACT,
            value_masked="****",
            quote_start=quote_start,
            quote_end=quote_start + 4,
            confidence=0.72,
            seen=seen,
            entities=entities,
            evidence_items=evidence_items,
        )
        if entity is not None:
            occupied_spans.append((quote_start, quote_start + 4))

    return occupied_spans


def _masked_value_type(text: str, match: re.Match[str]) -> EntityType | None:
    """只看上下文判断这个 **** 原来是什么，看不出来就返回 None。"""
    if match.group("account"):
        return EntityType.ACCOUNT
    before = text[max(0, match.start() - MASK_CONTEXT_WINDOW) : match.start()]
    if MASKED_CONTACT_BEFORE_RE.search(before) is not None:
        return EntityType.CONTACT
    if MASKED_GROUP_BEFORE_RE.search(before) is not None:
        return EntityType.GROUP
    if (
        MASKED_LINK_BEFORE_RE.search(before) is not None
        or MASKED_LINK_AFTER_RE.match(text, match.end()) is not None
    ):
        return EntityType.LINK
    return None


def _add_masked_entities(
    clean_intel: CleanIntel,
    entities: list[Entity],
    evidence_items: list[EvidenceItem],
    seen: set[tuple[str, str, str]],
) -> None:
    """列出整段脱敏的账号、联系方式和链接。

    要在定级之后调用：正常报名通知也会留微信和链接，多出来的实体不能抬高风险。
    """
    text = clean_intel.clean_text_masked
    flags = set(clean_intel.pii_flags)

    def add(entity_type: EntityType, value: str, start: int, end: int) -> None:
        _add_entity(
            clean_intel=clean_intel,
            entity_type=entity_type,
            value_masked=value,
            quote_start=start,
            quote_end=end,
            confidence=0.72,
            seen=seen,
            entities=entities,
            evidence_items=evidence_items,
        )

    unclear: list[re.Match[str]] = []
    for match in MASKED_VALUE_RE.finditer(text):
        entity_type = _masked_value_type(text, match)
        if entity_type is None:
            unclear.append(match)
        elif entity_type == EntityType.GROUP:
            continue  # "群号 ****" 已由 GROUP_RE 抽出
        elif match.group("label") and flags & CONTACT_PII_FLAGS and "account" not in flags:
            # "加微信 13812345678" 留的是手机号
            add(EntityType.CONTACT, "****", *match.span())
        else:
            value = match.group(0) if entity_type == EntityType.ACCOUNT else "****"
            add(entity_type, value, *match.span())

    if not unclear:
        return
    found = {entity_type for source_id, entity_type, _ in seen if source_id == clean_intel.id}
    for entity_type, type_flags in MASKED_TYPE_PII_FLAGS:
        if flags & type_flags and entity_type.value not in found:
            # 有几处 **** 时分不清哪个是哪个，引文把它们都带上
            add(entity_type, "****", unclear[0].start(), unclear[-1].end())


def _jargon_terms(lexicon: list[JargonEntry]) -> list[tuple[str, str]]:
    terms: dict[str, str] = {}
    for entry in lexicon:
        word = entry.get("word")
        if not isinstance(word, str) or not word:
            continue
        aliases = entry.get("aliases", [])
        if not isinstance(aliases, list):
            aliases = []
        # 两个字的词容易误伤，默认不用；人审核时点过头的照用
        confirmed = entry.get("confirmed", [])
        for term in (word, *aliases):
            if not isinstance(term, str) or not term:
                continue
            if term in confirmed or _accept_jargon_term(term, word):
                terms[term.lower()] = word
    return sorted(
        ((term, canonical) for term, canonical in terms.items()),
        key=lambda item: len(item[0]),
        reverse=True,
    )


def _jargon_category_map(lexicon: list[JargonEntry]) -> dict[str, str]:
    """canonical term (lower) → category，给 _infer_risk_type 用。"""
    mapping: dict[str, str] = {}
    for entry in lexicon:
        word = entry.get("word")
        category = entry.get("category")
        if not isinstance(word, str) or not isinstance(category, str):
            continue
        mapping[word.lower()] = category
    return mapping


# 5 类 RiskType 推断关键词。优先级高 → 低。
# 只放通用说法，不放样例里出现过的账号名、脚本名、卡号段：那等于把答案写进规则。
_CHEATING_KEYWORDS = (
    "刷量", "假流量", "反检测", "设备指纹", "真人操作", "完播率", "养号",
)
_ACCOUNT_TRADE_KEYWORDS = (
    "银行卡", "四件套", "u盾", "网银", "回单",
    # 注：避免 "首单体验" / "体验单" 等通用引流话术误判到 account_trade
)
_TOOL_TRADE_KEYWORDS = (
    "专用app", "专用 app", "下载包", "安装包", "下载我们",
    "vpn", "翻墙", "加速器", "代充", "激活码", "破解版", "脚本下载",
    # 注：避免 "群文件" 等通用引流话术误判到 tool_trade
)
_JOB_SCAM_KEYWORDS = (
    "兼职日结", "高薪兼职", "兼职刷单", "日返", "任务单", "日结收益", "刷单返利",
)


def _infer_risk_type(
    *,
    jargon_categories: set[str],
    entities: list[Entity],
    clean_text: str,
) -> RiskType:
    """Map jargon 类别 + entity 类型 + 关键词信号 → 5 类 RiskType。

    优先级（高→低）：cheating → account_trade → tool_trade → job_scam → fraud_traffic（默认）。
    设计取决于 lexicon category（cheating / job_scam）+ 上面的通用关键词。
    """
    text = clean_text.lower()

    if "cheating" in jargon_categories or any(kw in text for kw in _CHEATING_KEYWORDS):
        return RiskType.CHEATING

    if any(kw in text for kw in _ACCOUNT_TRADE_KEYWORDS):
        return RiskType.ACCOUNT_TRADE

    if any(kw in text for kw in _TOOL_TRADE_KEYWORDS):
        return RiskType.TOOL_TRADE

    if "job_scam" in jargon_categories or any(kw in text for kw in _JOB_SCAM_KEYWORDS):
        return RiskType.JOB_SCAM

    return RiskType.FRAUD_TRAFFIC


def _overlaps(span: tuple[int, int], spans: list[tuple[int, int]]) -> bool:
    start, end = span
    return any(start < used_end and used_start < end for used_start, used_end in spans)


def _accept_jargon_term(term: str, canonical: str) -> bool:
    return (
        canonical in SHORT_JARGON_CANONICALS
        or canonical in CONTEXTUAL_SHORT_JARGON_CANONICALS
        or len(term) > 2
        or len(canonical) > 2
    )


def _accept_jargon_match(
    text: str,
    start: int,
    end: int,
    term: str,
    canonical: str,
) -> bool:
    if canonical == "跟上":
        if end < len(text) and text[end] == "题":
            return False
        context = _local_match_context(text, start, end)
        if FOLLOW_UP_JARGON_CONTEXT_RE.search(context) is None:
            return False
    if canonical == "洗钱":
        if start > 0 and text[start - 1] == "反":
            return False
        if MONEY_LAUNDERING_JARGON_CONTEXT_RE.search(text) is None:
            return False
    if (term.endswith("群") or canonical.endswith("群")) and end < len(text):
        return text[end] not in {"体", "众"}
    return True


def _local_match_context(text: str, start: int, end: int) -> str:
    context_start = max(0, start - JARGON_CONTEXT_WINDOW)
    context_end = min(len(text), end + JARGON_CONTEXT_WINDOW)
    return text[context_start:context_end]


@lru_cache(maxsize=2048)
def _jargon_pattern(term: str, canonical: str) -> re.Pattern[str]:
    if not _allows_jargon_separator_variants(term, canonical):
        return re.compile(re.escape(term), re.IGNORECASE)
    normalized = _compact_jargon(term)
    pattern = JARGON_VARIANT_SEPARATOR_RE.join(re.escape(char) for char in normalized)
    return re.compile(pattern, re.IGNORECASE)


def _allows_jargon_separator_variants(term: str, canonical: str) -> bool:
    normalized = _compact_jargon(term)
    if canonical in SHORT_JARGON_CANONICALS and len(normalized) >= 2:
        return True
    return len(normalized) >= 3


def _compact_jargon(value: str) -> str:
    return re.sub(r"[\s\-_·.]+", "", value.lower())


def _iter_jargon_matches(
    text: str,
    term: str,
    canonical: str,
) -> Iterator[re.Match[str]]:
    return _jargon_pattern(term, canonical).finditer(text)


def _priority_jargon_spans(
    text: str,
    terms: list[tuple[str, str]],
) -> list[tuple[int, int]]:
    spans: list[tuple[int, int]] = []
    for term, canonical in terms:
        if canonical not in SLANG_PRIORITY_CANONICALS:
            continue
        for match in _iter_jargon_matches(text, term, canonical):
            if _accept_jargon_match(text, match.start(), match.end(), term, canonical):
                spans.append((match.start(), match.end()))
    return spans


def _extract_jargon_entities(
    clean_intel: CleanIntel,
    terms: list[tuple[str, str]],
    entities: list[Entity],
    evidence_items: list[EvidenceItem],
    seen: set[tuple[str, str, str]],
    protected_spans: list[tuple[int, int]],
    category_map: dict[str, str] | None = None,
    suppressed_spans: list[tuple[int, int]] | None = None,
) -> tuple[set[str], set[str]]:
    """返回 (hit_canonicals, hit_categories)。category_map 为 None 时 categories 为空集。"""
    text = clean_intel.clean_text_masked
    occupied_spans = list(protected_spans)
    hit_canonicals: set[str] = set()
    hit_categories: set[str] = set()
    cat_lookup = category_map or {}

    def _mark_hit(canonical_key: str) -> None:
        hit_canonicals.add(canonical_key)
        cat = cat_lookup.get(canonical_key)
        if cat:
            hit_categories.add(cat)

    for term, canonical in terms:
        for match in _iter_jargon_matches(text, term, canonical):
            span = (match.start(), match.end())
            if not _accept_jargon_match(
                text,
                match.start(),
                match.end(),
                term,
                canonical,
            ):
                continue
            if _overlaps(span, suppressed_spans or []):
                continue
            canonical_key = canonical.lower()
            if _overlaps(span, protected_spans):
                _mark_hit(canonical_key)
                if canonical in PROTECTED_DUPLICATE_SLANG_CANONICALS:
                    entity = _add_entity(
                        clean_intel=clean_intel,
                        entity_type=EntityType.SLANG,
                        value_masked=match.group(0),
                        quote_start=match.start(),
                        quote_end=match.end(),
                        confidence=0.84,
                        seen=seen,
                        entities=entities,
                        evidence_items=evidence_items,
                    )
                    if entity is not None:
                        occupied_spans.append(span)
                continue
            if _overlaps(span, occupied_spans) and canonical not in OVERLAPPING_JARGON_CANONICALS:
                continue
            entity = _add_entity(
                clean_intel=clean_intel,
                entity_type=EntityType.SLANG,
                value_masked=match.group(0),
                quote_start=match.start(),
                quote_end=match.end(),
                confidence=0.84,
                seen=seen,
                entities=entities,
                evidence_items=evidence_items,
            )
            if entity is not None:
                _mark_hit(canonical_key)
                occupied_spans.append(span)
    return hit_canonicals, hit_categories


def _score_risk(
    *,
    jargon_canonicals: set[str],
    entities: list[Entity],
    jargon_categories: set[str] | None = None,
    clean_text: str = "",
) -> RiskFinding:
    """只看脱敏后的文字定级，不看 pii_flags：同一句话由我们脱敏还是送来时已脱敏，结论要一样。"""
    profile = classify_signal_profile(clean_text)
    # 荐股黑话（纯C源这类）日常聊天里不会出现，和话术词同现也算佐证。
    if profile.has_conversion and "stock_scam" in (jargon_categories or set()):
        profile = replace(profile, has_lure=True)
    jargon_hits = len(jargon_canonicals)
    telling_hits = (
        jargon_hits
        if profile.has_lure
        else len(jargon_canonicals - EVERYDAY_JARGON_CANONICALS)
    )
    profile_level = risk_level_for_profile(profile, jargon_hits=telling_hits)
    inferred_risk_type = _infer_risk_type(
        jargon_categories=jargon_categories or set(),
        entities=entities,
        clean_text=clean_text,
    )
    if profile_level is None and _has_masked_entry_signal(
        clean_text,
        profile,
        entities,
        # "进群" 只说明有群
        slang_hits=len(jargon_canonicals - EVERYDAY_JARGON_CANONICALS - {"进群"}),
    ):
        profile_level = RiskLevel.MEDIUM
    if profile_level is None and _has_teacher_opportunity_lure(clean_text, profile):
        profile_level = RiskLevel.MEDIUM
    if profile_level is None and _has_masked_contact_channel_signal(clean_text, entities):
        profile_level = RiskLevel.LOW
    if profile_level is None and _has_specific_risk_category_signal(
        inferred_risk_type,
        profile,
        entities,
    ):
        profile_level = RiskLevel.MEDIUM
    if profile_level is None and _has_account_channel_jargon_signal(
        jargon_hits,
        entities,
    ):
        profile_level = RiskLevel.MEDIUM
    if profile_level is None and _has_contextual_risk_signal(
        inferred_risk_type,
        # "反洗钱培训资料群" 是群名，不是 "资料群" 话术
        BENIGN_TOPIC_RE.sub(" ", clean_text),
        profile,
        jargon_hits=telling_hits,
    ):
        profile_level = RiskLevel.MEDIUM
    # 话术词没有佐证，但同时留了私人账号和外部链接：不足以定中高风险，也不当没看见。
    # 只留账号不算，体验课、社团报名都会这么写。
    if (
        profile_level is None
        and profile.has_conversion
        and _has_link(clean_text, entities)
        and PRIVATE_ACCOUNT_RE.search(clean_text) is not None
    ):
        profile_level = RiskLevel.LOW
    if profile_level is None:
        raise ValueError("insufficient risk signal")
    level = profile_level

    return RiskFinding(
        risk_type=inferred_risk_type,
        risk_level=level,
        confidence=_risk_confidence(level, jargon_hits, entities),
        evidence_ids=[],  # 实体抽全之后由 _process_intel 填
    )


def _has_link(text: str, entities: list[Entity]) -> bool:
    return any(entity.type == EntityType.LINK for entity in entities) or any(
        _masked_value_type(text, match) == EntityType.LINK
        for match in MASKED_VALUE_RE.finditer(text)
    )


def _has_contact(text: str, entities: list[Entity]) -> bool:
    return PRIVATE_ACCOUNT_RE.search(text) is not None or any(
        entity.type in {EntityType.ACCOUNT, EntityType.CONTACT} for entity in entities
    )


def _has_masked_entry_signal(
    text: str,
    profile: SignalProfile,
    entities: list[Entity],
    *,
    slang_hits: int,
) -> bool:
    return (
        _has_link(text, entities)
        # "仅用于安全教育页面" 说明了链接用途，这个分句里的"链接、页面"不算；别的分句照算。
        and MASKED_ENTRY_CONTEXT_RE.search(outside_benign_clauses(text)) is not None
        # 光有链接不算，会议通知、交作业都会发。只多一个联系方式或只多一个群也不算，
        # "报名链接加咨询电话"、"课件链接发在群里" 都很平常。
        and (
            profile.has_lure
            or slang_hits >= 1
            or ENTRY_DODGE_RE.search(text) is not None
            or (profile.has_channel and _has_contact(text, entities))
        )
    )


def _has_teacher_opportunity_lure(text: str, profile: SignalProfile) -> bool:
    return (
        profile.has_channel
        and TEACHER_OPPORTUNITY_CONTEXT_RE.search(text) is not None
    )


def _has_masked_contact_channel_signal(text: str, entities: list[Entity]) -> bool:
    return (
        _has_contact(text, entities)
        and any(entity.type == EntityType.GROUP for entity in entities)
        # 留微信、拉群本身很平常，还要提到内部资料、收益这类好处
        and LURE_SUPPORT_RE.search(text) is not None
    )


def _has_specific_risk_category_signal(
    risk_type: RiskType,
    profile: SignalProfile,
    entities: list[Entity],
) -> bool:
    if risk_type == RiskType.FRAUD_TRAFFIC:
        return False
    if profile.has_evasion and profile.has_tooling:
        return True
    return profile.has_channel or profile.has_contact_or_account or any(
        entity.type in {EntityType.ACCOUNT, EntityType.GROUP} for entity in entities
    )


def _has_account_channel_jargon_signal(
    jargon_hits: int,
    entities: list[Entity],
) -> bool:
    return (
        jargon_hits >= 1
        and any(entity.type == EntityType.ACCOUNT for entity in entities)
        and any(entity.type == EntityType.GROUP for entity in entities)
    )


def _has_contextual_risk_signal(
    risk_type: RiskType,
    text: str,
    profile: SignalProfile,
    *,
    jargon_hits: int,
) -> bool:
    if risk_type == RiskType.JOB_SCAM:
        return JOB_CONTEXT_RE.search(text) is not None and (jargon_hits >= 1 or profile.has_payment)
    if risk_type == RiskType.CHEATING:
        return CHEATING_CONTEXT_RE.search(text) is not None and (jargon_hits >= 1 or profile.has_evasion)
    if risk_type == RiskType.TOOL_TRADE:
        return profile.has_tooling and (
            profile.has_lure or STRONG_FRAUD_CONTEXT_RE.search(text) is not None
        )
    if risk_type == RiskType.FRAUD_TRAFFIC:
        return (
            (profile.has_lure or STRONG_FRAUD_CONTEXT_RE.search(text) is not None)
            and (
                jargon_hits >= 1
                or profile.has_payment
                or profile.has_channel
                or profile.has_contact_or_account
            )
        )
    return False


def _risk_confidence(level: RiskLevel, jargon_hits: int, entities: list[Entity]) -> float:
    baseline = {
        RiskLevel.LOW: 0.5,
        RiskLevel.MEDIUM: 0.65,
        RiskLevel.HIGH: 0.8,
    }[level]
    evidence_bonus = min(0.05 * jargon_hits + 0.03 * len(entities), 0.15)
    return min(baseline + evidence_bonus, 0.95)


def _risk_rank(level: RiskLevel) -> int:
    return {
        RiskLevel.LOW: 0,
        RiskLevel.MEDIUM: 1,
        RiskLevel.HIGH: 2,
    }[level]


def _llm_prompt(clean_text_masked: str) -> str:
    return (
        "你是反黑灰产情报分类抽取器。只基于以下已脱敏文本补充规则未覆盖的"
        "实体和风险判断，输出严格 JSON，不要解释。\n"
        "交易诱导信号：文本出现首单、体验、按流程做、先不用付费后再操作等"
        "转化话术时，即使缺少明确金额，也至少按 medium 风险判断。\n"
        "RiskType 5 类（选最贴近的一类，否则填 other）：\n"
        "- fraud_traffic：诈骗引流、投资荐股、仿冒老师、群引流话术\n"
        "- account_trade：账号买卖、银行卡四件套、实名号倒卖、走账卡\n"
        "- tool_trade：黑灰产工具贩卖、VPN/翻墙/加速器、代充、激活码\n"
        "- job_scam：兼职诈骗、刷单返利、高薪招聘话术\n"
        "- cheating：刷量、假流量、反检测、设备指纹、真人模拟作弊\n"
        'JSON schema: {"entities":[{"type":"account|group|link|platform|tool|'
        'amount|slang|contact","valueMasked":"脱敏值","confidence":0.0}],'
        '"riskFinding":{"riskType":"fraud_traffic|account_trade|tool_trade|'
        'job_scam|cheating|other","riskLevel":"low|medium|high","confidence":0.0}}\n'
        f"已脱敏文本：{clean_text_masked}"
    )


def _llm_response_text(payload: dict[str, Any]) -> str:
    result = payload.get("result")
    if not isinstance(result, dict):
        raise ValueError("LLM payload result must be an object")
    text = result.get("text")
    if not isinstance(text, str) or not text.strip():
        raise ValueError("LLM payload result.text must be a non-empty string")
    return text


def _json_object_text(text: str) -> str:
    stripped = text.strip()
    if stripped.startswith("```"):
        stripped = re.sub(r"^```(?:json)?\s*", "", stripped, flags=re.IGNORECASE)
        stripped = re.sub(r"\s*```$", "", stripped)
    if stripped.startswith("{"):
        return stripped
    start = stripped.find("{")
    end = stripped.rfind("}")
    if start < 0 or end < start:
        raise ValueError("LLM response does not contain a JSON object")
    return stripped[start : end + 1]


def _parse_llm_payload(payload: dict[str, Any]) -> _LLMExtractionCandidate:
    data = json.loads(_json_object_text(_llm_response_text(payload)))
    return _LLMExtractionCandidate.model_validate(data)


def _seed_seen_entities(
    entities: list[Entity],
    evidence_items: list[EvidenceItem],
) -> set[tuple[str, str, str]]:
    evidence_sources = {item.id: item.source_intel_id for item in evidence_items}
    seen: set[tuple[str, str, str]] = set()
    for entity in entities:
        source_ids = {
            evidence_sources[evidence_id]
            for evidence_id in entity.evidence_ids
            if evidence_id in evidence_sources
        }
        for source_id in source_ids:
            seen.add(
                (
                    source_id,
                    entity.type.value,
                    _dedupe_value(entity.type, entity.value_masked),
                )
            )
    return seen


def _first_llm_risk_finding(
    candidate: _LLMExtractionCandidate,
) -> _LLMRiskFindingCandidate | None:
    if candidate.risk_finding is not None:
        return candidate.risk_finding
    return candidate.risk_findings[0] if candidate.risk_findings else None


def _llm_entity_quote_span(text: str, value_masked: str) -> tuple[int, int] | None:
    """Locate a model-supplied value in the message; None means the model made it up.

    ``text`` is the masked text the model was given, so a real value must appear in
    it; only letter case and spacing may differ. A value cut out of a longer number
    or account (500 元 inside 1500 元) is not in the message either.
    """
    characters = re.sub(r"\s+", "", value_masked)
    if not characters:
        return None
    pattern = r"\s*".join(re.escape(character) for character in characters)
    if re.match(r"[A-Za-z0-9_*]", characters[0]):
        pattern = r"(?<![A-Za-z0-9_*])(?<!\d[.,])" + pattern
    if re.match(r"[A-Za-z0-9_*]", characters[-1]):
        pattern += r"(?![A-Za-z0-9_*]|[.,]\d)"
    match = re.search(pattern, text, re.IGNORECASE)
    return match.span() if match is not None else None


def _is_safe_masked_value(value: str) -> bool:
    return not contains_unmasked_sensitive_value(value)


def _register_slang_candidate(
    *,
    clean_intel: CleanIntel,
    entity: Entity,
    text: str,
    quote_start: int,
    quote_end: int,
) -> None:
    """Forward a newly accepted SLANG entity to the lexicon pending area.

    Failures must not break the analysis pipeline (D-014 red line) — any
    exception is swallowed with a WARNING log.

    Note on frequency semantics: `register_candidate` increments frequency on
    every call, but `_add_entity` dedupes (clean_intel.id, type, value.lower())
    in `seen` before we reach here. Net effect: 1 intel × 1 slang fires at
    most once → recorded `frequency` is the count of distinct intels carrying
    the slang, matching Day 18 spec (`frequency: 3, source_intels: [3 ids]`).
    """
    # context window: slang 前 30 字符 + slang 自身 + 后 30 字符
    context_start = max(0, quote_start - 30)
    context_end = min(len(text), quote_end + 30)
    context = text[context_start:context_end]
    try:
        # 用 raw_intel_id（"intel-001" 这种人读得懂的格式）而非 clean_intel.id (UUID)，
        # demo 时候选区 source_intels 才能展示成 ["intel-007", ...] 而非
        # ["152f58a674744f49b6f4aa1cd51da2a5", ...]。raw_intel_id 是必填字段。
        register_candidate(
            slang=entity.value_masked,
            context=context,
            source_intel_id=clean_intel.raw_intel_id,
        )
    except Exception as exc:
        LOGGER.warning(
            "classify_extract register_candidate failed for %r: %s",
            entity.value_masked,
            exc,
        )


def _apply_llm_candidate(
    *,
    clean_intel: CleanIntel,
    candidate: _LLMExtractionCandidate,
    entities: list[Entity],
    findings: list[RiskFinding],
    evidence_items: list[EvidenceItem],
    seen: set[tuple[str, str, str]],
    finding_index: int,
) -> None:
    text = clean_intel.clean_text_masked
    known_accounts = {
        _account_key(value)
        for source_id, entity_type, value in seen
        if source_id == clean_intel.id
        and entity_type in (EntityType.ACCOUNT.value, EntityType.CONTACT.value)
    }
    for entity_candidate in candidate.entities:
        if not _is_safe_masked_value(entity_candidate.value_masked):
            continue
        quote_span = _llm_entity_quote_span(text, entity_candidate.value_masked)
        if quote_span is None:
            continue
        quote_start, quote_end = quote_span
        # 用原文里的写法，不用模型的写法，保证实体值一定能在原文中找到。
        value = text[quote_start:quote_end]
        # 同一个账号，规则叫账号、模型叫联系方式，不算新实体。
        if entity_candidate.type in (EntityType.ACCOUNT, EntityType.CONTACT):
            account_key = _account_key(value)
            if account_key in known_accounts:
                continue
            known_accounts.add(account_key)
        entity = _add_entity(
            clean_intel=clean_intel,
            entity_type=entity_candidate.type,
            value_masked=value,
            quote_start=quote_start,
            quote_end=quote_end,
            confidence=entity_candidate.confidence,
            seen=seen,
            entities=entities,
            evidence_items=evidence_items,
        )
        if entity is not None and entity_candidate.type == EntityType.SLANG:
            _register_slang_candidate(
                clean_intel=clean_intel,
                entity=entity,
                text=text,
                quote_start=quote_start,
                quote_end=quote_end,
            )

    llm_finding = _first_llm_risk_finding(candidate)
    if llm_finding is None:
        return

    current = findings[finding_index]
    if _risk_rank(llm_finding.risk_level) <= _risk_rank(current.risk_level):
        return
    # 规则已判中危、模型却说是另一类时，要它说得出具体类型且置信度≥0.7，才信它判的高危。
    if (
        current.risk_level != RiskLevel.LOW
        and llm_finding.risk_type != current.risk_type
        and (llm_finding.risk_type == RiskType.OTHER or llm_finding.confidence < 0.7)
    ):
        return
    # 风险类型始终用规则的；模型只能把等级和置信度往上调。
    findings[finding_index] = current.model_copy(
        update={
            "risk_level": llm_finding.risk_level,
            "confidence": max(current.confidence, llm_finding.confidence),
        }
    )


def _try_apply_llm_fallback(
    *,
    clean_intel: CleanIntel,
    entities: list[Entity],
    findings: list[RiskFinding],
    evidence_items: list[EvidenceItem],
    seen: set[tuple[str, str, str]],
    finding_index: int,
    llm_allow_network: bool,
    llm_model: str,
    llm_cache_dir: str | Path | None,
    llm_client: Any | None,
    llm_params: dict[str, Any],
) -> None:
    call_kwargs: dict[str, Any] = {
        "allow_network": llm_allow_network,
        **llm_params,
    }
    if llm_cache_dir is not None:
        call_kwargs["cache_dir"] = llm_cache_dir
    if llm_client is not None:
        call_kwargs["client"] = llm_client

    try:
        payload = call_llm(
            _llm_prompt(clean_intel.clean_text_masked),
            llm_model,
            validate=_parse_llm_payload,
            **call_kwargs,
        )
    except Exception as error:
        LOGGER.info(
            "classify_extract LLM fallback skipped for clean_intel=%s: %s",
            clean_intel.id,
            type(error).__name__,
        )
        return

    try:
        candidate = _parse_llm_payload(payload)
    except (json.JSONDecodeError, ValidationError, ValueError, TypeError):
        return

    _apply_llm_candidate(
        clean_intel=clean_intel,
        candidate=candidate,
        entities=entities,
        findings=findings,
        evidence_items=evidence_items,
        seen=seen,
        finding_index=finding_index,
    )


def _process_intel(
    clean_intel: CleanIntel,
    *,
    entities: list[Entity],
    findings: list[RiskFinding],
    evidence_items: list[EvidenceItem],
    seen_entities: set[tuple[str, str, str]],
    terms: Any,
    category_map: dict[str, str],
    llm_enabled: bool,
    llm_allow_network: bool,
    llm_model: str,
    llm_cache_dir: str | Path | None,
    llm_client: Any | None,
    llm_request_params: dict[str, Any],
) -> None:
    """Extract one intel's entities / risk finding into the supplied buffers.

    Appends in deterministic-then-LLM order. Dedup is intel-scoped (keys carry
    source_intel_id), so passing fresh per-intel buffers yields byte-identical
    output to sharing them across unique-id intels — which is what lets the
    online path parallelize per intel without reordering downstream prompts.
    """
    entity_start = len(entities)
    evidence_start = len(evidence_items)
    profile = classify_signal_profile(clean_intel.clean_text_masked)
    # 宣教分句里的群名、黑话只是在点题，不抽成实体；别的分句不受影响。
    suppressed_spans = (
        benign_clause_spans(clean_intel.clean_text_masked)
        if profile.has_benign_context
        and not profile.has_payment
        and not profile.has_conversion
        and not profile.has_tooling
        and not profile.has_evasion
        else []
    )
    priority_spans = _priority_jargon_spans(
        clean_intel.clean_text_masked,
        terms,
    )
    protected_spans = _extract_regex_entities(
        clean_intel,
        entities,
        evidence_items,
        seen_entities,
        priority_spans,
        suppressed_spans=suppressed_spans,
    )
    per_intel_jargon_canonicals, per_intel_jargon_categories = _extract_jargon_entities(
        clean_intel,
        terms,
        entities,
        evidence_items,
        seen_entities,
        protected_spans,
        category_map=category_map,
        suppressed_spans=suppressed_spans,
    )
    current_entities = entities[entity_start:]

    try:
        finding = _score_risk(
            jargon_canonicals=per_intel_jargon_canonicals,
            jargon_categories=per_intel_jargon_categories,
            clean_text=clean_intel.clean_text_masked,
            entities=current_entities,
        )
    except ValueError:
        finding = None
    _add_masked_entities(clean_intel, entities, evidence_items, seen_entities)
    if finding is None:
        return

    if len(entities) == entity_start:
        evidence_items.append(_make_evidence(clean_intel, clean_intel.clean_text_masked))
    findings.append(finding)
    finding_index = len(findings) - 1
    if llm_enabled:
        _try_apply_llm_fallback(
            clean_intel=clean_intel,
            entities=entities,
            findings=findings,
            evidence_items=evidence_items,
            seen=_seed_seen_entities(entities, evidence_items),
            finding_index=finding_index,
            llm_allow_network=llm_allow_network,
            llm_model=llm_model,
            llm_cache_dir=llm_cache_dir,
            llm_client=llm_client,
            llm_params=llm_request_params,
        )
    # 脱敏盖住的、模型补的实体在定级之后才加进来，也算这条结论的证据
    findings[finding_index] = findings[finding_index].model_copy(
        update={"evidence_ids": [item.id for item in evidence_items[evidence_start:]]}
    )


def run(
    clean_intels: list[CleanIntel],
    *,
    llm_enabled: bool = False,
    llm_allow_network: bool = False,
    llm_model: str = DEFAULT_LLM_MODEL,
    llm_cache_dir: str | Path | None = None,
    llm_client: Any | None = None,
    llm_params: dict[str, Any] | None = None,
) -> tuple[list[Entity], list[RiskFinding], list[EvidenceItem]]:
    """Extract entities and a basic fraud-traffic risk finding without LLM calls."""
    if not clean_intels:
        return [], [], []

    lexicon = _load_lexicon()
    terms = _jargon_terms(lexicon)
    category_map = _jargon_category_map(lexicon)
    entities: list[Entity] = []
    findings: list[RiskFinding] = []
    evidence_items: list[EvidenceItem] = []
    seen_entities: set[tuple[str, str, str]] = set()
    llm_request_params = {"temperature": 0, **(llm_params or {})}

    # Online 多条情报:逐条 LLM 网络调用是主瓶颈(串行 N×~3s)。每条抽取相互
    # 独立(去重键含 source_intel_id),故并行发起、按原顺序拼接,输出等价。
    # 其余路径(offline / 单条 / 纯规则)保持原串行共享去重,字节不变。
    if llm_enabled and llm_allow_network and len(clean_intels) > 1:
        def _isolated(clean_intel: CleanIntel) -> tuple[
            list[Entity], list[RiskFinding], list[EvidenceItem]
        ]:
            local_entities: list[Entity] = []
            local_findings: list[RiskFinding] = []
            local_evidence: list[EvidenceItem] = []
            _process_intel(
                clean_intel,
                entities=local_entities,
                findings=local_findings,
                evidence_items=local_evidence,
                seen_entities=set(),
                terms=terms,
                category_map=category_map,
                llm_enabled=llm_enabled,
                llm_allow_network=llm_allow_network,
                llm_model=llm_model,
                llm_cache_dir=llm_cache_dir,
                llm_client=llm_client,
                llm_request_params=llm_request_params,
            )
            return local_entities, local_findings, local_evidence

        max_workers = min(len(clean_intels), _llm_max_concurrency())
        with ThreadPoolExecutor(max_workers=max_workers) as executor:
            # executor.map preserves input order → identical concat order.
            per_intel_results = list(executor.map(_isolated, clean_intels))
        for local_entities, local_findings, local_evidence in per_intel_results:
            entities.extend(local_entities)
            findings.extend(local_findings)
            evidence_items.extend(local_evidence)
        return entities, findings, evidence_items

    for clean_intel in clean_intels:
        _process_intel(
            clean_intel,
            entities=entities,
            findings=findings,
            evidence_items=evidence_items,
            seen_entities=seen_entities,
            terms=terms,
            category_map=category_map,
            llm_enabled=llm_enabled,
            llm_allow_network=llm_allow_network,
            llm_model=llm_model,
            llm_cache_dir=llm_cache_dir,
            llm_client=llm_client,
            llm_request_params=llm_request_params,
        )

    return entities, findings, evidence_items
