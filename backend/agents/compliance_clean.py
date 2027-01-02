from __future__ import annotations

from dataclasses import dataclass
import logging
import unicodedata

from backend.agents.dedup import near_duplicate_groups
from backend.core.pseudonym import CodedText, current_code_book
from backend.core.safety import mask_sensitive_text_with_flags, visible_text
from contracts.enums import RedactionStatus, SourcePolicy
from contracts.models import CleanIntel, RawIntelInternal

LOGGER = logging.getLogger(__name__)
# 空白、控制符、不显示的格式符、单独出现的附加符号，都不算看得见的字
_BLANK_CATEGORIES = {"Zs", "Zl", "Zp", "Cc", "Cf", "Mn", "Me"}
_BRAILLE_BLANK = "\u2800"


@dataclass(frozen=True)
class ComplianceCleanStats:
    raw_count: int
    clean_count: int
    # 因为和前面某条一字不差而合并掉的材料
    duplicate_ids: tuple[str, ...]
    # 放进来的第 k 条成了第几条材料，从 1 起。合并掉的和留下的那条写同一个数，没收的是 None
    material_numbers: list[int | None]
    near_duplicates: int
    pii_flags: int

    @property
    def exact_duplicates(self) -> int:
        return len(self.duplicate_ids)

    def to_output_summary(self) -> str:
        return (
            f"cleanIntels={self.clean_count}, "
            f"exactDuplicates={self.exact_duplicates}, "
            f"nearDuplicates={self.near_duplicates}, "
            f"piiFlags={self.pii_flags}"
        )


def has_visible_text(text: str) -> bool:
    """人能不能看见字。看不见就没有东西可以分析，也谈不上有没有风险。"""
    return any(
        unicodedata.category(char) not in _BLANK_CATEGORIES and char != _BRAILLE_BLANK
        for char in visible_text(text)
    )


def _count_near_duplicates(clean_intels: list[CleanIntel]) -> int:
    if len(clean_intels) < 2:
        return 0

    try:
        groups = near_duplicate_groups(
            # 只是号不同的同一段话术也算相近，所以不看代号
            [CodedText(intel.clean_text_masked).plain for intel in clean_intels]
        )
        LOGGER.info(
            "compliance_clean dedup: found %d near-duplicate groups: %s",
            len(groups),
            groups,
        )
    except Exception:
        LOGGER.warning(
            "compliance_clean dedup failed; main pipeline continues.",
            exc_info=True,
        )
        return 0

    return sum(max(len(group) - 1, 0) for group in groups)


def run_with_stats(intels: list[RawIntelInternal]) -> tuple[list[CleanIntel], ComplianceCleanStats]:
    """Clean and redact raw intel without calling an LLM or external network."""
    number_of: dict[str, int] = {}
    clean_intels: list[CleanIntel] = []
    duplicate_ids: list[str] = []
    material_numbers: list[int | None] = []
    pii_flags = 0
    code_book = current_code_book()

    for raw in intels:
        if raw.source_policy == SourcePolicy.REJECTED or not has_visible_text(raw.content):
            material_numbers.append(None)
            continue

        clean_text, flags = mask_sensitive_text_with_flags(raw.content, code_book)
        pii_flags += len(flags)
        # 比原文，不比打码后的：同一句话术留了两个不同的号，是两条证据
        original = visible_text(raw.content).strip()
        is_repeat = original in number_of
        material_numbers.append(number_of.setdefault(original, len(clean_intels) + 1))
        if is_repeat:
            duplicate_ids.append(raw.id)
            continue

        clean_intels.append(
            CleanIntel(
                raw_intel_id=raw.id,
                clean_text_masked=clean_text,
                redaction_status=(
                    RedactionStatus.REDACTED
                    if flags
                    else RedactionStatus.NOT_REQUIRED
                ),
                pii_flags=flags,
            )
        )

    near_duplicates = _count_near_duplicates(clean_intels)
    stats = ComplianceCleanStats(
        raw_count=len(intels),
        clean_count=len(clean_intels),
        duplicate_ids=tuple(duplicate_ids),
        material_numbers=material_numbers,
        near_duplicates=near_duplicates,
        pii_flags=pii_flags,
    )
    return clean_intels, stats


def run(intels: list[RawIntelInternal]) -> list[CleanIntel]:
    """Clean and redact raw intel without calling an LLM or external network."""
    clean_intels, _stats = run_with_stats(intels)
    return clean_intels
