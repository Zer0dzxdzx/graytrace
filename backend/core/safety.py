from __future__ import annotations

import re
from collections.abc import Callable

_Replacement = str | Callable[[re.Match[str]], str]


def _mask_group_id(match: re.Match[str]) -> str:
    return f"{match.group('prefix')}****"


def _mask_labeled_account(match: re.Match[str]) -> str:
    return f"{match.group('prefix')}****"


def _mask_prefixed_account(match: re.Match[str]) -> str:
    return f"{match.group('prefix')}****"


def _mask_contextual_ocr_account(match: re.Match[str]) -> str:
    return f"{match.group('prefix')}****"


LONG_MENTION_LIKE_TOKEN_RE = re.compile(
    r"(?<![A-Za-z0-9_.*-])@[A-Za-z0-9_.-]{128,}(?![A-Za-z0-9_.*-])"
)

CONTEXTUAL_OCR_ACCOUNT_RE = re.compile(
    r"(?P<prefix>(?:请(?:您|你)?先添加|请先添加|添加我|添加|加我|联系我|联系|私信|发送|发给我|找我|"
    r"对我发送|对我发|加好友|添加好友)\s*)"
    r"(?!(?:wx|qq|tg|telegram)[_-]?\*{2,})"
    r"[@OQ]?"
    r"(?!(?:wx|qq|tg|telegram)(?:\b|[_-]))"
    r"(?![A-Za-z][A-Za-z0-9_.-]*\.[A-Za-z0-9_.-]*)"
    r"(?=[A-Za-z][A-Za-z0-9_.-]{4,39}(?![A-Za-z0-9_.*-]))"
    r"[A-Za-z][A-Za-z0-9_.-]{0,39}"
    r"(?![A-Za-z0-9_.*-])",
    re.IGNORECASE,
)

COMMAND_MENTION_ACCOUNT_RE = re.compile(
    r"(?<![A-Za-z0-9_.*-])"
    r"/[A-Za-z0-9_]{1,16}@[A-Za-z0-9_][A-Za-z0-9_.-]{1,64}[A-Za-z0-9_]"
    r"(?![A-Za-z0-9_.*-])",
    re.IGNORECASE,
)

OCR_ACCOUNT_TOKEN_RE = re.compile(
    r"(?<![A-Za-z0-9_.*-])"
    r"[QO]"
    r"(?=[A-Za-z0-9_.-]{4,39}(?![A-Za-z0-9_.*-]))"
    r"(?=[A-Za-z0-9_.-]*(?:bot|[0-9].*[0-9]))"
    r"[A-Za-z0-9_.-]*"
    r"(?![A-Za-z0-9_.*-])",
)


