from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if __name__ == "__main__":
    project_root = str(PROJECT_ROOT)
    if project_root not in sys.path:
        sys.path.insert(0, project_root)

from contracts.enums import RedactionStatus, SourceType
from contracts.models import CleanIntel, Entity, EvidenceItem

DEFAULT_MIN_HIT_RATE = 0.60


class ExpectedEntity(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: str = Field(min_length=1)
    value: str = Field(min_length=1)


class GoldenLabels(BaseModel):
    model_config = ConfigDict(extra="allow")

    expected_entities: list[ExpectedEntity] = Field(
        default_factory=list,
        alias="expectedEntities",
    )


class EvalSample(BaseModel):
    model_config = ConfigDict(extra="allow", populate_by_name=True)

    id: str = Field(min_length=1)
    content: str = Field(min_length=1)
    source_type: SourceType = Field(alias="sourceType")
    created_at: str = Field(alias="createdAt")
    golden_labels: GoldenLabels = Field(alias="_goldenLabels")

    @property
    def expected_entities(self) -> list[ExpectedEntity]:
        return self.golden_labels.expected_entities


@dataclass(frozen=True)
class EntityMiss:
    sample_id: str
    entity_type: str


@dataclass(frozen=True)
class HitRateResult:
    hit_count: int
    expected_count: int
    hit_rate: float
    threshold: float
    misses: list[EntityMiss]

    @property
    def passed(self) -> bool:
        return self.hit_rate >= self.threshold


class EvaluationDataError(RuntimeError):
    """Raised when golden-label data is not usable for hit-rate evaluation."""


ExtractorRunner = Callable[
    [list[CleanIntel]],
    tuple[list[Entity], list[Any], list[EvidenceItem]],
]


def load_samples(path: Path) -> list[EvalSample]:
    """Load v0 sample data with golden labels for offline evaluation."""
    payload = json.loads(path.read_text(encoding="utf-8"))
    return TypeAdapter(list[EvalSample]).validate_python(payload)


def build_clean_intels(samples: Sequence[EvalSample]) -> list[CleanIntel]:
    """Convert sample rows into CleanIntel for classify_extract.run.

    This script intentionally treats sample content as already demo-sanitized.
    It never constructs RawIntelInternal for downstream extraction, preserving
    the Day 3 rule that classify_extract only receives CleanIntel.
    """
    return [
        CleanIntel(
            id=sample.id,
            raw_intel_id=sample.id,
            clean_text_masked=sample.content,
            redaction_status=_redaction_status(sample.content),
            pii_flags=[],
        )
        for sample in samples
    ]


def compute_hit_rate(
    samples: Sequence[EvalSample],
    entities: Sequence[Entity],
    evidence_items: Sequence[EvidenceItem],
    *,
    threshold: float = DEFAULT_MIN_HIT_RATE,
) -> HitRateResult:
    evidence_sources = _evidence_sources_by_id(evidence_items)
    entities_by_source = _entities_by_source(entities, evidence_sources)

    hit_count = 0
    expected_count = 0
    misses: list[EntityMiss] = []
    for sample in samples:
        source_entities = entities_by_source.get(sample.id, [])
        for expected in sample.expected_entities:
            expected_count += 1
            if _has_matching_entity(expected, source_entities):
                hit_count += 1
            else:
                misses.append(
                    EntityMiss(
                        sample_id=sample.id,
                        entity_type=expected.type,
                    )
                )

    if expected_count == 0:
        raise EvaluationDataError(
            "No _goldenLabels.expectedEntities entries found; cannot compute hit_rate."
        )

    hit_rate = hit_count / expected_count
    return HitRateResult(
        hit_count=hit_count,
        expected_count=expected_count,
        hit_rate=hit_rate,
        threshold=threshold,
        misses=misses,
    )


def load_default_runner() -> ExtractorRunner:
    _ensure_project_root_on_syspath()
    try:
        from backend.agents.classify_extract import run
    except ModuleNotFoundError as exc:
        if exc.name == "backend.agents.classify_extract":
            raise RuntimeError(
                "backend.agents.classify_extract.run is not available yet. "
                "Implement the classify_extract agent before running this evaluation."
            ) from exc
        raise
    return run


def main(
    argv: Sequence[str] | None = None,
    *,
    runner: ExtractorRunner | None = None,
) -> int:
    args = _parse_args(argv)
    samples = load_samples(args.sample_path)
    run_extractor = runner or load_default_runner()

    entities, _risk_findings, evidence_items = run_extractor(build_clean_intels(samples))
    result = compute_hit_rate(
        samples,
        entities,
        evidence_items,
        threshold=args.min_hit_rate,
    )
    _print_result(result)
    return 0 if result.passed else 1


def _parse_args(argv: Sequence[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Evaluate classify_extract entity hit rate on v0 samples.",
    )
    parser.add_argument(
        "sample_path",
        type=Path,
        help="Path to data/samples/v0/v0.json",
    )
    parser.add_argument(
        "--min-hit-rate",
        type=float,
        default=DEFAULT_MIN_HIT_RATE,
        help="Minimum accepted entity hit rate. Default: 0.60",
    )
    return parser.parse_args(argv)


def _redaction_status(content: str) -> RedactionStatus:
    return RedactionStatus.REDACTED if "****" in content else RedactionStatus.NOT_REQUIRED


def _evidence_sources_by_id(
    evidence_items: Sequence[EvidenceItem],
) -> dict[str, str]:
    return {item.id: item.source_intel_id for item in evidence_items}


def _entities_by_source(
    entities: Sequence[Entity],
    evidence_sources: dict[str, str],
) -> dict[str, list[Entity]]:
    grouped: dict[str, list[Entity]] = {}
    for entity in entities:
        source_ids = {
            evidence_sources[evidence_id]
            for evidence_id in entity.evidence_ids
            if evidence_id in evidence_sources
        }
        for source_id in source_ids:
            grouped.setdefault(source_id, []).append(entity)
    return grouped


def _has_matching_entity(
    expected: ExpectedEntity,
    entities: Sequence[Entity],
) -> bool:
    expected_type = _normalize(expected.type)
    expected_value = _normalize(expected.value)
    return any(
        _normalize(str(entity.type)) == expected_type
        and _values_match(expected_value, _normalize(entity.value_masked))
        for entity in entities
    )


def _values_match(expected: str, actual: str) -> bool:
    return expected == actual or expected in actual


def _normalize(value: str) -> str:
    return value.strip().lower()


def _print_result(result: HitRateResult) -> None:
    print(
        "hit_rate="
        f"{result.hit_rate:.4f} "
        f"hits={result.hit_count} "
        f"expected={result.expected_count} "
        f"threshold={result.threshold:.2f}"
    )
    if result.misses:
        print("misses:")
        for miss in result.misses:
            print(f"- {miss.sample_id} {miss.entity_type}")


def cli() -> int:
    _ensure_project_root_on_syspath()
    try:
        return main(sys.argv[1:])
    except RuntimeError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2


def _ensure_project_root_on_syspath() -> None:
    project_root = str(PROJECT_ROOT)
    if project_root not in sys.path:
        sys.path.insert(0, project_root)


if __name__ == "__main__":
    raise SystemExit(cli())
