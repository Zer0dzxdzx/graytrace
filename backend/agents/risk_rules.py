"""把一条消息里的意思成分加起来，判它有没有风险、是哪类、几级，并指出是哪几个字。

每个成分有多少分写在 meaning_parts，抽实体时认出来的黑话、账号、链接按 KNOWN_PARTS 算。
够 5 分才判，所以多数成分要几个凑在一起。5 分的单独就够；3 分以上的换着词又说一遍多算 1 分，4 分的说两遍也够，5 分的说两遍就到中危。
喊人、要钱、说一件事这三组平常人也常说，同一组里最多算 4 分，单凭一组不判。
转述、提醒、打听别人骗局的那几段不算，见 hearsay。
"""

from __future__ import annotations

import re
from bisect import bisect_left
from collections import Counter
from collections.abc import Iterable, Mapping
from dataclasses import dataclass

from backend.agents.hearsay import hearsay_spans
from backend.agents.meaning_parts import EVERYDAY_RE, OWN_PEOPLE_RE, PARTS, Group, find_parts
from backend.core.spelling import PlainText, Span
from contracts.enums import RiskLevel, RiskType

# 加起来到多少分算几级
_LEVELS = ((10, RiskLevel.HIGH), (6, RiskLevel.MEDIUM), (5, RiskLevel.LOW))
# 长消息一段一段看：隔得太远的成分多半各说各的
_STRETCH = 200
_STEP = 100
# 同一成分在一段里最多看几处，免得灌几千个同样的词来拖慢
_MAX_HITS = 5
_CLAUSE_END_RE = re.compile(r"[，。！？；,!?;\n]")
_MAX_GROUP_POINTS = 4
# 到这个分就算像样的成分
_TELLING = 3
# 打平时排在后面的类型，数越大越靠后
_VAGUE_TYPES = {RiskType.FRAUD_TRAFFIC: 1, RiskType.OTHER: 2}

# 引给人看的话两头不该有的字，和成分常只认到前一半的词
_STRAY_TAILS = " \t\n，。！？、；：,.!?;:~】)）"
_STRAY_HEADS = _STRAY_TAILS + "的得了"
_CUT_WORDS = frozenset(
    "领取 办理 模特 缴费 缴纳 交友 讲座 讲课 挖出 提取 提现 返还 退还 退回 处理 可以 可做 进群 打款".split()
)
# 「千分之」后面的「五」，「返 2」后面的「60 元」
_CUT_NUMBER_RE = re.compile(r"[之赔送返给\d.一二两三四五六七八九十百千万]\s?[\d.一二两三四五六七八九十百千万]+(?:\s?[元块])?")

# 有这几样，就是说话的人在冲着对方开口，不是在转述别人
_CALLING = ("私下联系", "招呼陌生人", "要转账", "要验证码密码", "说你涉案")

# 开口就要验证码、密码，单凭这一样就判。对家里人、同事说的分数降下来，凑上换号、要钱这些才判
_ASKS_CODE = "要验证码密码"
_ASKS_OWN_PEOPLE = "跟自己人要密码"

# 不在 PARTS 里的成分：(几分, 哪类, 哪一组)。前几样是抽实体时认出来的
KNOWN_PARTS: dict[str, tuple[int, RiskType | None, Group | None]] = {
    "黑话": (1, None, None),
    "刷量黑话": (3, RiskType.CHEATING, None),
    "兼职黑话": (2, RiskType.JOB_SCAM, None),
    "荐股黑话": (3, RiskType.FRAUD_TRAFFIC, None),
    "账号": (1, None, Group.CALL),
    "链接": (1, None, None),
    _ASKS_OWN_PEOPLE: (3, None, None),
}


@dataclass(frozen=True)
class Verdict:
    risk_type: RiskType
    level: RiskLevel
    # 主要靠哪几个成分，和它们在原文里的位置，一一对应，分高的在前
    parts: tuple[str, ...]
    spans: tuple[Span, ...]


