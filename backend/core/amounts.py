from __future__ import annotations

import re

_COMMA_NUMBERS_RE = re.compile(r"(?<![\d.,¥￥])(?<![¥￥]\s)\d{1,3}(?:,\d{3})+(?![\d,])")


def split_price_lists(text: str) -> str:
    """「充值档位100,200,500元」是三个数，把里面的逗号换成顿号；「1,999元」「260,800元」不动。

    字数不变，匹配到的位置可以直接拿回原文里用。
    """

    def split(match: re.Match[str]) -> str:
        groups = [int(group) for group in match.group(0).split(",")]
        rising = all(a < b for a, b in zip(groups, groups[1:], strict=False))
        round_numbers = all(group % 10 == 0 for group in groups)
        if rising and round_numbers and len(groups) > 2:
            return match.group(0).replace(",", "、")
        return match.group(0)

    return _COMMA_NUMBERS_RE.sub(split, text)
