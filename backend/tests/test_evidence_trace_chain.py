from __future__ import annotations

from collections.abc import Iterable

from contracts.enums import (
    ClusterType,
    EntityType,
    EvidenceType,
    RelationType,
    RiskLevel,
    RiskType,
)
from contracts.models import (
    Entity,
    EvidenceItem,
    IntelCluster,
    Relation,
    Report,
    ReportSection,
    RiskFinding,
)


def _evidence_by_id(evidence_items: Iterable[EvidenceItem]) -> dict[str, EvidenceItem]:
    return {item.id: item for item in evidence_items}


def _section_source_intel_ids(
    report: Report,
    evidence_items: Iterable[EvidenceItem],
) -> dict[str, set[str]]:
    evidence_lookup = _evidence_by_id(evidence_items)
    return {
        section.heading: {
            evidence_lookup[evidence_id].source_intel_id
            for evidence_id in section.evidence_ids
        }
        for section in report.sections
    }


def _dangling_report_evidence_ids(
    report: Report,
    evidence_items: Iterable[EvidenceItem],
) -> set[str]:
    evidence_lookup = _evidence_by_id(evidence_items)
    report_evidence_ids = {
        evidence_id
        for section in report.sections
        for evidence_id in section.evidence_ids
    } | set(report.evidence_ids)
    return {
        evidence_id
        for evidence_id in report_evidence_ids
        if evidence_id not in evidence_lookup
    }


def _source_intel_ids_for_evidence_ids(
    evidence_ids: Iterable[str],
    evidence_items: Iterable[EvidenceItem],
) -> set[str]:
    evidence_lookup = _evidence_by_id(evidence_items)
    return {
        evidence_lookup[evidence_id].source_intel_id
        for evidence_id in evidence_ids
    }


def _cluster_member_source_intel_ids(
    cluster: IntelCluster,
    evidence_items: Iterable[EvidenceItem],
) -> set[str]:
    known_source_ids = {item.source_intel_id for item in evidence_items}
    unknown_source_ids = set(cluster.member_ids) - known_source_ids
    if unknown_source_ids:
        raise KeyError(f"unknown cluster member source ids: {sorted(unknown_source_ids)}")
    return set(cluster.member_ids)


def test_report_section_traces_to_source_intel_through_evidence_ids() -> None:
    evidence_items = [
        EvidenceItem(
            id="evidence-001",
            source_intel_id="intel-001",
            quote_masked="引导加入群聊，账号已脱敏",
            evidence_type=EvidenceType.SOURCE_QUOTE,
            created_at="2026-05-30T10:00:00Z",
        ),
        EvidenceItem(
            id="evidence-002",
            source_intel_id="intel-002",
            quote_masked="要求通过虚拟币付款，地址已脱敏",
            evidence_type=EvidenceType.SOURCE_QUOTE,
            created_at="2026-05-30T10:01:00Z",
        ),
    ]
    report = Report(
        title="证据追溯链测试报告",
        sections=[
            ReportSection(
                heading="引流结论",
                body="样例存在跨平台引流风险。",
                evidence_ids=["evidence-001"],
            ),
            ReportSection(
                heading="交易结论",
                body="样例存在交易诱导风险。",
                evidence_ids=["evidence-002"],
            ),
        ],
        evidence_ids=["evidence-001", "evidence-002"],
        created_at="2026-05-30T10:02:00Z",
    )

    trace = _section_source_intel_ids(report, evidence_items)

    assert trace == {
        "引流结论": {"intel-001"},
        "交易结论": {"intel-002"},
    }
    assert _dangling_report_evidence_ids(report, evidence_items) == set()


