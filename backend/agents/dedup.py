"""Character-level simhash for near-duplicate detection of grayware copy.

Only used by compliance_clean to emit logger.info diagnostics. It does not
participate in entity extraction, risk evaluation, or filtering.
"""
from __future__ import annotations

import hashlib
import re
from collections import Counter

_ASCII_TOKEN_RE = re.compile(r"[A-Za-z0-9_]+")
_DEFAULT_NUM_BITS = 64
_DEFAULT_THRESHOLD = 0.85


def _tokenize(text: str) -> list[str]:
    """Tokenize common BMP CJK/Kana characters plus lowercased ASCII words."""
    tokens: list[str] = []
    pos = 0
    while pos < len(text):
        match = _ASCII_TOKEN_RE.match(text, pos)
        if match:
            tokens.append(match.group(0).lower())
            pos = match.end()
            continue

        ch = text[pos]
        if "一" <= ch <= "鿿" or "぀" <= ch <= "ヿ":
            tokens.append(ch)
        pos += 1
    return tokens


def simhash(text: str, num_bits: int = _DEFAULT_NUM_BITS) -> int | None:
    """Return a deterministic weighted simhash fingerprint, or None for empty input.

    None is returned when the text has no tokens after _tokenize (pure punctuation
    / whitespace / unsupported scripts). Callers must treat None as "not
    comparable" — see near_duplicate_groups which skips None fingerprints to
    avoid false-clustering all empty texts under fingerprint 0.
    """
    tokens = _tokenize(text)
    if not tokens:
        return None

    weights = Counter(tokens)
    vector = [0] * num_bits
    mask = (1 << num_bits) - 1

    for token, weight in weights.items():
        digest_int = int.from_bytes(
            hashlib.md5(token.encode("utf-8")).digest(),
            "big",
        ) & mask
        for bit in range(num_bits):
            if digest_int & (1 << bit):
                vector[bit] += weight
            else:
                vector[bit] -= weight

    fingerprint = 0
    for bit in range(num_bits):
        if vector[bit] > 0:
            fingerprint |= 1 << bit
    return fingerprint


def hamming_distance(a: int, b: int) -> int:
    """Count differing bits between two integer fingerprints."""
    return bin(a ^ b).count("1")


def near_duplicate_groups(
    texts: list[str],
    threshold: float = _DEFAULT_THRESHOLD,
    num_bits: int = _DEFAULT_NUM_BITS,
) -> list[list[int]]:
    """Return non-overlapping near-duplicate index groups with at least 2 items.

    Groups use the first item as representative, so results are order-sensitive
    when hamming-distance similarity is not transitive across inputs.
    """
    if not texts:
        return []

    fingerprints = [simhash(text, num_bits) for text in texts]
    max_distance = int((1 - threshold) * num_bits)
    groups: list[list[int]] = []

    for index, fingerprint in enumerate(fingerprints):
        if fingerprint is None:
            # 空 token 文本（纯标点 / 空白）跳过，避免全部落到 fingerprint 0
            # 互相误判为近似（demo 时 logger 会显示 "found 1 group: [[0,1,2]]"
            # 但内容全是空，叙事上是假阳性）
            continue
        placed = False
        for group in groups:
            representative = fingerprints[group[0]]
            if representative is None:
                continue
            if hamming_distance(fingerprint, representative) <= max_distance:
                group.append(index)
                placed = True
                break
        if not placed:
            groups.append([index])

    return [group for group in groups if len(group) >= 2]
