"""把报告里的话和它引用的证据逐字对照，找出证据里没有的内容。

只查能逐字核对的四类：引号里的原话、数字、账号和链接、没有依据的时长和规模。
不含这些字样的说法（例如「属于境外团伙」）靠字符串规则判断不了，这里不报。
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from decimal import Decimal
from enum import StrEnum

from backend.core.amounts import split_price_lists
from backend.core.pseudonym import CodedText
from contracts.enums import EntityType, EvidenceType, RiskLevel, RiskType


class ClaimKind(StrEnum):
    QUOTE = "quote"
    NUMBER = "number"
    VALUE = "value"
    VAGUE = "vague"


@dataclass(frozen=True)
class UnsupportedClaim:
    kind: ClaimKind
    text: str


@dataclass(frozen=True)
class _Number:
    text: str
    start: int
    end: int
    value: Decimal
    unit: str


QUOTE_RE = re.compile(
    r"「([^「」]+)」|『([^『』]+)』|“([^“”]+)”|‘([^‘’]+)’|\"([^\"\n]+)\"|(?<![A-Za-z])'([^'\n]+)'"
)
QUOTE_EDGE = "，。、；：！？,.;:!? \t\n"
ELLIPSIS_RE = re.compile(r"…+|\.{3,}|。{3,}")

# 模型能从输入里看到这些英文枚举值，写进正文不算编造
CONTRACT_WORDS = frozenset(
    str(item) for enum in (EntityType, EvidenceType, RiskLevel, RiskType) for item in enum
)
TOKEN_RE = re.compile(r"[A-Za-z0-9_@*/](?:[A-Za-z0-9_@*./:\-]*[A-Za-z0-9_@*])?")
SCHEME_RE = re.compile(r"^(?:https?://|www\.)")
BARE_MASK_RE = re.compile(r"(?<![A-Za-z0-9_*])(?:https?://)?\*{2,}(?![A-Za-z0-9_*])")
LIST_MARK_RE = re.compile(
    r"(?:^|(?<=[\n。;；:：、\s]))[(（]?\d{1,2}(?:[)）]|[.、](?!\d))", re.MULTILINE
)
ORDINAL_RE = re.compile(r"第\s*[\d零一二两三四五六七八九十百]+")
FRACTION_RE = re.compile(r"[一二两三四五六七八九十]+分之[一二两三四五六七八九十]+")
# 「每周三次」「一周三单」说的是次数，不是星期三
WEEKDAY_RE = re.compile(
    r"(?<![\d一二两三四五六七八九十])(?:周|星期|礼拜)"
    r"(?P<days>[一二三四五六日天]+)(?![一二三四五六日天次个单条场回节名位])"
)

CN_DIGITS = {char: index for index, char in enumerate("零一二三四五六七八九")} | {"〇": 0, "两": 2}
CN_SCALES = {"十": 10, "百": 100, "千": 1000, "万": 10_000, "亿": 100_000_000, "w": 10_000, "k": 1000}
# 同一单位的不同写法归到一处，金额和人数、秒和小时这类不同单位不能互相印证
UNIT_RES: tuple[tuple[str, str], ...] = (
    ("元", r"元|块钱?|人民币|rmb"),
    ("角", r"毛|角(?![色度落])"),
    ("美元", r"美元|美金|usd(?!t)"),
    ("usdt", r"usdt|u(?![a-z])"),
    ("%", r"%|个?百分点|个点"),
    ("成", r"成(?![员为功立本交果熟])"),
    ("折", r"折"),
    ("月", r"个?月"),
    ("年", r"年"),
    ("日", r"日|天|号(?!码)"),
    ("周", r"周|个?星期"),
    ("小时", r"个?小时|h(?![a-z])"),
    ("分钟", r"分钟"),
    ("秒", r"秒|s(?![a-z])"),
    ("人", r"[个名位]?(?:[受被]害[人者]?|人|用户|网民|投资者|会员|客户|成员|粉丝)|名|位"),
    ("个", r"个"),
    ("单", r"单"),
    ("条", r"条"),
    ("次", r"次"),
    ("笔", r"笔"),
    ("家", r"家"),
    # 「500 起」「300 起投」是最低多少，后面跟着案件、事故才是数量
    ("起", r"起(?=[^\s，。；、]{0,6}(?:案|事故|事件|诈骗|纠纷|投诉|举报))"),
    ("张", r"张"),
    ("台", r"台"),
    ("套", r"套"),
    ("件", r"件"),
    ("份", r"份"),
    ("倍", r"倍"),
    ("地", r"地|省|市"),
)
UNIT_RE = "|".join(f"(?P<u{index}>{pattern})" for index, (_, pattern) in enumerate(UNIT_RES))
# 换成同一个单位再比：两周和 14 天、5 毛和 0.5 元、两成和 20% 是一回事
BASE_UNITS: dict[str, tuple[str, Decimal]] = {
    "角": ("元", Decimal("0.1")),
    "成": ("%", Decimal(10)),
    "分钟": ("秒", Decimal(60)),
    "小时": ("秒", Decimal(3600)),
    "日": ("秒", Decimal(86_400)),
    "周": ("秒", Decimal(604_800)),
    "年": ("月", Decimal(12)),
}
# 「个」可以顶替别的量词，但顶替不了钱和比例
NOT_COUNTED = {"元", "角", "美元", "usdt", "%", "成"}
# 「两千一单」是一单两千，这个「一」不算进前面的数里
PER_ONE = r"一(?=\s*[个单套天次张台份件条位人月年晚把号周小])"
CN_NUMBER = (
    r"(?:[零〇一二三四五六七八九]{4}(?=\s*年)"
    rf"|(?:[零〇二两三四五六七八九十百千万亿]|(?<![二两三四五六七八九百千万亿])一|(?<=[百千万亿])(?!{PER_ONE})一)+"
    r"(?:点[零〇一二三四五六七八九]+)?)"
)
HALF = r"(?<![上下前后大小个天年月时])半(?=个?(?:小时|月)|天|日|年)"
# 「1w2」「2k5」是 12000 和 2500，不是账号
SHORT_NUMBER_RE = re.compile(r"\d+(?:\.\d+)?[wk][1-9]?")
NUMBER_RE = re.compile(
    r"(?P<over>(?<![通经不])[过破](?=[百千万亿](?!分)))?(?P<sign>[¥$]\s*)?(?P<percent>百分之\s*)?"
    rf"(?P<number>\d{{1,3}}(?:,\d{{3}})+(?:\.\d+)?|\d+(?:\.\d+)?|{HALF}|{CN_NUMBER})"
    r"\s*(?P<scale>[十百千万亿]+|[wk](?![a-z]))?"
    rf"\s*[多余来]?\s*(?:{UNIT_RE})?",
    re.IGNORECASE,
)
# 编号后面带着单位的是另一个数：「见证据 1、500 元押金」
REF_NUMBER = rf"\d{{1,3}}(?![\d.]|\s*(?:[十百千万亿wk]|{'|'.join(pattern for _, pattern in UNIT_RES)}))"
EVIDENCE_REF_RE = re.compile(
    rf"(?:证据|章节|ev[_-]?)\s*\d+(?:\s*[、\-~至和]\s*{REF_NUMBER})*", re.IGNORECASE
)
# 「两个特征」「3类话术」是报告自己的归纳，不是证据里的数
OWN_GROUPING_RE = re.compile(
    r"\s*(?:[类种项步]|方面|特征|环节|阶段|步骤|维度|要素|信号|原因|因素|层面|关键)"
)
VAGUE_AMOUNT_RE = re.compile(
    r"(?:[数几](?P<several>[十百千万亿]+)"
    r"|(?<![\d零〇一二两三四五六七八九十百千万亿过破\s])[上近逾超]?(?P<about>[百千万亿]+))"
    rf"[多余来]?\s*(?:{UNIT_RE})",
    re.IGNORECASE,
)
VAGUE_UNITS = {"元", "美元", "人", "个", "条", "笔", "次", "单"}
VAGUE_RE = re.compile(
    r"[多数常]年|数月|长达|长期以来|长期(?:从事|运营|经营|作案|活动|存在)"
    r"|(?:大量|众多|大批|多名|数名|不少)(?:人|用户|网民|群众|投资者|学生|老人)?(?:受害|被害|受骗|被骗|上当)"
    r"|(?:受害|被害|受骗)(?:人|者)(?:众多|较多)"
)
# 提示词里给模型的是英文类型名，所以也认「1 个 account」
COUNT_NOUN_RES: tuple[tuple[str, str], ...] = (
    ("entity", r"实体"),
    ("account", r"(?:微信|备用|客服|社交)?(?:账号|账户|联系方式|号)|account|contact"),
    ("group", r"群|group"),
    ("link", r"链接|网址|域名|入口|link"),
    ("amount", r"金额|amount"),
    ("tool", r"工具|tool"),
    ("slang", r"黑话|话术|术语|暗语|说法|slang"),
    ("finding", r"(?:高|中|低)(?:危|风险)|风险|结论"),
    ("source", r"材料|情报|信息|消息|来源|内容|线索"),
    ("evidence", r"证据"),
)


def _compact(text: str) -> str:
    """只抹平空白和全角半角，其余原样保留。"""
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text))


def _plain(text: str) -> str:
    # 全角逗号是断句，先换掉，免得「5，300 人」被读成千分位
    return unicodedata.normalize("NFKC", text.replace("，", "、")).casefold()


def _blank(pattern: re.Pattern[str], text: str) -> str:
    return pattern.sub(lambda match: " " * len(match.group(0)), text)


def _unit(match: re.Match[str]) -> str:
    return next((UNIT_RES[index][0] for index in range(len(UNIT_RES)) if match[f"u{index}"]), "")


def _cn_value(text: str) -> Decimal:
    if text == "半":
        return Decimal("0.5")
    whole, _, fraction = text.partition("点")
    if len(whole) > 2 and all(char in CN_DIGITS for char in whole):
        # 「二〇二五」是逐位念的
        return Decimal("".join(str(CN_DIGITS[char]) for char in whole))
    total = section = digit = 0
    last_scale = 1
    for char in whole:
        if char in CN_DIGITS:
            digit = CN_DIGITS[char]
            if not digit:
                last_scale = 1
            continue
        scale = CN_SCALES[char]
        if scale >= 10_000:
            total = (total + section + digit or 1) * scale
            section = 0
        else:
            section += (digit or 1) * scale
        digit = 0
        last_scale = scale
    if last_scale > 10 and not fraction:
        # 「三千二」省掉了「百」；「三千零二」才是 3002
        digit *= last_scale // 10
    value = str(total + section + digit)
    return Decimal(f"{value}.{''.join(str(CN_DIGITS[c]) for c in fraction)}" if fraction else value)


def _numbers(text: str, *, is_source: bool = False) -> list[_Number]:
    numbers: list[_Number] = []
    text = split_price_lists(text)
    for match in NUMBER_RE.finditer(text):
        number, scales, unit = match["number"], match["scale"] or "", _unit(match)
        rest = text[match.end() :]
        if match["percent"]:
            unit = "%"
        elif match["sign"]:
            unit = "元" if match["sign"].strip() == "¥" else "美元"
        if number[0].isdigit():
            value = Decimal(number.replace(",", ""))
        elif _is_cn_quantity(match, unit, rest, is_source=is_source):
            value = _cn_value(number)
        else:
            continue
        for char in scales:
            value *= CN_SCALES[char]
        item = _Number(
            match.group(0).strip(), match.start(), match.start() + len(match.group(0).rstrip()), value, unit
        )
        last = numbers[-1] if numbers else None
        if last and last.end == item.start and not last.unit and last.text[-1] in "亿万千百wk":
            # 「1万5千元」「1万5」是一个数，后一种省掉了「千」
            if re.fullmatch(r"[1-9]", number) and not scales:
                value *= CN_SCALES[last.text[-1]] // 10
            numbers[-1] = _Number(
                last.text + item.text, last.start, item.end, last.value + value, unit
            )
        else:
            numbers.append(item)
    return numbers


def _is_cn_quantity(match: re.Match[str], unit: str, rest: str, *, is_source: bool) -> bool:
    """汉字写的是不是一个数量。「一条」「十分」「万一」不是，「三千二」「月入过万」是。

    证据这边放宽，「今晚八点」可以印证「晚上8点」。
    """
    number = match["number"]
    if match.string[max(0, match.start() - 1) : match.start()] in {"数", "几"}:
        return False  # 「数十名」不是十名，交给 VAGUE_AMOUNT_RE
    if number == "一":
        # 「一天内到账」说的是期限；「一天」「一个」多半只是泛指
        return bool(unit) and (is_source or unit in BASE_UNITS and bool(re.match(r"[之以]?内", rest)))
    if number[0] in "百千万亿":
        return bool(match["over"]) and (is_source or bool(unit) or not re.match(r"[^\W\d_]", rest))
    return bool(
        unit or is_source or re.search(r".[百千万亿]", number) or re.match(PER_ONE, rest)
    )


def _in_base_unit(number: _Number) -> tuple[Decimal, str]:
    unit, factor = BASE_UNITS.get(number.unit, (number.unit, Decimal(1)))
    return number.value * factor, unit


def _same_number(claim: _Number, source: _Number) -> bool:
    if _in_base_unit(claim) == _in_base_unit(source):
        return True
    units = {claim.unit, source.unit}
    return claim.value == source.value and (
        "" in units or ("个" in units and not units & NOT_COUNTED)
    )


def _vague_amounts(text: str) -> list[tuple[str, tuple[str, str, bool]]]:
    """「数十名」「上千万元」这类约数，连同用来比对的 (量级, 单位, 是不是「数」)。"""
    return [
        (match.group(0).strip(), (match["several"] or match["about"], _unit(match), bool(match["several"])))
        for match in VAGUE_AMOUNT_RE.finditer(text)
        if _unit(match) in VAGUE_UNITS
    ]


def _weekdays(text: str) -> list[tuple[str, set[str]]]:
    return [
        (match.group(0), set(match["days"].replace("天", "日")))
        for match in WEEKDAY_RE.finditer(text)
    ]


def _quote_found(quote: str, sources: Sequence[str]) -> bool:
    parts = [
        part
        for raw in ELLIPSIS_RE.split(quote)
        if (part := _compact(raw.strip(QUOTE_EDGE)))
    ]
    if not parts:
        return True
    for source in sources:
        end = 0
        for part in parts:
            start = source.find(part, end)
            if start < 0:
                break
            end = start + len(part)
        else:
            return True
    return False


def _is_value_token(token: str) -> bool:
    if "**" in token:
        return True
    return bool(
        re.search(r"[a-z]", token)
        and re.search(r"[0-9_@]", token)
        and token not in CONTRACT_WORDS
        and not NUMBER_RE.fullmatch(token)
        and not SHORT_NUMBER_RE.fullmatch(token)
    )


def _split_tokens(text: str) -> tuple[str, list[str]]:
    """取出账号和链接，原位置留空，免得 wx_****k27 里的 27 被当成数字。"""
    tokens: list[str] = []

    def take(match: re.Match[str]) -> str:
        if not _is_value_token(match.group(0)):
            return match.group(0)
        tokens.append(match.group(0))
        return " " * len(match.group(0))

    return TOKEN_RE.sub(take, text), tokens


def _value_found(token: str, source: str) -> bool:
    if BARE_MASK_RE.fullmatch(token):
        return BARE_MASK_RE.search(CodedText(source).plain) is not None
    # 脱敏段有长有短，星号多少都算同一段；以星号开头或结尾的写法本来就不完整，那一侧不比
    token = SCHEME_RE.sub("", token)
    start = "" if token.startswith("*") else r"(?<![a-z0-9])"
    end = "" if token.endswith("*") else r"(?![a-z0-9])"
    body = r"\*{2,}".join(re.escape(part) for part in re.split(r"\*{2,}", token))
    return re.search(rf"{start}{body}{end}", source) is not None


def _is_own_count(number: _Number, rest: str, counts: Mapping[str, set[int]]) -> bool:
    """报告数自己列出的实体、结论、材料，数目对得上就不算编造。"""
    if number.unit not in {"个", "条", "份", "次", ""}:
        return False
    # 量词和名词之间可以隔一个短修饰语，例如「两个高可信度账户」
    keys = [
        key
        for key, pattern in COUNT_NOUN_RES
        if re.match(rf"\s*[\u4e00-\u9fff]{{0,6}}?(?:{pattern})", rest)
    ]
    if not keys and number.unit == "条":
        keys = ["finding", "source"]
    return any(number.value in counts.get(key, ()) for key in keys)


def find_unsupported(
    text: str,
    evidence_quotes: Sequence[str],
    *,
    counts: Mapping[str, set[int]] | None = None,
    ignore_bare_masks: bool = False,
) -> list[UnsupportedClaim]:
    """返回 text 里在 evidence_quotes 中找不到依据的片段，按出现顺序去重。"""
    claims: list[UnsupportedClaim] = []
    compact_sources = [_compact(quote) for quote in evidence_quotes]
    source = "\n".join(_plain(quote) for quote in evidence_quotes)

    for match in QUOTE_RE.finditer(text):
        quote = next(group for group in match.groups() if group is not None)
        if quote not in CONTRACT_WORDS and not _quote_found(quote, compact_sources):
            claims.append(UnsupportedClaim(ClaimKind.QUOTE, quote))

    # 引号里的内容整句核对过了，后面不再拆开查
    plain, tokens = _split_tokens(_blank(EVIDENCE_REF_RE, _plain(_blank(QUOTE_RE, text))))
    for token in tokens:
        if ignore_bare_masks and BARE_MASK_RE.fullmatch(token):
            continue
        if not _value_found(token, source):
            claims.append(UnsupportedClaim(ClaimKind.VALUE, token))

    compact_source = "\n".join(compact_sources)
    for match in FRACTION_RE.finditer(plain):
        if match.group(0) not in compact_source:
            claims.append(UnsupportedClaim(ClaimKind.NUMBER, match.group(0)))
    source_days = set().union(*(days for _, days in _weekdays(source)))
    for day, days in _weekdays(plain):
        if not days <= source_days:
            claims.append(UnsupportedClaim(ClaimKind.NUMBER, day))

    plain = _blank(FRACTION_RE, _blank(ORDINAL_RE, _blank(LIST_MARK_RE, plain)))
    source_numbers = _numbers(_split_tokens(source)[0], is_source=True)
    # 大多数数字原样就在证据里，先查表，几百个金额也不用两两去比
    known_numbers = {_in_base_unit(item) for item in source_numbers}
    previous_end = -1
    for number in _numbers(plain):
        rest = plain[number.end :]
        if _in_base_unit(number) in known_numbers or any(
            _same_number(number, item) for item in source_numbers
        ):
            continue
        if OWN_GROUPING_RE.match(rest) or _is_own_count(number, rest, counts or {}):
            continue
        gap = plain[previous_end : number.start]
        if previous_end >= 0 and not gap.strip():
            # 「3月15日」合成一处
            claims[-1] = UnsupportedClaim(ClaimKind.NUMBER, claims[-1].text + gap + number.text)
        else:
            claims.append(UnsupportedClaim(ClaimKind.NUMBER, number.text))
        previous_end = number.end

    source_amounts = {key for _, key in _vague_amounts(source)}
    for fragment, key in _vague_amounts(plain):
        if key not in source_amounts:
            claims.append(UnsupportedClaim(ClaimKind.NUMBER, fragment))
    for match in VAGUE_RE.finditer(plain):
        if _compact(match.group(0)) not in compact_source:
            claims.append(UnsupportedClaim(ClaimKind.VAGUE, match.group(0).strip()))
    return list(dict.fromkeys(claims))
