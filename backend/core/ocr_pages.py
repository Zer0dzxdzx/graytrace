"""Tesseract 的逐词结果（TSV）读成一页一页、一行一行的词。"""

from __future__ import annotations

from dataclasses import dataclass, field
from statistics import median

TSV_HEADER = (
    "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\t"
    "left\ttop\twidth\theight\tconf\ttext"
)


@dataclass
class Word:
    text: str
    left: int
    top: int
    width: int
    height: int
    confidence: float
    hidden: set[int] = field(default_factory=set)
    # 和前一个词是同一个号码，只是被拆开认了，可能还隔着换行或下一条消息
    continues: bool = False

    @property
    def right(self) -> int:
        return self.left + self.width


Line = list[Word]


@dataclass
class Page:
    number: int
    width: int
    height: int
    lines: list[Line] = field(default_factory=list)
    # 字认得对，位置却可能差一个字宽：Tesseract 4.x 是这样，5.x 不会
    rough: bool = False


def parse_tsv(raw: str) -> list[Page]:
    """不用 csv 模块：认出来的字里有双引号时，它会把后面几行一起吞掉。"""
    rows = [row.rstrip("\r") for row in raw.split("\n")]
    if not rows or rows[0] != TSV_HEADER:
        raise ValueError("unexpected tesseract TSV header")
    pages: dict[int, Page] = {}
    lines: dict[tuple[int, int, int, int], Line] = {}
    for row in rows[1:]:
        cells = row.split("\t", 11)
        if len(cells) != 12:
            continue
        try:
            level, page, block, par, line, _, left, top, width, height = map(int, cells[:10])
            confidence = float(cells[10])
        except ValueError:
            continue
        if level == 1:
            pages[page] = Page(number=page, width=width, height=height)
        text = cells[11].strip()
        if level == 5 and text and page in pages:
            # 4.x 的把握是整数，5.x 是小数
            pages[page].rough = pages[page].rough or "." not in cells[10]
            lines.setdefault((page, block, par, line), []).append(
                Word(text, left, top, width, height, confidence)
            )
    for (page, *_), words in lines.items():
        pages[page].lines.append(words)
    for page in pages.values():
        page.lines = _rows(page.lines)
    return [pages[number] for number in sorted(pages)]


def _rows(lines: list[Line]) -> list[Line]:
    """同一行字有时会被拆成左右两段、各算一行，按高低合回去，左边的段排前面。

    段里的词保持认出来的先后，不按坐标重排：4.x 认对了字，报的位置却常常差半个字，一排反而乱了。
    """

    def middle(line: Line) -> float:
        return median(word.top + word.height / 2 for word in line)

    rows: list[list[Line]] = []
    for line in sorted(lines, key=middle):
        size = median(word.height for word in line)
        if rows and middle(line) - middle([word for part in rows[-1] for word in part]) < 0.5 * size:
            rows[-1].append(line)
        else:
            rows.append([line])
    return [[word for part in sorted(row, key=_left) for word in part] for row in rows]


def _left(line: Line) -> int:
    return min(word.left for word in line)
