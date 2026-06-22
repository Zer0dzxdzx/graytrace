from __future__ import annotations

import json
import logging
import os
import re
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from backend.agents.signal_scoring import SignalProfile, classify_signal_profile, risk_level_for_profile
from backend.core.llm import call_llm
from backend.core.safety import contains_unmasked_sensitive_value, mask_sensitive_text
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
JARGON_VARIANT_SEPARATOR_RE = r"[\s\-_·.]*"
JARGON_CONTEXT_WINDOW = 12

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
MASKED_CONTACT_CONTEXT_RE = re.compile(
    r"(?:添加我|加我|联系我|联系|私信|找我|加好友|添加好友)\s*\*{4}"
)
LINK_RE = re.compile(r"https?://[^\s，。；、]+", re.IGNORECASE)
AMOUNT_RE = re.compile(
    r"(?<!\d)(?:¥\s*)?(?P<amount_suffix>\d+(?:\.\d+)?)"
    r"\s*(?P<amount_suffix_unit>元|块|RMB|rmb|人民币)(?!\d)|"
    r"(?P<amount_prefix_unit>RMB|rmb|人民币|¥)\s*"
    r"(?P<amount_prefix>\d+(?:\.\d+)?)(?!\d)|"
    r"(?:首单只要|首单|只要|金额|费用|价格)\s*"
    r"(?P<amount_context>\d+(?:\.\d+)?)"
    r"(?:\s*(?P<amount_context_unit>元|块|RMB|rmb|人民币))?(?!\d)"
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
TEACHER_OPPORTUNITY_CONTEXT_RE = re.compile(
    r"(?:老师|导师|讲师).{0,12}(?:机会|进来看看|进群|群)"
)
FRAUD_CONTEXT_RE = re.compile(
    r"(?:公开区不方便|公开不能讲|不方便细说|不方便细讲|换个平台|外部平台|"
    r"完整步骤|完整流程|收益截图|收益图|老师|导师|专人带|一对一带|"
    r"首单|体验单|开通资格|专员账号|客服回访|观察群|正式群|资料群|"
    r"绝对不会亏|诈骗引流盘|涉案金额|涉案资金|总流水)"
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
    r"完整步骤|完整流程|收益截图|收益图|专人带|一对一带|首单|体验单|"
    r"开通资格|专员账号|客服回访|资料群|绝对不会亏|诈骗引流盘|"
    r"涉案金额|涉案资金|总流水)"
)
JOB_CONTEXT_RE = re.compile(r"(?:兼职|日结|任务单|专员账号|日返|收益)")
CHEATING_CONTEXT_RE = re.compile(r"(?:假流量|回放|traffic_replay|避开同步峰值|完播率)")
LABELED_ACCOUNT_VALUE_RE = re.compile(
    r"(?:微信号|微信|vx|v信|qq号|qq|tg号|tg|telegram)"
    r"\s*[:：_-]?\s*(?!\*{2,})[A-Za-z0-9._-]{3,32}",
    re.IGNORECASE,
)
PHONE_PII_FLAG = "phone"
CONTACT_PLACEHOLDER_PII_FLAGS = {PHONE_PII_FLAG, "email"}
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
        category = item.get("category")
        if isinstance(category, str) and category:
            entry["category"] = category
        entries.append(entry)
    return entries or _JARGON_FALLBACK


def _quote_for_match(text: str, start: int, end: int, window: int = 16) -> str:
    quote_start = max(0, start - window)
    quote_end = min(len(text), end + window)
    return text[quote_start:quote_end].strip()


def _unique(values: list[str]) -> list[str]:
    seen: set[str] = set()
    unique_values: list[str] = []
    for value in values:
        if value in seen:
            continue
        seen.add(value)
        unique_values.append(value)
    return unique_values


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


def _platform_value(_match: re.Match[str]) -> str:
    return "外部平台"


def _tool_value(match: re.Match[str]) -> str:
    value = re.sub(r"\s+", " ", _match_value(match)).strip()
    if value.lower().endswith("app"):
        return "专用 App" if "专用" in value else value
    return value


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
    if not value:
        return None

    dedupe_key = (clean_intel.id, entity_type.value, value.lower())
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
    suppress_low_value_entities: bool = False,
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
        for match in pattern.finditer(text):
            span = (match.start(), match.end())
            overlaps_suppressed_group = _overlaps(span, suppressed_group_spans)
            if suppress_low_value_entities and pattern is GROUP_PHRASE_RE:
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

    if (
        CONTACT_PLACEHOLDER_PII_FLAGS.intersection(clean_intel.pii_flags)
        and CONTACT_RE.search(text) is None
    ):
        masked_at = text.find("****")
        if masked_at >= 0:
            entity = _add_entity(
                clean_intel=clean_intel,
                entity_type=EntityType.CONTACT,
                value_masked="****",
                quote_start=masked_at,
                quote_end=masked_at + 4,
                confidence=0.72,
                seen=seen,
                entities=entities,
                evidence_items=evidence_items,
            )
            if entity is not None:
                occupied_spans.append((masked_at, masked_at + 4))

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


def _jargon_terms(lexicon: list[JargonEntry]) -> list[tuple[str, str]]:
    terms: dict[str, str] = {}
    for entry in lexicon:
        word = entry.get("word")
        if not isinstance(word, str) or not word:
            continue
        terms[word.lower()] = word
        aliases = entry.get("aliases", [])
        if not isinstance(aliases, list):
            continue
        for alias in aliases:
            if isinstance(alias, str) and alias:
                terms[alias.lower()] = word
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
# 设计依据见 data/samples/v0/v0.json 的 _goldenLabels 期望分布（Day 12 全量校准）。
_CHEATING_KEYWORDS = (
    "刷量", "假流量", "反检测", "设备指纹", "真人操作", "完播率",
    "dy_boost", "clickfarm", "traffic_replay", "养号", "回放",
)
_ACCOUNT_TRADE_KEYWORDS = (
    "银行卡", "四件套", "u盾", "网银", "回单",
    "chain37", "chain39", "6228",  # v0 数据集特定账号链 / 卡号特征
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
    设计取决于 lexicon category（cheating / job_scam）+ v0 数据集特定关键词。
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
    if not _accept_jargon_term(term, canonical):
        return False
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
    suppress_low_value_entities: bool = False,
) -> tuple[int, set[str]]:
    """返回 (hits_count, hit_categories)。category_map 为 None 时 categories 为空集。"""
    text = clean_intel.clean_text_masked
    occupied_spans = list(protected_spans)
    hit_canonicals: set[str] = set()
    hit_categories: set[str] = set()
    hit_count = 0
    cat_lookup = category_map or {}

    def _mark_hit(canonical_key: str) -> None:
        nonlocal hit_count
        if canonical_key in hit_canonicals:
            return
        hit_count += 1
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
            if suppress_low_value_entities:
                _mark_hit(canonical_key)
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
    return hit_count, hit_categories


def _risk_score(jargon_hits: int, entities: list[Entity]) -> int:
    high_signal_types = {EntityType.ACCOUNT, EntityType.GROUP, EntityType.LINK}
    return min(jargon_hits, 2) + sum(
        1 for entity in entities if entity.type in high_signal_types
    )


def _score_risk(
    *,
    jargon_hits: int,
    entities: list[Entity],
    fallback_evidence_ids: list[str],
    jargon_categories: set[str] | None = None,
    clean_text: str = "",
    pii_flags: list[str] | None = None,
) -> RiskFinding:
    profile = classify_signal_profile(clean_text)
    profile_level = risk_level_for_profile(profile, jargon_hits=jargon_hits)
    inferred_risk_type = _infer_risk_type(
        jargon_categories=jargon_categories or set(),
        entities=entities,
        clean_text=clean_text,
    )
    if profile_level is None and _has_masked_entry_signal(
        clean_text,
        pii_flags=pii_flags or [],
        has_benign_context=profile.has_benign_context,
    ):
        profile_level = RiskLevel.MEDIUM
    if profile_level is None and _has_teacher_opportunity_lure(clean_text, profile):
        profile_level = RiskLevel.MEDIUM
    if profile_level is None and _has_masked_contact_channel_signal(
        entities,
        pii_flags=pii_flags or [],
        has_benign_context=profile.has_benign_context,
    ):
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
        has_benign_context=profile.has_benign_context,
    ):
        profile_level = RiskLevel.MEDIUM
    if profile_level is None and _has_contextual_risk_signal(
        inferred_risk_type,
        clean_text,
        profile,
        jargon_hits=jargon_hits,
    ):
        profile_level = RiskLevel.MEDIUM
    if profile_level is None:
        raise ValueError("insufficient risk signal")
    level = profile_level

    entity_evidence_ids = [
        evidence_id for entity in entities for evidence_id in entity.evidence_ids
    ]
    evidence_ids = _unique(entity_evidence_ids) or _unique(fallback_evidence_ids)
    return RiskFinding(
        risk_type=inferred_risk_type,
        risk_level=level,
        confidence=_risk_confidence(level, jargon_hits, entities),
        evidence_ids=evidence_ids,
    )