# 宣教类短语说的是一个主题，只管自己所在的分句
_BENIGN_TOPIC_RE = re.compile(
    r"(?:安全培训|反洗钱(?:培训|宣传)?|合规培训|反诈宣传|安全教育)(?:资料群)?|洗钱.{0,8}(?:案例|讲解)"
)
# 断句不能只认中文标点，否则【反诈宣传】、"合规培训 | " 这类写法会把后面的话一起盖住。
_CLAUSE_BREAK_RE = re.compile(
    r"\n|[^\x00-\x7f\w\s、《》“”]|"  # 中文标点、括号、表情符号
    r"(?<![!-~])[!-)+-/:-@\[-^`{-~]|[!-)+-/:-@\[-^`{-~](?![!-~])|"  # 英文标点，链接和账号内部的不算
    r"(?<![!-~\s])\s+(?![!-~\s])"  # 中文之间的空格；挨着链接、英文、数字的空格只是排版
)


def benign_clause_spans(text: str) -> list[Span]:
    """宣教类短语所在分句的位置；短语前后都是空格时只是个标签，只算它自己。"""
    breaks = [match.span() for match in _CLAUSE_BREAK_RE.finditer(text)]
    starts = [0, *(end for _, end in breaks)]
    ends = [*(start for start, _ in breaks), len(text)]
    spans: list[Span] = []
    for start, end in zip(starts, ends):
        topic = _BENIGN_TOPIC_RE.search(text, start, end)
        if topic is None:
            continue
        is_label = topic.group(0) in text[start:end].split()
        spans.append(topic.span() if is_label else (start, end))
    return spans


def without_benign_topics(text: str) -> str:
    """把宣教短语换成等长空白。只去掉短语自己，不然在骗人的话里夹一句「反诈宣传」就躲过去了。"""
    return _BENIGN_TOPIC_RE.sub(lambda match: " " * len(match.group(0)), text)


# ---------- 加分 ----------


@dataclass(frozen=True)
class _Pick:
    """一段里选中的一个成分，取它的一处当依据。"""

    name: str
    span: Span
    points: int


@dataclass(frozen=True)
class _Evidence:
    # 每个成分在原文的哪几处
    hits: dict[str, list[Span]]
    # 提到学校、单位、邻里这些事的地方
    everyday: list[Span]


def _evidence(text: str, known: Mapping[str, Iterable[Span]]) -> _Evidence:
    plain = PlainText(without_benign_topics(text))
    found = find_parts(plain.text)
    if _ASKS_CODE in found and OWN_PEOPLE_RE.search(plain.text):
        found[_ASKS_OWN_PEOPLE] = found.pop(_ASKS_CODE)
    told = hearsay_spans(plain.text, [span for name in _CALLING for span in found.get(name, [])])
    hits = {
        name: [plain.span(*span) for span in spans if not _inside(span, told)]
        for name, spans in found.items()
    }
    told_there = [plain.span(*span) for span in told]
    for name, spans in known.items():
        hits[name] = [span for span in sorted(spans) if not _inside(span, told_there)]
    everyday = [plain.span(*match.span()) for match in EVERYDAY_RE.finditer(plain.text)]
    return _Evidence({name: spans for name, spans in hits.items() if spans}, everyday)


def _inside(span: Span, spans: list[Span]) -> bool:
    return any(start <= span[0] < end for start, end in spans)


def _points(name: str) -> int:
    return PARTS[name].points if name in PARTS else KNOWN_PARTS[name][0]


def _risk_type(name: str) -> RiskType | None:
    return PARTS[name].risk_type if name in PARTS else KNOWN_PARTS[name][1]


def _group(name: str) -> Group | None:
    return PARTS[name].group if name in PARTS else KNOWN_PARTS[name][2]


