from __future__ import annotations

import json
import logging
import os
import re
from collections import defaultdict
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from backend.agents.risk_rules import Verdict, benign_clause_spans, judge
from backend.core.amounts import split_price_lists
from backend.core.failures import where_it_broke
from backend.core.llm import call_llm
from backend.core.pseudonym import CodedText, CodeKind, code_in, kind_of
from backend.core.safety import (
    ACCOUNT_WORD,
    ADD_Q_LABEL,
    APP_WORD,
    CHAT_APP_LABEL,
    YUAN,
    contains_unmasked_sensitive_value,
)
from backend.core.spelling import Span
from backend.lexicon.candidates import register_candidate
from contracts.enums import EntityType, EvidenceType, RiskLevel, RiskType
from contracts.models import CleanIntel, Entity, EvidenceItem, RiskFinding

JargonEntry = dict[str, object]
LlmAnswerHook = Callable[[str], object]
FailureHook = Callable[[str], object]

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
# 词库里这几类词还能说明是哪种风险
JARGON_CATEGORY_PARTS = {
    "cheating": "刷量黑话", "job_scam": "兼职黑话", "stock_scam": "荐股黑话",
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

# 打码的星号至少两个连着。「wx_****k27*200元」里单独的一个是乘号或分隔，号到它前面为止。
# 「wx_****200元」星号后面紧跟的是钱，也不算号的一部分
_MONEY_NEXT = rf"\d{{1,12}}(?:\.\d{{1,2}})?\s?(?:{YUAN}|块)"
_HANDLE_CHAR = rf"(?:(?!(?<=\*){_MONEY_NEXT})[A-Za-z0-9_]|(?<!\*)\*(?=\*)|(?<=\*)\*)"
ACCOUNT_RE = re.compile(
    r"(?<![A-Za-z0-9_*])"
    rf"(?:(?:wx|qq|tg|telegram)[_-]?{_HANDLE_CHAR}{{3,24}}|"
    rf"(?:微信|QQ)\s*+(?:[:：_-]\s*+)?{_HANDLE_CHAR}{{3,24}})"
    r"(?![A-Za-z0-9_]|\*\*)",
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
    rf"(?:{APP_WORD}[_-]?|(?P<label>{ACCOUNT_LABEL})))|(?<![A-Za-z0-9_*/.]))"
    rf"\*{{4,}}(?!\*|(?!{_MONEY_NEXT})[A-Za-z0-9_])",
    re.IGNORECASE,
)
MASKED_GROUP_BEFORE_RE = re.compile(r"(?:群号|qq群|微信群)\s*[:：]?\s*$", re.IGNORECASE)
CODED_GROUP_BEFORE_RE = re.compile(
    r"(?:qq|微信|扣扣|企鹅|[加进入扣])?[群裙](?:号码?|ID|\d{1,2})?\s*[:：_是为→👉】-]?\s*$", re.IGNORECASE
)
# "官网客服 ****"、"链接找 **** 要" 里的 **** 是人的联系方式，不是链接。
MASKED_LINK_BEFORE_RE = re.compile(
    r"(?:(?:入口|链接|域名|网址|网站|官网|页面)[^，。；！？,;!?\n*找问发给客员]{0,6}|"
    r"(?:打开|点开|点击|访问|下载|复制|看)\s*)$"
)
MASKED_LINK_AFTER_RE = re.compile(r"/|\s*(?:到浏览器|打不开)")
LINK_RE = re.compile(r"https?://[^\s，。；、]+", re.IGNORECASE)
_NUMBER = r"(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s*[万亿wW](?![A-Za-z]))?"
# 「费用50%」「价格3天内有效」「只要10分钟」里的数不是钱
_NOT_MONEY = (
    r"(?!\d|[.,]\d|\s*(?:[%％年月日号天周次步折倍成位人名分秒斤]|个|小时|[万亿wW]))"
)
AMOUNT_RE = re.compile(
    rf"(?<!\d)(?:[¥￥]\s*)?(?P<amount_suffix>{_NUMBER})"
    rf"\s*(?P<amount_suffix_unit>{YUAN}|块(?!\d)|RMB|rmb|人民币)|"
    r"(?P<amount_prefix_unit>RMB|rmb|人民币|[¥￥])\s*"
    rf"(?P<amount_prefix>{_NUMBER})(?!\d)|"
    r"(?:首单只要|首单|只要|金额|费用|价格)\s*"
    rf"(?P<amount_context>{_NUMBER})"
    rf"(?:\s*(?P<amount_context_unit>{YUAN}|块|RMB|rmb|人民币)(?!\d)|{_NOT_MONEY})"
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
FOLLOW_UP_JARGON_CONTEXT_RE = re.compile(
    r"(?:群|收益|名额|老师|导师|内部|首单|体验|机会|返|稳)"
)
MONEY_LAUNDERING_JARGON_CONTEXT_RE = re.compile(
    r"(?:来做|招募|招聘|兼职|日结|一小时|\d\s*(?:元|块|RMB|人民币|TRX|USDT)|"
    r"转账|添加|联系|报酬|佣金|/start)",
    re.IGNORECASE,
)
# 脱敏后的私人账号（wx_****、微信 **** 等）。只说 "联系老师" 不算给了账号。
CONTACT_PII_FLAGS = {"phone", "email"}
# 脱敏时记下的类别 → 实体类型，上下文看不出 **** 是什么时用。
MASKED_TYPE_PII_FLAGS = (
    (EntityType.LINK, {"url"}),
    (EntityType.CONTACT, CONTACT_PII_FLAGS),
    (EntityType.ACCOUNT, {"account"}),
)
# 代号自己说明了 **** 原来是哪种号。身份证号不是账号也不是联系方式，不列
TYPE_BY_CODE_KIND = {
    CodeKind.ACCOUNT: EntityType.ACCOUNT,
    CodeKind.CONTACT: EntityType.CONTACT,
    CodeKind.LINK: EntityType.LINK,
    CodeKind.CARD: EntityType.ACCOUNT,
}
_PERSON_TYPES = {EntityType.ACCOUNT, EntityType.CONTACT}
LLM_TYPES_BY_CODE_KIND = {
    CodeKind.ACCOUNT: {*_PERSON_TYPES, EntityType.GROUP},
    CodeKind.CONTACT: _PERSON_TYPES,
    CodeKind.LINK: {EntityType.LINK},
    CodeKind.CARD: _PERSON_TYPES,
    CodeKind.IDENTITY: set(),
}
_CLAUSE_END_RE = re.compile(r"[，。；！？;!?\n]|(?<!\d),|,(?!\d)")
_MAX_CLAUSE = 80
_DIGIT = r"\d一二两三四五六七八九十百千万"
# 这样挨着的两个字不能从中间切开：「一批」「二十」「这笔」「人家」
_JOINED_RE = re.compile(rf"[{_DIGIT}第这那每几半][{_DIGIT}批个条张名位单笔台套件份次天年月块元下]|人家")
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


def _cut(text: CodedText, start: int, end: int) -> str:
    """原文里的一段。「微信500元」切成「微信500」会像没打码的号，存案件时过不了检查，就多带几个字。"""
    while contains_unmasked_sensitive_value(quote := text.slice(start, end).strip()):
        if start == 0 and end >= len(text.plain):
            break
        start, end = max(0, start - 4), end + 4
    return quote


def _quote_for_match(text: CodedText, start: int, end: int, window: int = 16) -> str:
    return _cut(text, max(0, start - window), end + window)


def _match_value(match: re.Match[str]) -> str:
    return match.group(0)


def _amount_value(match: re.Match[str]) -> str:
    groups = match.groupdict()
    value = match.group(0)
    if groups.get("amount_suffix"):
        value = f"{groups['amount_suffix']} {groups['amount_suffix_unit']}"
    elif groups.get("amount_prefix"):
        value = f"{groups['amount_prefix_unit']} {groups['amount_prefix']}"
    elif groups.get("amount_context"):
        unit = groups.get("amount_context_unit")
        value = f"{groups['amount_context']} {unit}" if unit else groups["amount_context"]
    # 「3004126206479611 块」单独拿出来像卡号，存案件时过不了检查。这么长的也不会是钱
    return "" if contains_unmasked_sensitive_value(value) else value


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
    # 文字已经打过码，没有星号的不是号：「微信500元一个」「微信8.0」「微信*D4022」
    if "**" not in compact_credential or set(compact_credential) == {"*"}:
        return ""
    if _is_phone_token(compact_credential):
        return ""
    return value


def _without_account_label(value: str) -> str:
    """"微信 wx_****k27" 和 "wx_****k27" 是同一个账号，统一写成后一种。"""
    return re.sub(
        rf"^(?:微信|qq)\s*[:：_-]?\s*(?={APP_WORD}[_-]?\*{{2,}})",
        "",
        value,
        flags=re.IGNORECASE,
    )


def _account_key(value: str) -> str:
    return code_in(value) or re.sub(rf"^{ACCOUNT_LABEL}", "", value.lower())


def _platform_value(_match: re.Match[str]) -> str:
    return "外部平台"


def _tool_value(match: re.Match[str]) -> str:
    value = re.sub(r"\s+", " ", _match_value(match)).strip()
    if value.lower().endswith("app"):
        return "专用 App" if "专用" in value else value
    return value


def _dedupe_value(entity_type: EntityType, value: str) -> str:
    """去重用的写法：代号相同就是同一个号；金额不看空格，"199 元" 和 "199元" 算同一个。"""
    if code := code_in(value):
        return f"****{code}"
    if entity_type == EntityType.AMOUNT:
        value = re.sub(r"\s+", "", value)
    return value.lower()


def _make_evidence(clean_intel: CleanIntel, quote_masked: str) -> EvidenceItem:
    return EvidenceItem(
        source_intel_id=clean_intel.id,
        quote_masked=quote_masked or clean_intel.clean_text_masked,
        evidence_type=EvidenceType.SOURCE_QUOTE,
    )


@lru_cache(maxsize=64)
def _coded_text(text: str) -> CodedText:
    """一条材料里有几百个号时，每个号都要看一遍全文。"""
    return CodedText(text)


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
    """quote_start 和 quote_end 是去掉代号以后的位置，见 CodedText。"""
    value = value_masked.strip(" \t\r\n，。；、,.;")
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
        _quote_for_match(_coded_text(clean_intel.clean_text_masked), quote_start, quote_end),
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
) -> list[tuple[EntityType, Span]]:
    """抽出写法固定的实体，返回每一处是什么、在哪里。"""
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
    coded = CodedText(clean_intel.clean_text_masked)
    text = coded.plain
    found: list[tuple[EntityType, Span]] = []
    for pattern, entity_type, confidence, value_getter in extractors:
        for match in pattern.finditer(split_price_lists(text) if pattern is AMOUNT_RE else text):
            span = (match.start(), match.end())
            overlaps_suppressed_group = _overlaps(span, suppressed_group_spans)
            if pattern is GROUP_PHRASE_RE and _overlaps(span, suppressed_spans or []):
                continue
            if pattern is GROUP_PHRASE_RE and overlaps_suppressed_group:
                continue
            value = value_getter(match)
            if "*" in value:
                value = coded.slice(*span)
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
                found.append((entity_type, span))

    for match in MASKED_CONTACT_CONTEXT_RE.finditer(text):
        masked_at = match.group(0).rfind("****")
        if masked_at < 0:
            continue
        quote_start = match.start() + masked_at
        entity = _add_entity(
            clean_intel=clean_intel,
            entity_type=EntityType.CONTACT,
            value_masked=coded.slice(quote_start, quote_start + 4),
            quote_start=quote_start,
            quote_end=quote_start + 4,
            confidence=0.72,
            seen=seen,
            entities=entities,
            evidence_items=evidence_items,
        )
        if entity is not None:
            found.append((EntityType.CONTACT, (quote_start, quote_start + 4)))

    return found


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


def _coded_entity(
    text: str, match: re.Match[str], code: str, flags: set[str]
) -> tuple[EntityType, int] | None:
    """带代号的 **** 是什么，值从哪个字算起。种类看代号，不用猜上下文。"""
    stars = match.start() + match.group(0).index("*")
    kind = kind_of(code)
    if match.group("account"):
        # 「微信 ****mnpq」可能送来时就打过码，尾巴只是碰巧像电话的代号。
        # 前面写了「微信」，这条里又真的遮过电话，才算电话
        masked_here = flags & dict(MASKED_TYPE_PII_FLAGS).get(TYPE_BY_CODE_KIND.get(kind), set())
        if not (match.group("label") and masked_here):
            return EntityType.ACCOUNT, match.start()
    if kind == CodeKind.ACCOUNT and not match.group("account"):
        # 群号和 QQ 号都是一串数字，只有前面的字能分清
        before = max(0, stars - MASK_CONTEXT_WINDOW)
        if group := CODED_GROUP_BEFORE_RE.search(text, before, stars):
            return EntityType.GROUP, group.start()
    entity_type = TYPE_BY_CODE_KIND.get(kind)
    if entity_type is None:
        return None
    return entity_type, match.start() if entity_type == EntityType.ACCOUNT else stars


def _add_masked_entities(
    clean_intel: CleanIntel,
    entities: list[Entity],
    evidence_items: list[EvidenceItem],
    seen: set[tuple[str, str, str]],
) -> None:
    """列出整段脱敏的账号、联系方式和链接。

    要在定级之后调用：正常报名通知也会留微信和链接，多出来的实体不能抬高风险。
    """
    coded = CodedText(clean_intel.clean_text_masked)
    text = coded.plain
    flags = set(clean_intel.pii_flags)
    known = {value for source_id, _, value in seen if source_id == clean_intel.id}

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
        if code := coded.code_at(match.end()):
            found_entity = _coded_entity(text, match, code, flags)
            if found_entity is not None and f"****{code}" not in known:
                known.add(f"****{code}")
                entity_type, start = found_entity
                add(entity_type, coded.slice(start, match.end()), start, match.end())
            continue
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


@dataclass(frozen=True)
class _JargonHit:
    canonical: str
    span: Span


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
        if not _offers_to_launder(text):
            return False
    if (term.endswith("群") or canonical.endswith("群")) and end < len(text):
        return text[end] not in {"体", "众"}
    return True


@lru_cache(maxsize=32)
def _offers_to_launder(text: str) -> bool:
    """整条消息里有没有招人、报酬、联系这些话。一条里几百处「洗钱」问的是同一件事，记住答案。"""
    return MONEY_LAUNDERING_JARGON_CONTEXT_RE.search(text) is not None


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
    suppressed_spans: list[tuple[int, int]] | None = None,
) -> list[_JargonHit]:
    text = CodedText(clean_intel.clean_text_masked).plain
    occupied_spans = list(protected_spans)
    hits: list[_JargonHit] = []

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
            if _overlaps(span, protected_spans):
                hits.append(_JargonHit(canonical, span))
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
                hits.append(_JargonHit(canonical, span))
                occupied_spans.append(span)
    return hits


