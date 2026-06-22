from __future__ import annotations

from backend.agents import report_generate
from contracts.enums import EvidenceType, QualityIssueType, RiskLevel, RiskType
from contracts.models import EvidenceItem, Report, ReportSection, RiskFinding


def test_report_qa_flags_section_without_valid_evidence() -> None:
    evidence = EvidenceItem(
        id="ev-1",
        source_intel_id="intel-1",
        quote_masked="加 wx_****abc",
        evidence_type=EvidenceType.SOURCE_QUOTE,
    )
    report = Report(
        title="风险报告",
        sections=[
            ReportSection(
                heading="结论",
                body="存在引流风险",
                evidence_ids=["missing-ev"],
            )
        ],
        evidence_ids=["missing-ev"],
    )

    checked = report_generate._qa_report(report, [evidence])

    assert checked.sections[0].evidence_ids == []
    assert checked.quality_issues
    assert checked.quality_issues[0].type == QualityIssueType.NO_EVIDENCE


def test_fallback_report_keeps_evidence_binding() -> None:
    evidence = EvidenceItem(
        id="ev-1",
        source_intel_id="intel-1",
        quote_masked="加 wx_****abc",
        evidence_type=EvidenceType.SOURCE_QUOTE,
    )
    report = report_generate.run(
        entities=[],
        risk_findings=[
            RiskFinding(
                risk_type=RiskType.FRAUD_TRAFFIC,
                risk_level=RiskLevel.MEDIUM,
                confidence=0.8,
                evidence_ids=[evidence.id],
            )
        ],
        evidence_items=[evidence],
        llm_enabled=False,
    )

    assert report.evidence_ids == [evidence.id]
    assert report.sections[0].evidence_ids == [evidence.id]