def judge(text: str, known: Mapping[str, Iterable[Span]] | None = None) -> Verdict | None:
    """known 是抽实体时认出来的成分，名字见 KNOWN_PARTS，位置按原文算。"""
    evidence = _evidence(text, known or {})
    ends = [match.start() for match in _CLAUSE_END_RE.finditer(text)]
    best: list[_Pick] = []
    score = 0
    for start in range(0, max(1, len(text) - _STRETCH + _STEP), _STEP):
        chosen = _best_hits(text, evidence.hits, start, start + _STRETCH)
        total = _total(chosen)
        if total <= score or _only_one_group(chosen) or _only_everyday(chosen, evidence.everyday, ends):
            continue
        best, score = chosen, total
    level = next((level for needed, level in _LEVELS if score >= needed), None)
    if level is None:
        return None
    # 「您好」「今天」这种 1 分的，和只剩一个字的，不当依据给人看，除非全靠它们
    quoted = [(pick.name, _whole_words(text, pick.span)) for pick in best if pick.points > 1]
    shown = [(name, span) for name, span in quoted if span[1] - span[0] > 1]
    shown = shown or quoted or [(pick.name, pick.span) for pick in best]
    return Verdict(
        _leading_type(best),
        level,
        tuple(name for name, _ in shown),
        tuple(span for _, span in shown),
    )


def _whole_words(text: str, span: Span) -> Span:
    """掐掉两头的标点，只认到一半的词补齐：「千字80，」→「千字80」，「已到账未领」→「已到账未领取」。"""
    start, end = span
    while start < end and text[start] in _STRAY_HEADS:
        start += 1
    while start < end and text[end - 1] in _STRAY_TAILS:
        end -= 1
    if end < len(text) and text[end - 1 : end + 1] in _CUT_WORDS:
        end += 1
    elif number := _CUT_NUMBER_RE.match(text, end - 1):
        end = number.end()
    return start, end


def _leading_type(chosen: list[_Pick]) -> RiskType:
    """哪一类的分最多。打平时先选说得具体的，诈骗引流和其他风险最笼统，排在后面。"""
    votes: Counter[RiskType] = Counter()
    for pick in chosen:
        if (kind := _risk_type(pick.name)) is not None:
            votes[kind] += pick.points
    return max(
        votes,
        key=lambda kind: (votes[kind], -_VAGUE_TYPES.get(kind, 0)),
        default=RiskType.FRAUD_TRAFFIC,
    )


def _total(chosen: list[_Pick]) -> int:
    points: Counter[Group | None] = Counter()
    for pick in chosen:
        points[_group(pick.name)] += pick.points
    return points.pop(None, 0) + sum(min(_MAX_GROUP_POINTS, value) for value in points.values())


def _best_hits(text: str, hits: Mapping[str, list[Span]], start: int, end: int) -> list[_Pick]:
    """一段里每个成分取一处，分高的、平常人少说的先取；同样几个字只加一次分。

    像样的成分换着词又说了一遍，多算 1 分。
    """
    chosen: list[_Pick] = []
    for name in sorted(hits, key=lambda name: (-_points(name), _group(name) is not None)):
        inside = [span for span in hits[name] if start <= span[0] < end][:_MAX_HITS]
        usable = [span for span in inside if all(_apart(span, pick.span) for pick in chosen)]
        if not usable:
            continue
        points = _points(name)
        if points >= _TELLING and len({text[slice(*span)] for span in usable}) > 1:
            points += 1
        chosen.append(_Pick(name, usable[0], points))
    return chosen


def _only_one_group(chosen: list[_Pick]) -> bool:
    """只是喊人、只是聊投资，别的都是「今天」「教程」这种 1 分的词：「教程在群里，需要的扣 1」「今天股票跌了」。"""
    groups = {_group(pick.name) for pick in chosen if pick.points > 1}
    return len(groups) <= 1 and None not in groups


def _only_everyday(chosen: list[_Pick], everyday: list[Span], ends: list[int]) -> bool:
    """除了喊人、要钱、说一件事，没有别的像样的依据，说的又是班级、单位、拼车这些。

    要和依据在同一个分句里才算，不然在骗人的话后面垫一句家常就躲过去了。ends 是各分句的结尾。
    """
    if any(_group(pick.name) is None and pick.points >= _TELLING for pick in chosen):
        return False
    said = {bisect_left(ends, pick.span[0]) for pick in chosen if pick.points > 1}
    return any(bisect_left(ends, start) in said for start, _ in everyday)


def _apart(one: Span, other: Span) -> bool:
    """各有一多半是自己的字：「老师带」和「带着做首单」算两处，「返现」和「返现三百」算一处。"""
    shared = min(one[1], other[1]) - max(one[0], other[0])
    return shared * 2 < min(one[1] - one[0], other[1] - other[0])