SENSITIVE_RULES: tuple[tuple[re.Pattern[str], str, _Replacement], ...] = (
    (
        re.compile(r"https?://(?![^\s\"'，。；、]*\*{2,})[^\s\"'，。；、]+", re.IGNORECASE),
        "url",
        "****",
    ),
    (
        re.compile(r"(?:www\.)(?![^\s\"'，。；、]*\*{2,})[^\s\"'，。；、]+", re.IGNORECASE),
        "url",
        "****",
    ),
    (
        re.compile(r"(?:t\.me|telegram\.me)/(?![^\s\"'，。；、]*\*{2,})[^\s\"'，。；、]+", re.IGNORECASE),
        "url",
        "****",
    ),
    (
        CONTEXTUAL_OCR_ACCOUNT_RE,
        "account",
        _mask_contextual_ocr_account,
    ),
    (
        COMMAND_MENTION_ACCOUNT_RE,
        "account",
        "****",
    ),
    (
        OCR_ACCOUNT_TOKEN_RE,
        "account",
        "****",
    ),
    (
        re.compile(
            r"(?<!@)\b(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}"
            r"(?:/[^\s\"'，。；、]*)?",
            re.IGNORECASE,
        ),
        "url",
        "****",
    ),
    (re.compile(r"\b[\w.+*-]+@[\w.-]+\.\w+\b"), "email", "****"),
    (re.compile(r"\+\d{1,3}(?:[\s-]*\d){7,14}"), "phone", "****"),
    (
        re.compile(r"(?:\+?86[\s-]*)?1\d{2}[\s-]?\d{4}[\s-]?\d{4}"),
        "phone",
        "****",
    ),
    (
        re.compile(r"(?:\+?86[\s-]*)?1[\s-]+[3-9](?:[\s-]+\d){9}"),
        "phone",
        "****",
    ),
    (re.compile(r"\b0\d{2,3}[\s-]?\d{7,8}\b"), "phone", "****"),
    (re.compile(r"(?<!\d)1\d{10}(?!\d)"), "phone", "****"),
    (
        re.compile(
            r"(?P<prefix>(?:群号码|群号|qq群|微信群|群ID|加群|进群|群)"
            r"\s*[:：_-]?\s*)\d{6,12}",
            re.IGNORECASE,
        ),
        "group",
        _mask_group_id,
    ),
    (
        re.compile(
            r"(?P<prefix>(?:微信号|微信|vx|v信|qq号|qq|tg号|tg|telegram|"
            r"账号|账户|用户账号|用户名|登录名)"
            r"\s*[:：_-]?\s*)"
            r"(?!(?:wx|qq|tg|telegram)[_-]?\*{2,})"
            r"(?!\*{2,})[A-Za-z0-9._-]{3,32}",
            re.IGNORECASE,
        ),
        "account",
        _mask_labeled_account,
    ),
    (
        re.compile(
            r"(?<![A-Za-z0-9_*])"
            r"(?P<prefix>(?:wx|qq|tg|telegram)[_-]?)(?!\*{2,})[A-Za-z0-9_]{3,24}"
            r"(?![A-Za-z0-9_*])",
            re.IGNORECASE,
        ),
        "account",
        _mask_prefixed_account,
    ),
    (
        re.compile(
            r"(?<![A-Za-z0-9_.*-])(?:/[A-Za-z0-9_]{1,16})?"
            r"@[A-Za-z0-9_][A-Za-z0-9_.-]{1,30}[A-Za-z0-9_]"
            r"(?![A-Za-z0-9_.*-])"
        ),
        "account",
        "****",
    ),
)

REDACTION_RULES: tuple[tuple[re.Pattern[str], str, _Replacement], ...] = (
    *SENSITIVE_RULES[:9],
    (re.compile(r"(?<!\d)1\d{2}\*{4}\d{4}(?!\d)"), "phone", "****"),
    *SENSITIVE_RULES[9:],
)

SENSITIVE_PATTERNS = tuple(pattern for pattern, _, _ in SENSITIVE_RULES)


def contains_unmasked_sensitive_value(value: object) -> bool:
    if isinstance(value, str):
        if LONG_MENTION_LIKE_TOKEN_RE.search(value) is not None:
            return True
        return any(pattern.search(value) for pattern in SENSITIVE_PATTERNS)
    if isinstance(value, dict):
        return any(contains_unmasked_sensitive_value(item) for item in value.values())
    if isinstance(value, list):
        return any(contains_unmasked_sensitive_value(item) for item in value)
    return False


def mask_sensitive_text(value: str) -> str:
    masked, _ = mask_sensitive_text_with_flags(value)
    return masked


def mask_sensitive_text_with_flags(value: str) -> tuple[str, list[str]]:
    masked = value
    flags: list[str] = []
    if LONG_MENTION_LIKE_TOKEN_RE.search(masked) is not None:
        flags.append("account")
        masked = LONG_MENTION_LIKE_TOKEN_RE.sub("****", masked)
    for pattern, flag, replacement in REDACTION_RULES:
        if pattern.search(masked) is not None and flag not in flags:
            flags.append(flag)
        masked = pattern.sub(replacement, masked)
    return masked, flags