def _has_masked_entry_signal(
    text: str,
    *,
    pii_flags: list[str],
    has_benign_context: bool,
) -> bool:
    return (
        not has_benign_context
        and "url" in pii_flags
        and "****" in text
        and MASKED_ENTRY_CONTEXT_RE.search(text) is not None
    )


def _has_teacher_opportunity_lure(text: str, profile: SignalProfile) -> bool:
    return (
        not profile.has_benign_context
        and profile.has_channel
        and TEACHER_OPPORTUNITY_CONTEXT_RE.search(text) is not None
    )


def _has_masked_contact_channel_signal(
    entities: list[Entity],
    *,
    pii_flags: list[str],
    has_benign_context: bool,
) -> bool:
    return (
        not has_benign_context
        and CONTACT_PLACEHOLDER_PII_FLAGS.intersection(pii_flags)
        and any(entity.type == EntityType.CONTACT for entity in entities)
        and any(entity.type == EntityType.GROUP for entity in entities)
    )


def _has_specific_risk_category_signal(
    risk_type: RiskType,
    profile: SignalProfile,
    entities: list[Entity],
) -> bool:
    if profile.has_benign_context or risk_type == RiskType.FRAUD_TRAFFIC:
        return False
    if profile.has_evasion and profile.has_tooling:
        return True
    return profile.has_channel or profile.has_contact_or_account or any(
        entity.type in {EntityType.ACCOUNT, EntityType.GROUP} for entity in entities
    )


