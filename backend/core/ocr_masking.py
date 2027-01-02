"""给认出来的词打码。号码常被认成两截，或者 0 认成 O，所以比粘贴文字时更严：宁可多遮。"""

from __future__ import annotations

import re
from typing import Literal

from backend.core import safety
from backend.core.ocr_pages import Page, Word

# 两个词隔多远（按字高算）就当中间有空格
SPACE_GAP = 0.25

CJK_RE = re.compile(r"[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]")
ASCII_TOKEN_RE = re.compile(r"[A-Za-z0-9_.\-@/:+]")
# 认字时最常弄混的几个：0 和 O、1 和 l
LOOKALIKE = str.maketrans(
    {"O": "0", "o": "0", "D": "0", "Q": "0", "l": "1", "I": "1", "|": "1", "i": "1", "!": "1",
     "Z": "2", "z": "2", "S": "5", "s": "5", "B": "8", "G": "6", "b": "6", "q": "9", "g": "9"}
)
_DIGITISH = r"[0-9OoDQlI|i!ZzSsBGbqg]"
DIGITISH_RE = re.compile(_DIGITISH)
# 连着六位以上像数字的都遮，号码常常只认出前半截。后面写着「元」「人」的是数目，不遮
LONG_DIGITS_RE = re.compile(
    rf"{_DIGITISH}(?:[.\-—_]?{_DIGITISH}){{5,}}(?!{_DIGITISH}|\s?[元块万人次条单个分%])"
)
# 字母夹数字、六位以上，一律当账号
HANDLE_RE = re.compile(
    r"(?=[A-Za-z0-9_.\-]*[0-9_])(?=[A-Za-z0-9_.\-]*[A-Za-z])[A-Za-z0-9_][A-Za-z0-9_.\-]{5,}"
)
# 网址认漏一两个字母后，原来的网址规则就对不上了；带斜杠或两个点的长串都遮
ADDRESS_RE = re.compile(
    r"(?:https?|www)[:：./\\]?[A-Za-z0-9_.\-/\\:：?=&%#~+]{4,}"
    r"|[A-Za-z0-9_\-]{2,}(?:[./][A-Za-z0-9_\-?=&%#~+]{1,}){2,}"
)
# wx_ 这样的开头留着，后面才认得出是哪种账号
HANDLE_PREFIX_RE = re.compile(
    r"(?<![A-Za-z0-9])(?:wx|vx|qq|tg|telegram)[_-]?(?=[A-Za-z0-9_])", re.IGNORECASE
)
PHONE_RE = re.compile(r"(?:86)?1[3-9]\d{9}")

Origin = list[tuple[Word, int] | None]


def _join(pages: list[Page], mode: Literal["normal", "wrap", "loose"]) -> tuple[str, Origin]:
    """拼成一段文字，并记住每个字来自哪个词的第几个字。

    normal 换行就是换行；wrap 把折行的英文数字接上；loose 连词间的小空格也不要。
    """
    text: list[str] = []
    origin: Origin = []
    previous: Word | None = None
    for page in pages:
        for line_number, line in enumerate(page.lines):
            for word_number, word in enumerate(line):
                gap = ""
                if previous is not None:
                    ends = previous.text[-1], word.text[0]
                    ascii_pair = all(map(ASCII_TOKEN_RE.match, ends))
                    if word_number == 0:
                        gap = "" if mode != "normal" and line_number > 0 and ascii_pair else "\n"
                    else:
                        loose = mode == "loose" and ascii_pair and not word.text.isdigit()
                        gap = " " if has_space(previous, word, 0.5 if loose else SPACE_GAP) else ""
                text += gap + word.text
                origin += [None] * len(gap)
                origin += [(word, at) for at in range(len(word.text))]
                previous = word
    return "".join(text), origin


def has_space(before: Word, after: Word, gap: float) -> bool:
    if CJK_RE.match(before.text[-1]) and CJK_RE.match(after.text[0]):
        return False
    return after.left - before.right > gap * max(before.height, after.height)


def _hide(origin: Origin, start: int, end: int) -> None:
    letters = [item for item in origin[start:end] if item is not None]
    # 网址常常折行；换了行的两串数字，多半是两个号
    link = any(word.text[at] in "/." for word, at in letters)
    previous: Word | None = None
    for word, at in letters:
        word.hidden.add(at)
        if previous is not None and word is not previous:
            same_line = word.top < previous.top + previous.height
            word.continues = word.continues or same_line or link
        previous = word


def _hide_split_numbers(pages: list[Page]) -> None:
    """号码被拆到几个词、几行、甚至两条消息里：挨着的几段拼起来像号码，就都遮。"""

    def digits(word: Word) -> str | None:
        core = re.sub(r"[\s.\-—_()（）+·]", "", word.text)
        return core.translate(LOOKALIKE) if core and all(map(DIGITISH_RE.match, core)) else None

    words = [word for page in pages for line in page.lines for word in line]
    at = 0
    while at < len(words):
        end = at
        while end < len(words) and digits(words[end]) is not None:
            end += 1
        run = words[at:end]
        cores = [digits(word) or "" for word in run]
        for first in range(len(run)):
            joined = ""
            for last in range(first, min(len(run), first + 19)):
                joined += cores[last]
                real = sum(char.isdigit() for word in run[first : last + 1] for char in word.text)
                # 「3200 3500 3800 4200」是四个价格，不是卡号
                prices = all(len(core) == 4 and core[-1] in "05" for core in cores[first : last + 1])
                card = 16 <= len(joined) <= 19 and last > first and not prices
                if real >= 4 and (PHONE_RE.fullmatch(joined) or card):
                    for word in run[first : last + 1]:
                        word.hidden.update(range(len(word.text)))
                    for word in run[first + 1 : last + 1]:
                        word.continues = True
        at = end + 1


def hide_sensitive(pages: list[Page]) -> None:
    for mode in ("normal", "wrap", "loose"):
        text, origin = _join(pages, mode)
        for variant in {text, text.translate(LOOKALIKE)}:
            for start, end in safety.find_sensitive_spans(variant)[0]:
                _hide(origin, start, end)
        for match in LONG_DIGITS_RE.finditer(text):
            if sum(char.isdigit() for char in match.group()) >= 4:
                _hide(origin, *match.span())
        for match in ADDRESS_RE.finditer(text):
            _hide(origin, *match.span())
        for match in HANDLE_RE.finditer(text):
            _hide(origin, *match.span())
    _hide_split_numbers(pages)
    for page in pages:
        for line in page.lines:
            # 账号中间认出一个空格：后半截又有字母又有数字，也遮
            for before, after in zip(line, line[1:]):
                close = after.left - before.right < 0.6 * max(before.height, after.height)
                if (
                    close
                    and len(before.text) - 1 in before.hidden
                    and re.fullmatch(r"(?=.*[A-Za-z_])(?=.*\d)[A-Za-z0-9_.\-]{3,}", after.text)
                ):
                    after.hidden.update(range(len(after.text)))
                    after.continues = True
    text, origin = _join(pages, "normal")
    for match in HANDLE_PREFIX_RE.finditer(text):
        for item in origin[slice(*match.span())]:
            if item is not None:
                item[0].hidden.discard(item[1])
