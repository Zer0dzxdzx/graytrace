"""把 Tesseract 的逐词结果（TSV）变成一条条打好码的消息。

浏览器先从截图里找出气泡，一条消息一页，打成多页图上传；同一条消息放两种字号，
前一半页是小字号，后一半页是大字号。Tesseract 再用两种版面模式各认一遍，
于是每条消息有四种读法。这里做三件事：

1. 挑最完整可信的一种，别的读法多半不同意的地方标成「可能认错」，并给出另一种读法。
2. 打码。号码常被认成两截，或者 0 认成 O，所以比粘贴文字时更严：宁可多遮。
   同一个号给同一个代号，见 pseudonym.py；认错一位的号只是多一个代号。
3. 记下被遮的字在图上哪里，浏览器照着把原图涂黑。
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field, replace
from difflib import SequenceMatcher
from itertools import groupby
from typing import Literal

from backend.core import safety
from backend.core.ocr_masking import LOOKALIKE, PHONE_RE, SPACE_GAP, has_space, hide_sensitive
from backend.core.ocr_pages import Page, Word
from backend.core.pseudonym import gap_after, whole_secret

# 把握低于这个数就标出来。自制考题上，错字的把握大多不到 60，认对的大多在 85 以上
DOUBT_CONFIDENCE = 65.0
BARE_PREFIX_RE = re.compile(r"(?<![A-Za-z])(?:wx|vx|qq|tg)$", re.IGNORECASE)
PartKind = Literal["text", "doubt", "masked"]


@dataclass(frozen=True)
class OcrTextPart:
    kind: PartKind
    text: str
    # 另一种字号认出来的样子，界面上点一下就能换
    other: str | None = None


@dataclass(frozen=True)
class OcrBox:
    """图上的一块，坐标按第几页的小图算。"""

    page: int
    x: int
    y: int
    width: int
    height: int


@dataclass(frozen=True)
class OcrMessage:
    index: int
    text: str
    parts: list[OcrTextPart]
    # 被遮的字在哪里，浏览器照着涂黑
    hide: list[OcrBox]
    # 认出来的每一行在哪里。浏览器拿它和笔画对，有字的地方没认出来就提醒
    read: list[OcrBox]


@dataclass
class _Char:
    text: str
    word: Word | None
    at: int = 0
    hidden: bool = False
    doubt: bool = False
    other: str | None = None
    against: int = 0
    secret: str = ""  # 被遮时，它属于哪个号
    whole: str = ""  # 代号按它算。只遮住了半截号时是空的，不给代号


def _characters(page: Page) -> list[_Char]:
    """拼成给人看的文字。中文折行直接接上；一行还没写满就换行，说明是人自己换的，换行留着。"""
    chars: list[_Char] = []
    previous: Word | None = None
    right = max((line[-1].right for line in page.lines), default=0)
    for line in page.lines:
        for number, word in enumerate(line):
            if previous is not None:
                hidden = len(previous.text) - 1 in previous.hidden and 0 in word.hidden
                if number == 0:
                    wrapped = right - previous.right < 2.2 * previous.height
                    both_ascii = previous.text[-1].isascii() and word.text[0].isascii()
                    gap = ("" if hidden or not both_ascii else " ") if wrapped else "\n"
                else:
                    gap = " " if has_space(previous, word, SPACE_GAP) else ""
                chars += [_Char(char, None, hidden=hidden and gap != "\n") for char in gap]
            for at, char in enumerate(word.text):
                doubt = word.confidence < DOUBT_CONFIDENCE
                chars.append(_Char(char, word, at, hidden=at in word.hidden, doubt=doubt))
            previous = word
    return chars


_SAME = str.maketrans({",": "，", "?": "？", ":": "：", "!": "！", "(": "（", ")": "）", ";": "；"})


def _visible(chars: list[_Char]) -> str:
    return "".join(char.text for char in chars)


def _cross_check(chosen: list[_Char], other: list[_Char]) -> None:
    """记下哪些字对不上；别的读法认为是号码的，这一种也遮。空格和半角全角不算不同。"""
    left = [char for char in chosen if char.word is not None]
    right = [char for char in other if char.word is not None]
    matcher = SequenceMatcher(
        None, _visible(left).translate(_SAME), _visible(right).translate(_SAME), autojunk=False
    )
    for tag, a0, a1, b0, b1 in matcher.get_opcodes():
        if tag == "equal":
            for a, b in zip(left[a0:a1], right[b0:b1]):
                a.hidden = a.hidden or b.hidden
            continue
        if tag == "insert":
            # 这一种少认了几个字：记在后面那个字上，后面没有了就记在前面那个
            if a0 < len(left) and b1 < len(right):
                a1, b1 = a0 + 1, b1 + 1
            else:
                a0, b0 = a0 - 1, b0 - 1
        if any(char.hidden for char in right[b0:b1]):
            for char in left[a0:a1]:
                char.hidden = True
            continue
        reading = _visible(right[b0:b1])
        if safety.contains_unmasked_sensitive_value(reading):
            reading = None
        for char in left[a0:a1]:
            char.against += 1
            # 先来的读法更可信，别的读法不再覆盖它
            char.other = reading if char.other is None else char.other


def _fix_question_marks(chars: list[_Char]) -> None:
    """Tesseract 常把「？」认成「”」。前面没有「“」的「”」说不通，改成「？」并标出来。"""
    if any(char.text == "“" for char in chars):
        return
    for before, char in zip([None, *chars], chars):
        if char.text == "”" and not char.hidden:
            repeated = before is not None and before.text in "？?"
            char.text = "" if repeated else "？"
            char.doubt = char.doubt or not repeated


def _evidence(page: Page) -> float:
    """哪种读法更可信：把握高的字越多越好。只看平均把握的话，漏掉半句的反而占便宜。"""
    return sum(
        (word.confidence - 60) * len(word.text) for line in page.lines for word in line
    )


@dataclass
class _Group:
    """属于同一个号的字，以及它们在全部文字里从哪里到哪里。"""

    start: int
    end: int = 0
    chars: list[_Char] = field(default_factory=list)


def _find_secrets(messages: list[list[_Char]]) -> None:
    """算出每个被遮的字属于哪个号。号码断在两行、两条消息里时，两截都记整个号码。"""
    text = "\n".join(map(_visible, messages))
    groups: list[_Group] = []
    previous: _Char | None = None
    end = 0
    for chars in messages:
        broken = True  # 和前一个字之间隔着换行，或者是另一条消息了
        for char in chars:
            start, end = end, end + len(char.text)
            if char.word is None:
                broken = broken or char.text == "\n"
                continue
            if char.hidden:
                follows = previous is not None and previous.hidden
                if not follows or _starts_new_number(
                    char.word, previous.word, groups[-1].chars, broken
                ):
                    groups.append(_Group(start))
                groups[-1].chars.append(char)
                groups[-1].end = end
            previous, broken = char, False
        end += 1
    for group in groups:
        shown = _visible(group.chars)
        digits = shown.translate(LOOKALIKE)
        misread = digits.isdigit() and sum(char.isdigit() for char in shown) >= 4
        secret = digits if misread else shown
        before, after = text[max(0, group.start - 12) : group.start], text[group.end : group.end + 12]
        for char in group.chars:
            char.secret, char.whole = secret, whole_secret(before, secret, after)


def _starts_new_number(word: Word, before: Word, group: list[_Char], broken: bool) -> bool:
    if word is before:
        return False
    if _is_phone(_visible(group)):
        return True  # 前面已经是一个完整的手机号
    return not word.continues and (broken or _is_phone(word.text))


def _is_phone(text: str) -> bool:
    return PHONE_RE.fullmatch(re.sub(r"[+\s-]", "", text).translate(LOOKALIKE)) is not None


def _parts(chars: list[_Char], code_of: safety.CodeOf | None) -> list[OcrTextPart]:
    parts: list[OcrTextPart] = []
    code = ""  # 前一段如果是遮住的号，它的代号

    def add(kind: PartKind, text: str, other: str | None = None) -> None:
        nonlocal code
        if gap := gap_after(code, text):
            parts.append(OcrTextPart("text", gap))
        code = ""
        last = parts[-1] if parts else None
        if last is not None and last.kind == kind and last.other == other:
            parts[-1] = OcrTextPart(kind, last.text + text, other)
        else:
            parts.append(OcrTextPart(kind, text, other))

    def add_masked(secrets: list[tuple[str, str]]) -> None:
        nonlocal code
        # 认字时常把 wx_ 的下划线丢掉，补回来，和粘贴的文字写法一致
        if parts and BARE_PREFIX_RE.search(parts[-1].text):
            parts[-1] = replace(parts[-1], text=parts[-1].text + "_")
        for number, (_, whole) in enumerate(secrets):
            if number:
                add("text", " ")
            code = code_of(whole) if code_of is not None and whole else ""
            parts.append(OcrTextPart("masked", safety.MASK + code))

    def is_masked(at: int) -> bool:
        between = chars[at].text == " " and 0 < at < len(chars) - 1
        return chars[at].hidden or (between and chars[at - 1].hidden and chars[at + 1].hidden)

    for masked, group in groupby(range(len(chars)), key=is_masked):
        run = [chars[at] for at in group]
        if masked:
            secrets = groupby((char.secret, char.whole) for char in run if char.word is not None)
            add_masked([secret for secret, _ in secrets])
            continue
        for char in run:
            doubt = char.doubt and char.word is not None
            add("doubt" if doubt else "text", char.text, char.other if doubt else None)
    return parts


def _hide_boxes(pages: list[Page]) -> list[OcrBox]:
    """一个词只要有一个字被遮，就把整个词盖住。

    识别框偶尔会漏掉号码头尾的一位，所以左右一直盖到邻字边上，最多再宽一个字高。
    位置不准的那种，邻字的框也靠不住，直接宽出一个半字高：多盖一个字，也不露号码。
    """
    boxes: list[OcrBox] = []
    for page in pages:
        for line in page.lines:
            for at, word in enumerate(line):
                if not word.hidden:
                    continue
                margin = round(word.height * (0.35 if page.rough else 0.15))
                reach = round(word.height * (1.5 if page.rough else 1))
                left = word.left - reach
                right = word.right + reach
                if at > 0 and not page.rough:
                    left = min(max(left, line[at - 1].right), word.left - margin)
                if at + 1 < len(line) and not page.rough:
                    right = max(min(right, line[at + 1].left), word.right + margin)
                left = max(0, left)
                top = max(0, word.top - margin)
                bottom = word.top + word.height + margin
                boxes.append(OcrBox(page.number, left, top, right - left, bottom - top))
    return boxes


def _line_boxes(page: Page) -> list[OcrBox]:
    boxes: list[OcrBox] = []
    for line in page.lines:
        left = min(word.left for word in line)
        top = min(word.top for word in line)
        right = max(word.right for word in line)
        bottom = max(word.top + word.height for word in line)
        if page.rough:
            # 行头行尾那个字的框常常偏进来，照原样算会说它没认出来
            left, right = max(0, left - (bottom - top)), right + (bottom - top)
        boxes.append(OcrBox(page.number, left, top, right - left, bottom - top))
    return boxes


@dataclass(frozen=True)
class _ChosenPage:
    """一条消息挑中的读法，和它的全部读法。"""

    chars: list[_Char]
    best: Page
    versions: list[Page]


def _choose(versions: list[Page]) -> _ChosenPage:
    best, *others = sorted(versions, key=_evidence, reverse=True)
    chars = _characters(best)
    others = [page for page in others if page.lines]
    for page in others:
        _cross_check(chars, _characters(page))
    _fix_question_marks(chars)
    for char in chars:
        char.doubt = char.doubt or char.against * 2 > len(others)
        if char.word is not None and char.hidden:
            char.word.hidden.add(char.at)  # 从别的读法带来的遮盖也记回词上，图上才盖得住
    return _ChosenPage(chars, best, versions)


def _message(index: int, page: _ChosenPage, code_of: safety.CodeOf | None) -> OcrMessage:
    parts = _parts(page.chars, code_of)
    text = "".join(part.text for part in parts)
    hide = _hide_boxes(page.versions)
    if safety.contains_unmasked_sensitive_value(text):
        # 走到这里说明上面漏了。整条盖掉，不冒险
        parts = [OcrTextPart("masked", safety.MASK)]
        text = safety.MASK
        hide = [OcrBox(version.number, 0, 0, version.width, version.height) for version in page.versions]
    return OcrMessage(index, text, parts, hide, _line_boxes(page.best))


def build_messages(
    readings: list[list[Page]], code_of: safety.CodeOf | None = None
) -> list[OcrMessage]:
    """readings 里每一项是一种读法，都按同样的顺序一页一条消息。

    给了 code_of 就在星号后面加代号。
    """
    count = len(readings[0]) if readings else 0
    if count == 0 or any(len(pages) != count for pages in readings):
        raise ValueError("every reading must cover the same messages")
    for pages in readings:
        hide_sensitive(pages)

    chosen = [_choose([pages[index] for pages in readings]) for index in range(count)]
    _find_secrets([page.chars for page in chosen])
    return [_message(index, page, code_of) for index, page in enumerate(chosen)]