def test_report_trace_detects_dangling_evidence_ids() -> None:
    evidence_items = [
        EvidenceItem(
            id="evidence-001",
            source_intel_id="intel-001",
            quote_masked="证据片段已脱敏",
            evidence_type=EvidenceType.SOURCE_QUOTE,
            created_at="2026-05-30T10:00:00Z",
        )
    ]
    report = Report(
        title="断链测试报告",
        sections=[
            ReportSection(
                heading="断链结论",
                body="这一段引用了不存在的证据。",
                evidence_ids=["evidence-001", "missing-evidence"],
            )
        ],
        evidence_ids=["missing-top-level-evidence"],
        created_at="2026-05-30T10:02:00Z",
    )

    assert _dangling_report_evidence_ids(report, evidence_items) == {
        "missing-evidence",
        "missing-top-level-evidence",
    }


def test_legacy_report_shape_remains_sufficient_without_trace_fields() -> None:
    report = Report.model_validate(
        {
            "title": "旧契约兼容报告",
            "sections": [
                {
                    "heading": "风险结论",
                    "body": "现有 evidenceIds 已能表达结论到证据的绑定。",
                    "evidenceIds": ["evidence-001"],
                }
            ],
            "evidenceIds": ["evidence-001"],
            "createdAt": "2026-05-30T10:02:00Z",
        }
    )

    dumped = report.model_dump(mode="json", by_alias=True)

    assert dumped["sections"][0]["evidenceIds"] == ["evidence-001"]
    assert "traceChain" not in dumped
    assert "sourceIntelIds" not in dumped
    assert "sourceIntelIds" not in dumped["sections"][0]
    assert set(dumped) == {
        "id",
        "title",
        "sections",
        "evidenceIds",
        "qualityIssues",
        "createdAt",
    }
    assert set(dumped["sections"][0]) == {"heading", "body", "evidenceIds"}


def test_graph_risk_and_cluster_objects_trace_back_through_existing_evidence() -> None:
    evidence_items = [
        EvidenceItem(
            id="evidence-001",
            source_intel_id="intel-001",
            quote_masked="同一账号复用话术，账号已脱敏",
            evidence_type=EvidenceType.SOURCE_QUOTE,
            created_at="2026-05-30T10:00:00Z",
        ),
        EvidenceItem(
            id="evidence-002",
            source_intel_id="intel-002",
            quote_masked="相似链接引导下载，链接已脱敏",
            evidence_type=EvidenceType.SOURCE_QUOTE,
            created_at="2026-05-30T10:01:00Z",
        ),
    ]
    account = Entity(
        id="entity-account",
        type=EntityType.ACCOUNT,
        value_masked="acct_***",
        confidence=0.91,
        evidence_ids=["evidence-001"],
    )
    link = Entity(
        id="entity-link",
        type=EntityType.LINK,
        value_masked="https://example[.]com/***",
        confidence=0.88,
        evidence_ids=["evidence-002"],
    )
    relation = Relation(
        id="relation-001",
        source_entity_id=account.id,
        target_entity_id=link.id,
        relation_type=RelationType.LURES_TO,
        confidence=0.84,
        evidence_ids=["evidence-001", "evidence-002"],
    )
    finding = RiskFinding(
        id="risk-001",
        risk_type=RiskType.FRAUD_TRAFFIC,
        risk_level=RiskLevel.HIGH,
        confidence=0.9,
        evidence_ids=["evidence-001"],
    )
    cluster = IntelCluster(
        id="cluster-001",
        cluster_type=ClusterType.SIMILAR_SCRIPT,
        member_ids=["intel-001", "intel-002"],
        summary="相似话术与链接形成一组可疑引流链路",
        confidence=0.86,
    )

    assert _source_intel_ids_for_evidence_ids(
        account.evidence_ids, evidence_items
    ) == {"intel-001"}
    assert _source_intel_ids_for_evidence_ids(
        relation.evidence_ids, evidence_items
    ) == {"intel-001", "intel-002"}
    assert _source_intel_ids_for_evidence_ids(
        finding.evidence_ids, evidence_items
    ) == {"intel-001"}
    assert _cluster_member_source_intel_ids(cluster, evidence_items) == {
        "intel-001",
        "intel-002",
    }
