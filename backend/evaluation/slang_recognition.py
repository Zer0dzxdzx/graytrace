from __future__ import annotations

import json
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from contracts.enums import EntityType, RedactionStatus, SourceType
from contracts.models import CleanIntel, Entity, EvidenceItem, RiskFinding

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_LEXICON_PATH = PROJECT_ROOT / "data" / "lexicon" / "jargon_v0.json"


class SlangEvalCase(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    id: str = Field(min_length=1)
    content: str = Field(min_length=1)
    source_type: SourceType = Field(alias="sourceType")
    created_at: str = Field(alias="createdAt")
    expected_slang: list[str] = Field(default_factory=list, alias="expectedSlang")
    allowed_slang: list[str] = Field(default_factory=list, alias="allowedSlang")


@dataclass(frozen=True)
class SlangMiss:
    case_id: str
    expected_slang: str


@dataclass(frozen=True)
class SlangFalsePositive:
    case_id: str
    actual_slang: str


@dataclass(frozen=True)
class SlangRecognitionMetrics:
    hit_count: int
    expected_count: int
    extracted_count: int
    false_positive_count: int
    misses: list[SlangMiss]
    false_positives: list[SlangFalsePositive]

    @property
    def precision(self) -> float:
        if self.extracted_count == 0:
            return 1.0 if self.false_positive_count == 0 else 0.0
        return (self.extracted_count - self.false_positive_count) / self.extracted_count

    @property
    def recall(self) -> float:
        if self.expected_count == 0:
            return 1.0
        return self.hit_count / self.expected_count

    @property
    def f1(self) -> float:
        denominator = self.precision + self.recall
        if denominator == 0:
            return 0.0
        return 2 * self.precision * self.recall / denominator


Runner = Callable[
    [list[CleanIntel]],
    tuple[list[Entity], list[RiskFinding], list[EvidenceItem]],
]


def load_slang_cases(path: Path) -> list[SlangEvalCase]:
    rows: list[SlangEvalCase] = []
    for line_number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        stripped = line.strip()
        if not stripped:
            continue
        try:
            rows.append(SlangEvalCase.model_validate(json.loads(stripped)))
        except Exception as exc:
            raise ValueError(f"{path}:{line_number} is not a valid slang eval case") from exc
    return rows


def build_clean_intels(cases: Sequence[SlangEvalCase]) -> list[CleanIntel]:
    return [
        CleanIntel(
            id=case.id,
            raw_intel_id=case.id,
            clean_text_masked=case.content,
            redaction_status=RedactionStatus.REDACTED if "****" in case.content else RedactionStatus.NOT_REQUIRED,
            pii_flags=[],
        )
        for case in cases
    ]


def compute_slang_metrics(
    *,
    cases: Sequence[SlangEvalCase],
    clean_intels: Sequence[CleanIntel],
    entities: Sequence[Entity],
    evidence_items: Sequence[EvidenceItem],
    canonical_map: dict[str, str] | None = None,
) -> SlangRecognitionMetrics:
    known_source_ids = {clean_intel.id for clean_intel in clean_intels}
    evidence_sources = {
        item.id: item.source_intel_id
        for item in evidence_items
        if item.source_intel_id in known_source_ids
    }
    slang_by_source = _slang_by_source(entities, evidence_sources)

    hit_count = 0
    expected_count = 0
    extracted_count = 0
    misses: list[SlangMiss] = []
    false_positives: list[SlangFalsePositive] = []

    for case in cases:
        actual_values = slang_by_source.get(case.id, [])
        extracted_count += len(actual_values)
        unmatched_actuals = list(actual_values)
        expected_count += len(case.expected_slang)
        for expected in case.expected_slang:
            matched = _pop_matching_value(expected, unmatched_actuals, canonical_map)
            if matched is None:
                misses.append(SlangMiss(case_id=case.id, expected_slang=expected))
            else:
                hit_count += 1

        allowed = {
            _canonical_value(value, canonical_map)
            for value in [*case.expected_slang, *case.allowed_slang]
        }
        for actual in actual_values:
            if _canonical_value(actual, canonical_map) in allowed:
                continue
            false_positives.append(
                SlangFalsePositive(case_id=case.id, actual_slang=actual)
            )

    return SlangRecognitionMetrics(
        hit_count=hit_count,
        expected_count=expected_count,
        extracted_count=extracted_count,
        false_positive_count=len(false_positives),
        misses=misses,
        false_positives=false_positives,
    )


def run_slang_recognition_evaluation(
    cases: Sequence[SlangEvalCase],
    runner: Runner,
    *,
    lexicon_path: Path = DEFAULT_LEXICON_PATH,
) -> SlangRecognitionMetrics:
    clean_intels = build_clean_intels(cases)
    entities, _risk_findings, evidence_items = runner(clean_intels)
    return compute_slang_metrics(
        cases=cases,
        clean_intels=clean_intels,
        entities=entities,
        evidence_items=evidence_items,
        canonical_map=load_lexicon_canonical_map(lexicon_path),
    )


def load_lexicon_canonical_map(path: Path = DEFAULT_LEXICON_PATH) -> dict[str, str]:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    if not isinstance(payload, list):
        return {}

    mapping: dict[str, str] = {}
    for item in payload:
        if not isinstance(item, dict):
            continue
        word = item.get("word")
        if not isinstance(word, str) or not word:
            continue
        mapping.setdefault(_normalize(word), _normalize(word))
        aliases = item.get("aliases", [])
        if not isinstance(aliases, list):
            continue
        for alias in aliases:
            if isinstance(alias, str) and alias:
                mapping.setdefault(_normalize(alias), _normalize(word))
    return mapping


def _slang_by_source(
    entities: Sequence[Entity],
    evidence_sources: dict[str, str],
) -> dict[str, list[str]]:
    grouped: dict[str, list[str]] = {}
    for entity in entities:
        if entity.type != EntityType.SLANG:
            continue
        source_ids = {
            evidence_sources[evidence_id]
            for evidence_id in entity.evidence_ids
            if evidence_id in evidence_sources
        }
        for source_id in source_ids:
            grouped.setdefault(source_id, []).append(entity.value_masked)
    return grouped


def _pop_matching_value(
    expected: str,
    actual_values: list[str],
    canonical_map: dict[str, str] | None,
) -> str | None:
    for index, actual in enumerate(actual_values):
        if _values_match(expected, actual, canonical_map):
            return actual_values.pop(index)
    return None


def _values_match(
    expected: str,
    actual: str,
    canonical_map: dict[str, str] | None,
) -> bool:
    expected_normalized = _canonical_value(expected, canonical_map)
    actual_normalized = _canonical_value(actual, canonical_map)
    return expected_normalized == actual_normalized


def _canonical_value(value: str, canonical_map: dict[str, str] | None) -> str:
    normalized = _normalize(value)
    if canonical_map is None:
        return normalized
    return canonical_map.get(normalized, normalized)


def _normalize(value: str) -> str:
    return re.sub(r"[\s\-_·.]+", "", value.strip().lower())
