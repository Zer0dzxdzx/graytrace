from __future__ import annotations

import json
from pathlib import Path

import pytest

from backend.evaluation.business_value import (
    BusinessValueMetrics,
    EvalCase,
    ExpectedEntity,
    ExpectedRelation,
    ExpectedRisk,
    compute_business_value_metrics,
    load_eval_cases,
)
from contracts.enums import EntityType, EvidenceType, RedactionStatus, RelationType, RiskLevel, RiskType, SourceType
from contracts.models import CleanIntel, Entity, EvidenceItem, Relation, RiskFinding


def _write_eval_cases(path: Path) -> None:
    rows = [
        {
            "id": "case-risk-001",
            "content": "加 wx_****abc 进体验群，首单 39 元，群文件有流程。",
            "sourceType": "simulated",
            "createdAt": "2026-06-04T08:00:00Z",
            "expectedEntities": [
                {"type": "account", "value": "wx_****abc"},
                {"type": "group", "value": "体验群"},
                {"type": "amount", "value": "39 元"},
            ],
            "expectedRisks": [{"riskType": "fraud_traffic", "minLevel": "medium"}],
            "expectedRelations": [
                {"sourceType": "account", "targetType": "group", "relationType": "lures_to"},
                {"sourceType": "account", "targetType": "amount", "relationType": "transacts_via"},
            ],
            "negativeEntityValues": [],
        },
        {
            "id": "case-benign-001",
            "content": "公开安全培训群今晚讨论账号安全，不收费用，不引导转账。",
            "sourceType": "public_sample",
            "createdAt": "2026-06-04T08:05:00Z",
            "expectedEntities": [],
            "expectedRisks": [],
            "expectedRelations": [],
            "negativeEntityValues": ["安全培训群", "账号安全"],
        },
    ]
    path.write_text("\n".join(json.dumps(row, ensure_ascii=False) for row in rows), encoding="utf-8")


def test_load_eval_cases_from_jsonl(tmp_path: Path) -> None:
    path = tmp_path / "cases.jsonl"
    _write_eval_cases(path)

    cases = load_eval_cases(path)

    assert [case.id for case in cases] == ["case-risk-001", "case-benign-001"]
    assert cases[0].source_type == SourceType.SIMULATED
    assert cases[0].expected_entities[0] == ExpectedEntity(type=EntityType.ACCOUNT, value="wx_****abc")
    assert cases[0].expected_risks[0] == ExpectedRisk(risk_type=RiskType.FRAUD_TRAFFIC, min_level=RiskLevel.MEDIUM)
    assert cases[0].expected_relations[0] == ExpectedRelation(
        source_type=EntityType.ACCOUNT,
        target_type=EntityType.GROUP,
        relation_type=RelationType.LURES_TO,
    )


def test_compute_business_metrics_counts_hits_and_false_positives() -> None:
    cases = [
        EvalCase(
            id="case-risk-001",
            content="加 wx_****abc 进体验群，首单 39 元。",
            source_type=SourceType.SIMULATED,
            created_at="2026-06-04T08:00:00Z",
            expected_entities=[
                ExpectedEntity(type=EntityType.ACCOUNT, value="wx_****abc"),
                ExpectedEntity(type=EntityType.GROUP, value="体验群"),
            ],
            expected_risks=[ExpectedRisk(risk_type=RiskType.FRAUD_TRAFFIC, min_level=RiskLevel.MEDIUM)],
            expected_relations=[
                ExpectedRelation(
                    source_type=EntityType.ACCOUNT,
                    target_type=EntityType.GROUP,
                    relation_type=RelationType.LURES_TO,
                )
            ],
            negative_entity_values=[],
        ),
        EvalCase(
            id="case-benign-001",
            content="安全培训群讨论账号安全。",
            source_type=SourceType.PUBLIC_SAMPLE,
            created_at="2026-06-04T08:05:00Z",
            expected_entities=[],
            expected_risks=[],
            expected_relations=[],
            negative_entity_values=["安全培训群"],
        ),
    ]
    evidence_risk = EvidenceItem(
        id="ev-risk",
        source_intel_id="case-risk-001",
        quote_masked="加 wx_****abc 进体验群",
        evidence_type=EvidenceType.SOURCE_QUOTE,
    )
    evidence_benign = EvidenceItem(
        id="ev-benign",
        source_intel_id="case-benign-001",
        quote_masked="安全培训群",
        evidence_type=EvidenceType.SOURCE_QUOTE,
    )
    account = Entity(type=EntityType.ACCOUNT, value_masked="wx_****abc", confidence=0.9, evidence_ids=[evidence_risk.id])
    group = Entity(type=EntityType.GROUP, value_masked="体验群", confidence=0.8, evidence_ids=[evidence_risk.id])
    false_positive = Entity(
        type=EntityType.GROUP,
        value_masked="安全培训群",
        confidence=0.7,
        evidence_ids=[evidence_benign.id],
    )

    result = compute_business_value_metrics(
        cases=cases,
        clean_intels=[
            CleanIntel(
                id="case-risk-001",
                raw_intel_id="case-risk-001",
                clean_text_masked=cases[0].content,
                redaction_status=RedactionStatus.REDACTED,
            ),
            CleanIntel(
                id="case-benign-001",
                raw_intel_id="case-benign-001",
                clean_text_masked=cases[1].content,
                redaction_status=RedactionStatus.NOT_REQUIRED,
            ),
        ],
        entities=[account, group, false_positive],
        risk_findings=[
            RiskFinding(
                risk_type=RiskType.FRAUD_TRAFFIC,
                risk_level=RiskLevel.HIGH,
                confidence=0.9,
                evidence_ids=[evidence_risk.id],
            )
        ],
        relations=[
            Relation(
                source_entity_id=account.id,
                target_entity_id=group.id,
                relation_type=RelationType.LURES_TO,
                confidence=0.8,
                evidence_ids=[evidence_risk.id],
            )
        ],
        evidence_items=[evidence_risk, evidence_benign],
    )

    assert isinstance(result, BusinessValueMetrics)
    assert result.entity_recall == pytest.approx(1.0)
    assert result.risk_recall == pytest.approx(1.0)
    assert result.relation_recall == pytest.approx(1.0)
    assert result.false_positive_rate == pytest.approx(1 / 3)
    assert (
        result.passed(
            min_entity_recall=0.75,
            min_risk_recall=0.75,
            min_relation_recall=0.50,
            max_false_positive_rate=0.20,
        )
        is False
    )