def _known_parts(
    text: str,
    found: list[tuple[EntityType, Span]],
    jargon: list[_JargonHit],
    categories: dict[str, str],
) -> dict[str, list[Span]]:
    """抽实体时已经认出来的，也当成意思成分交给 risk_rules。"""
    parts: dict[str, list[Span]] = defaultdict(list)
    names = {EntityType.ACCOUNT: "账号", EntityType.CONTACT: "账号", EntityType.LINK: "链接"}
    for entity_type, span in found:
        if entity_type in names:
            parts[names[entity_type]].append(span)
    for match in MASKED_VALUE_RE.finditer(text):
        if name := names.get(_masked_value_type(text, match)):
            parts[name].append(match.span())
    for hit in jargon:
        parts[JARGON_CATEGORY_PARTS.get(categories.get(hit.canonical, ""), "黑话")].append(hit.span)
    return parts


def _word_start(text: str, start: int) -> int:
    """从「批业主电话」退到「一批业主电话」。"""
    while start and _JOINED_RE.match(text, start - 1):
        start -= 1
    return start


def _verdict_quotes(clean_intel: CleanIntel, verdict: Verdict) -> list[str]:
    """判定用到的是原文里的哪几个字，按用到的先后排。"""
    coded = _coded_text(clean_intel.clean_text_masked)
    return list(
        dict.fromkeys(
            coded.slice(_word_start(coded.plain, start), end).strip() for start, end in verdict.spans
        )
    )