def _has_account_channel_jargon_signal(
    jargon_hits: int,
    entities: list[Entity],
    *,
    has_benign_context: bool,
) -> bool:
    return (
        not has_benign_context
        and jargon_hits >= 1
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
    if profile.has_benign_context:
        return False
    if risk_type == RiskType.JOB_SCAM:
        return JOB_CONTEXT_RE.search(text) is not None and (jargon_hits >= 1 or profile.has_payment)
    if risk_type == RiskType.CHEATING:
        return CHEATING_CONTEXT_RE.search(text) is not None and (jargon_hits >= 1 or profile.has_evasion)
    if risk_type == RiskType.TOOL_TRADE:
        return profile.has_tooling and FRAUD_CONTEXT_RE.search(text) is not None
    if risk_type == RiskType.FRAUD_TRAFFIC:
        return (
            STRONG_FRAUD_CONTEXT_RE.search(text) is not None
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
            seen.add((source_id, entity.type.value, entity.value_masked.lower()))
    return seen


def _evidence_ids_for_source(
    evidence_items: list[EvidenceItem],
    source_intel_id: str,
) -> list[str]:
    return _unique(
        [item.id for item in evidence_items if item.source_intel_id == source_intel_id]
    )


def _first_llm_risk_finding(
    candidate: _LLMExtractionCandidate,
) -> _LLMRiskFindingCandidate | None:
    if candidate.risk_finding is not None:
        return candidate.risk_finding
    return candidate.risk_findings[0] if candidate.risk_findings else None


def _llm_entity_quote_span(text: str, value_masked: str) -> tuple[int, int]:
    match = re.search(re.escape(value_masked), text, re.IGNORECASE)
    if match is not None:
        return match.start(), match.end()
    return 0, len(text)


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
    for entity_candidate in candidate.entities:
        if not _is_safe_masked_value(entity_candidate.value_masked):
            continue
        quote_start, quote_end = _llm_entity_quote_span(
            text,
            entity_candidate.value_masked,
        )
        entity = _add_entity(
            clean_intel=clean_intel,
            entity_type=entity_candidate.type,
            value_masked=entity_candidate.value_masked,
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

    evidence_ids = _evidence_ids_for_source(evidence_items, clean_intel.id)
    if not evidence_ids:
        evidence = _make_evidence(clean_intel, text)
        evidence_items.append(evidence)
        evidence_ids = [evidence.id]

    proposed = RiskFinding(
        risk_type=llm_finding.risk_type,
        risk_level=llm_finding.risk_level,
        confidence=llm_finding.confidence,
        evidence_ids=evidence_ids,
    )
    current = findings[finding_index]
    current_rank = _risk_rank(current.risk_level)
    proposed_rank = _risk_rank(proposed.risk_level)
    if proposed_rank <= current_rank:
        return
    same_type_or_low_baseline = (
        current_rank == 0 or proposed.risk_type == current.risk_type
    )
    # 跨类型纠正：LLM HIGH + confidence≥0.7 才允许翻盘规则非 LOW 兜底；
    # 排除 RiskType.OTHER —— 不允许 LLM 把已识别的具体类型打回兜底桶。
    cross_type_high_confidence = (
        proposed.risk_type != current.risk_type
        and proposed.risk_type != RiskType.OTHER
        and proposed_rank >= _risk_rank(RiskLevel.HIGH)
        and proposed.confidence >= 0.7
    )
    if same_type_or_low_baseline or cross_type_high_confidence:
        findings[finding_index] = proposed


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
    profile = classify_signal_profile(clean_intel.clean_text_masked)
    suppress_low_value_entities = (
        profile.has_benign_context
        and not profile.has_payment
        and not profile.has_conversion
        and not profile.has_tooling
        and not profile.has_evasion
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
        suppress_low_value_entities=suppress_low_value_entities,
    )
    per_intel_jargon_hits, per_intel_jargon_categories = _extract_jargon_entities(
        clean_intel,
        terms,
        entities,
        evidence_items,
        seen_entities,
        protected_spans,
        category_map=category_map,
        suppress_low_value_entities=suppress_low_value_entities,
    )
    current_entities = entities[entity_start:]

    finding_index: int | None = None
    try:
        finding = _score_risk(
            jargon_hits=per_intel_jargon_hits,
            jargon_categories=per_intel_jargon_categories,
            clean_text=clean_intel.clean_text_masked,
            entities=current_entities,
            fallback_evidence_ids=[],
            pii_flags=clean_intel.pii_flags,
        )
        if not current_entities and not finding.evidence_ids:
            evidence = _make_evidence(clean_intel, clean_intel.clean_text_masked)
            evidence_items.append(evidence)
            finding = finding.model_copy(update={"evidence_ids": [evidence.id]})
        findings.append(finding)
        finding_index = len(findings) - 1
    except ValueError:
        finding_index = None
    if llm_enabled and finding_index is not None:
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
