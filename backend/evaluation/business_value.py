from __future__ import annotations

import json
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from contracts.enums import EntityType, RedactionStatus, RelationType, RiskLevel, RiskType, SourceType
from contracts.models import CleanIntel, Entity, EvidenceItem, Relation, RiskFinding


RISK_LEVEL_RANK = {RiskLevel.LOW: 1, RiskLevel.MEDIUM: 2, RiskLevel.HIGH: 3}


class ExpectedEntity(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: EntityType
    value: str = Field(min_length=1)


class ExpectedRisk(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    risk_type: RiskType = Field(alias="riskType")
    min_level: RiskLevel = Field(alias="minLevel")


class ExpectedRelation(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    source_type: EntityType = Field(alias="sourceType")
    target_type: EntityType = Field(alias="targetType")
    relation_type: RelationType = Field(alias="relationType")


class EvalCase(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    id: str = Field(min_length=1)
    content: str = Field(min_length=1)
    source_type: SourceType = Field(alias="sourceType")
    created_at: str = Field(alias="createdAt")
    expected_entities: list[ExpectedEntity] = Field(default_factory=list, alias="expectedEntities")
    expected_risks: list[ExpectedRisk] = Field(default_factory=list, alias="expectedRisks")
    expected_relations: list[ExpectedRelation] = Field(default_factory=list, alias="expectedRelations")
    negative_entity_values: list[str] = Field(default_factory=list, alias="negativeEntityValues")


@dataclass(frozen=True)
class BusinessValueMetrics:
    entity_recall: float
    risk_recall: float
    relation_recall: float
    false_positive_rate: float
    entity_hits: int
    entity_expected: int
    risk_hits: int
    risk_expected: int
    relation_hits: int
    relation_expected: int
    false_positive_count: int
    extracted_entity_count: int

    def passed(
        self,
        *,
        min_entity_recall: float,
        min_risk_recall: float,
        min_relation_recall: float,
        max_false_positive_rate: float,
    ) -> bool:
        return (
            self.entity_recall >= min_entity_recall
            and self.risk_recall >= min_risk_recall
            and self.relation_recall >= min_relation_recall
            and self.false_positive_rate <= max_false_positive_rate
        )


Runner = Callable[
    [list[CleanIntel]],
    tuple[list[Entity], list[RiskFinding], list[EvidenceItem], list[Relation]],
]


def load_eval_cases(path: Path) -> list[EvalCase]:
    rows: list[EvalCase] = []
    for line_number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        stripped = line.strip()
        if not stripped:
            continue
        try:
            rows.append(EvalCase.model_validate(json.loads(stripped)))
        except Exception as exc:
            raise ValueError(f"{path}:{line_number} is not a valid eval case") from exc
    return rows


def build_clean_intels(cases: Sequence[EvalCase]) -> list[CleanIntel]:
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


def compute_business_value_metrics(
    *,
    cases: Sequence[EvalCase],
    clean_intels: Sequence[CleanIntel],
    entities: Sequence[Entity],
    risk_findings: Sequence[RiskFinding],
    relations: Sequence[Relation],
    evidence_items: Sequence[EvidenceItem],
) -> BusinessValueMetrics:
    known_source_ids = {clean_intel.id for clean_intel in clean_intels}
    evidence_sources = {
        item.id: item.source_intel_id for item in evidence_items if item.source_intel_id in known_source_ids
    }
    entities_by_source = _entities_by_source(entities, evidence_sources)
    risks_by_source = _risks_by_source(risk_findings, evidence_sources)
    entity_by_id = {entity.id: entity for entity in entities}

    entity_hits = 0
    entity_expected = 0
    risk_hits = 0
    risk_expected = 0
    relation_hits = 0
    relation_expected = 0
    false_positive_entity_ids: set[str] = set()

    for case in cases:
        source_entities = entities_by_source.get(case.id, [])
        source_risks = risks_by_source.get(case.id, [])
        for expected in case.expected_entities:
            entity_expected += 1
            if any(
                entity.type == expected.type and _values_match(expected.value, entity.value_masked)
                for entity in source_entities
            ):
                entity_hits += 1
        for expected in case.expected_risks:
            risk_expected += 1
            if any(
                risk.risk_type == expected.risk_type
                and RISK_LEVEL_RANK[risk.risk_level] >= RISK_LEVEL_RANK[expected.min_level]
                for risk in source_risks
            ):
                risk_hits += 1
        for expected in case.expected_relations:
            relation_expected += 1
            # Strict equality: relation must be evidenced solely by this case's
            # intel. Cross-intel relations (sources ⊃ {case.id}) are excluded
            # because current eval has one intel per case; revisit if cases
            # ever share entities across intels.
            if any(
                _relation_matches(relation, expected, entity_by_id)
                for relation in relations
                if _relation_source_ids(relation, evidence_sources) == {case.id}
            ):
                relation_hits += 1
        for entity in source_entities:
            if any(_values_match(value, entity.value_masked) for value in case.negative_entity_values):
                false_positive_entity_ids.add(entity.id)
            if not case.expected_entities and not case.expected_risks and entity.confidence >= 0.75:
                false_positive_entity_ids.add(entity.id)

    extracted_entity_count = len(entities)
    false_positive_count = len(false_positive_entity_ids)
    # FPR denominator is total extracted entities, not "candidate FP" entities.
    # This is the per-extraction error rate, intentionally lenient: legitimate
    # entities from risk cases dilute the rate. Adjust if a stricter metric is
    # needed.
    return BusinessValueMetrics(
        entity_recall=_ratio(entity_hits, entity_expected),
        risk_recall=_ratio(risk_hits, risk_expected),
        relation_recall=_ratio(relation_hits, relation_expected),
        false_positive_rate=_ratio(false_positive_count, max(extracted_entity_count, 1)),
        entity_hits=entity_hits,
        entity_expected=entity_expected,
        risk_hits=risk_hits,
        risk_expected=risk_expected,
        relation_hits=relation_hits,
        relation_expected=relation_expected,
        false_positive_count=false_positive_count,
        extracted_entity_count=extracted_entity_count,
    )


def run_business_value_evaluation(cases: Sequence[EvalCase], runner: Runner) -> BusinessValueMetrics:
    clean_intels = build_clean_intels(cases)
    entities, risk_findings, evidence_items, relations = runner(clean_intels)
    return compute_business_value_metrics(
        cases=cases,
        clean_intels=clean_intels,
        entities=entities,
        risk_findings=risk_findings,
        relations=relations,
        evidence_items=evidence_items,
    )


def _ratio(hit_count: int, expected_count: int) -> float:
    if expected_count == 0:
        return 1.0
    return hit_count / expected_count


def _values_match(expected: str, actual: str) -> bool:
    # Asymmetric: expected is substring-matched into actual. This tolerates
    # extractor adding context around the core value (e.g. expected "wx_****abc"
    # matches actual "联系 wx_****abc"). Short expected values risk
    # over-matching; eval cases use specific masked values to stay safe.
    expected_norm = expected.strip().lower()
    actual_norm = actual.strip().lower()
    return expected_norm == actual_norm or expected_norm in actual_norm


def _entities_by_source(entities: Sequence[Entity], evidence_sources: dict[str, str]) -> dict[str, list[Entity]]:
    grouped: dict[str, list[Entity]] = {}
    for entity in entities:
        for source_id in {evidence_sources[eid] for eid in entity.evidence_ids if eid in evidence_sources}:
            grouped.setdefault(source_id, []).append(entity)
    return grouped


def _risks_by_source(risks: Sequence[RiskFinding], evidence_sources: dict[str, str]) -> dict[str, list[RiskFinding]]:
    grouped: dict[str, list[RiskFinding]] = {}
    for risk in risks:
        for source_id in {evidence_sources[eid] for eid in risk.evidence_ids if eid in evidence_sources}:
            grouped.setdefault(source_id, []).append(risk)
    return grouped


def _relation_source_ids(relation: Relation, evidence_sources: dict[str, str]) -> set[str]:
    return {evidence_sources[eid] for eid in relation.evidence_ids if eid in evidence_sources}


def _relation_matches(
    relation: Relation,
    expected: ExpectedRelation,
    entity_by_id: dict[str, Entity],
) -> bool:
    source = entity_by_id.get(relation.source_entity_id)
    target = entity_by_id.get(relation.target_entity_id)
    return (
        source is not None
        and target is not None
        and source.type == expected.source_type
        and target.type == expected.target_type
        and relation.relation_type == expected.relation_type
    )