def _add_quote_evidence(
    clean_intel: CleanIntel,
    verdict: Verdict,
    evidence_items: list[EvidenceItem],
    evidence_start: int,
) -> None:
    """判定用到的话，实体的证据里还没有的，补一条证据：那几个字所在的整个分句。"""
    coded = _coded_text(clean_intel.clean_text_masked)
    for start, end in verdict.spans:
        before = [match.end() for match in _CLAUSE_END_RE.finditer(coded.plain, 0, start)]
        after = _CLAUSE_END_RE.search(coded.plain, end)
        clause = (before[-1] if before else 0, after.start() if after else len(coded.plain))
        quote = (
            _cut(coded, *clause)
            if clause[1] - clause[0] <= _MAX_CLAUSE
            else _quote_for_match(coded, start, end)
        )
        if not any(quote in item.quote_masked for item in evidence_items[evidence_start:]):
            evidence_items.append(_make_evidence(clean_intel, quote))


def _risk_confidence(level: RiskLevel, jargon_hits: int, entity_count: int) -> float:
    baseline = {
        RiskLevel.LOW: 0.5,
        RiskLevel.MEDIUM: 0.65,
        RiskLevel.HIGH: 0.8,
    }[level]
    evidence_bonus = min(0.05 * jargon_hits + 0.03 * entity_count, 0.15)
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


