from __future__ import annotations

from dataclasses import dataclass
import hashlib
import logging

from backend.agents.dedup import near_duplicate_groups
from backend.core.safety import mask_sensitive_text_with_flags
from contracts.enums import RedactionStatus, SourcePolicy
from contracts.models import CleanIntel, RawIntelInternal

PiiFlag = str
LOGGER = logging.getLogger(__name__)


@dataclass(frozen=True)
class ComplianceCleanStats:
    raw_count: int
    clean_count: int
    exact_duplicates: int
    near_duplicates: int
    pii_flags: int

    def to_output_summary(self) -> str:
        return (
            f"cleanIntels={self.clean_count}, "
            f"exactDuplicates={self.exact_duplicates}, "
            f"nearDuplicates={self.near_duplicates}, "
            f"piiFlags={self.pii_flags}"
        )


def _mask(text: str) -> tuple[str, list[PiiFlag]]:
    return mask_sensitive_text_with_flags(text)


def _dedupe_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def _count_near_duplicates(clean_intels: list[CleanIntel]) -> int:
    if len(clean_intels) < 2:
        return 0

    try:
        groups = near_duplicate_groups(
            [intel.clean_text_masked for intel in clean_intels]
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
    seen: dict[str, str] = {}
    clean_intels: list[CleanIntel] = []
    exact_duplicates = 0
    pii_flags = 0

    for raw in intels:
        if raw.source_policy == SourcePolicy.REJECTED:
            continue

        clean_text, flags = _mask(raw.content)
        pii_flags += len(flags)
        dedupe_key = _dedupe_hash(clean_text)
        if dedupe_key in seen:
            exact_duplicates += 1
            continue
        seen[dedupe_key] = raw.id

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
        exact_duplicates=exact_duplicates,
        near_duplicates=near_duplicates,
        pii_flags=pii_flags,
    )
    return clean_intels, stats


def run(intels: list[RawIntelInternal]) -> list[CleanIntel]:
    """Clean and redact raw intel without calling an LLM or external network."""
    clean_intels, _stats = run_with_stats(intels)
    return clean_intels