def _llm_entity_quote_span(
    coded: CodedText, entity_type: EntityType, value_masked: str
) -> tuple[int, int] | None:
    """Locate a model-supplied value in the message; None means the model made it up.

    ``coded.plain`` is the text the model was given, so a real value must appear in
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
    for match in re.finditer(pattern, coded.plain, re.IGNORECASE):
        # 原文有几处 **** 时，要找种类对得上的那一处
        code = coded.code_at(match.end())
        if code is None or entity_type in LLM_TYPES_BY_CODE_KIND[kind_of(code)]:
            return match.span()
    return None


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
    coded = CodedText(clean_intel.clean_text_masked)
    known_accounts = {
        _account_key(value)
        for source_id, entity_type, value in seen
        if source_id == clean_intel.id
        and entity_type in (EntityType.ACCOUNT.value, EntityType.CONTACT.value)
    }
    for entity_candidate in candidate.entities:
        if not _is_safe_masked_value(entity_candidate.value_masked):
            continue
        quote_span = _llm_entity_quote_span(
            coded, entity_candidate.type, entity_candidate.value_masked
        )
        if quote_span is None:
            continue
        quote_start, quote_end = quote_span
        # 用原文里的写法，不用模型的写法，保证实体值一定能在原文中找到。
        value = coded.slice(quote_start, quote_end)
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
                text=coded.plain,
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
    on_llm_answer: LlmAnswerHook | None,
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
            # 代号不发给模型：模型用不上，还会让同一句话对不上以前存下的回答
            _llm_prompt(CodedText(clean_intel.clean_text_masked).plain),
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
    if on_llm_answer is not None:
        on_llm_answer(clean_intel.id)


def _process_intel(
    clean_intel: CleanIntel,
    *,
    entities: list[Entity],
    findings: list[RiskFinding],
    evidence_items: list[EvidenceItem],
    seen_entities: set[tuple[str, str, str]],
    terms: list[tuple[str, str]],
    categories: dict[str, str],
    llm_enabled: bool,
    llm_allow_network: bool,
    llm_model: str,
    llm_cache_dir: str | Path | None,
    llm_client: Any | None,
    llm_request_params: dict[str, Any],
    on_llm_answer: LlmAnswerHook | None,
) -> None:
    """Extract one intel's entities / risk finding into the supplied buffers.

    Appends in deterministic-then-LLM order. Dedup is intel-scoped (keys carry
    source_intel_id), so every intel can have its own fresh buffers: one intel
    can fail, or run in parallel, without touching the output of the others.
    """
    entity_start = len(entities)
    evidence_start = len(evidence_items)
    # 定级和找黑话都看去掉代号的文字：同一句话有没有代号，结论要一样
    plain_text = CodedText(clean_intel.clean_text_masked).plain
    # 宣教分句里的群名、黑话只是在点题，不抽成实体；别的分句不受影响。
    suppressed_spans = benign_clause_spans(plain_text)
    priority_spans = _priority_jargon_spans(plain_text, terms)
    found = _extract_regex_entities(
        clean_intel,
        entities,
        evidence_items,
        seen_entities,
        priority_spans,
        suppressed_spans=suppressed_spans,
    )
    jargon = _extract_jargon_entities(
        clean_intel,
        terms,
        entities,
        evidence_items,
        seen_entities,
        [span for _, span in found],
        suppressed_spans=suppressed_spans,
    )
    verdict = judge(plain_text, _known_parts(plain_text, found, jargon, categories))
    found_count = len(entities) - entity_start
    _add_masked_entities(clean_intel, entities, evidence_items, seen_entities)
    if verdict is None:
        return

    findings.append(
        RiskFinding(
            risk_type=verdict.risk_type,
            risk_level=verdict.level,
            confidence=_risk_confidence(
                verdict.level, len({hit.canonical for hit in jargon}), found_count
            ),
            quotes_masked=_verdict_quotes(clean_intel, verdict),
        )
    )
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
            on_llm_answer=on_llm_answer,
        )
    _add_quote_evidence(clean_intel, verdict, evidence_items, evidence_start)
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
    on_llm_answer: LlmAnswerHook | None = None,
    on_failure: FailureHook | None = None,
) -> tuple[list[Entity], list[RiskFinding], list[EvidenceItem]]:
    """Extract entities, at most one risk finding per message, and the evidence.

    Rules and the lexicon decide first. on_llm_answer gets the id of every
    message whose LLM answer was actually used; it may be called from threads.

    With on_failure, an unexpected error in one message does not stop the others:
    the hook gets its id and nothing is returned for it. Without it, or when no
    message could be analysed, the error is raised.
    """
    if not clean_intels:
        return [], [], []

    lexicon = _load_lexicon()
    terms = _jargon_terms(lexicon)
    categories = {
        str(entry["word"]): str(entry["category"]) for entry in lexicon if "category" in entry
    }
    llm_request_params = {"temperature": 0, **(llm_params or {})}
    errors: list[Exception] = []

    def analyze(
        clean_intel: CleanIntel,
    ) -> tuple[list[Entity], list[RiskFinding], list[EvidenceItem]]:
        entities: list[Entity] = []
        findings: list[RiskFinding] = []
        evidence_items: list[EvidenceItem] = []
        try:
            _process_intel(
                clean_intel,
                entities=entities,
                findings=findings,
                evidence_items=evidence_items,
                seen_entities=set(),
                terms=terms,
                categories=categories,
                llm_enabled=llm_enabled,
                llm_allow_network=llm_allow_network,
                llm_model=llm_model,
                llm_cache_dir=llm_cache_dir,
                llm_client=llm_client,
                llm_request_params=llm_request_params,
                on_llm_answer=on_llm_answer,
            )
        except Exception as error:
            if on_failure is None:
                raise
            LOGGER.error(
                "classify_extract failed for clean_intel=%s: %s", clean_intel.id, where_it_broke(error)
            )
            errors.append(error)
            on_failure(clean_intel.id)
            return [], [], []
        return entities, findings, evidence_items

    # 联网时慢在等大模型回答。各条互不相干，所以同时问，再按原来的顺序拼起来
    if llm_enabled and llm_allow_network and len(clean_intels) > 1:
        with ThreadPoolExecutor(min(len(clean_intels), _llm_max_concurrency())) as executor:
            results = list(executor.map(analyze, clean_intels))
    else:
        results = [analyze(clean_intel) for clean_intel in clean_intels]
    # 一条都没分析成，多半是程序坏了，不是哪条消息特别
    if len(errors) == len(clean_intels):
        raise errors[0]
    return (
        [entity for entities, _, _ in results for entity in entities],
        [finding for _, findings, _ in results for finding in findings],
        [item for _, _, evidence_items in results for item in evidence_items],
    )
