from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from backend.agents import report_generate
from backend.core.llm import LLMCacheMissError
from contracts.enums import (
    EntityType,
    EvidenceType,
    QualityIssueType,
    RiskLevel,
    RiskType,
)
from contracts.models import (
    Entity,
    EvidenceItem,
    QualityIssue,
    Report,
    ReportSection,
    RiskFinding,
)


def _evidence(
    *,
    evidence_id: str = "evidence-001",
    quote: str = "联系 wx_****abc 进入内部学习群",
    source_intel_id: str = "raw-secret-001",
) -> EvidenceItem:
    return EvidenceItem(
        id=evidence_id,
        source_intel_id=source_intel_id,
        quote_masked=quote,
        evidence_type=EvidenceType.SOURCE_QUOTE,
        created_at="2026-05-25T10:00:00Z",
    )


def _entity(evidence_id: str = "evidence-001") -> Entity:
    return Entity(
        id="entity-001",
        type=EntityType.ACCOUNT,
        value_masked="wx_****abc",
        confidence=0.91,
        evidence_ids=[evidence_id],
    )


def _risk(evidence_id: str = "evidence-001") -> RiskFinding:
    return RiskFinding(
        id="risk-001",
        risk_type=RiskType.FRAUD_TRAFFIC,
        risk_level=RiskLevel.HIGH,
        confidence=0.88,
        evidence_ids=[evidence_id],
    )


def _issue_by_type(report: Report, issue_type: QualityIssueType) -> QualityIssue:
    issues = [issue for issue in report.quality_issues if issue.type == issue_type]
    assert len(issues) == 1
    return issues[0]


def _qa_report_with_sections(sections: list[ReportSection]) -> Report:
    return report_generate._qa_report(
        Report(
            title="风险报告",
            sections=sections,
            evidence_ids=[],
        ),
        [
            _evidence(evidence_id="evidence-001"),
            _evidence(evidence_id="evidence-002"),
        ],
    )


def test_report_qa_no_evidence_issue_points_to_empty_section() -> None:
    report = _qa_report_with_sections(
        [
            ReportSection(
                heading="风险摘要",
                body="发现账号引流迹象，建议继续核查。",
                evidence_ids=["evidence-001"],
            ),
            ReportSection(
                heading="处置建议",
                body="建议关注该链路后续变化。",
                evidence_ids=[],
            ),
        ]
    )

    issue = _issue_by_type(report, QualityIssueType.NO_EVIDENCE)

    assert issue.section_id == "section-002"
    assert issue.evidence_id is None
    assert issue.evidence_ids == []


def test_report_qa_no_evidence_issue_points_to_invalid_section_reference() -> None:
    report = _qa_report_with_sections(
        [
            ReportSection(
                heading="风险摘要",
                body="发现账号引流迹象，建议继续核查。",
                evidence_ids=["13812341234"],
            ),
            ReportSection(
                heading="证据链",
                body="已有证据显示该账号被用于引流。",
                evidence_ids=["evidence-001"],
            ),
        ]
    )

    issue = _issue_by_type(report, QualityIssueType.NO_EVIDENCE)

    assert issue.section_id == "section-001"
    assert issue.evidence_id is None
    assert issue.evidence_ids == []
    assert "13812341234" not in str(report.model_dump(mode="json", by_alias=True))


def test_report_qa_top_level_invalid_evidence_id_is_not_exposed() -> None:
    report = report_generate._qa_report(
        Report(
            title="风险报告",
            sections=[
                ReportSection(
                    heading="风险摘要",
                    body="已有证据显示该账号被用于引流。",
                    evidence_ids=["evidence-001"],
                )
            ],
            evidence_ids=["https://malicious.example/path"],
        ),
        [_evidence(evidence_id="evidence-001")],
    )

    issue = _issue_by_type(report, QualityIssueType.NO_EVIDENCE)

    assert issue.section_id is None
    assert issue.evidence_id is None
    assert "https://malicious.example/path" not in str(
        report.model_dump(mode="json", by_alias=True)
    )


def test_report_qa_over_inference_issue_points_to_second_section_evidence() -> None:
    report = _qa_report_with_sections(
        [
            ReportSection(
                heading="风险摘要",
                body="发现账号引流迹象，建议继续核查。",
                evidence_ids=["evidence-001"],
            ),
            ReportSection(
                heading="研判结论",
                body="该链路百分百属于诈骗团伙。",
                evidence_ids=["evidence-002"],
            ),
        ]
    )

    issue = _issue_by_type(report, QualityIssueType.OVER_INFERENCE)

    assert issue.section_id == "section-002"
    assert issue.evidence_id == "evidence-002"
    assert issue.evidence_ids == ["evidence-002"]


def test_report_qa_over_inference_issue_uses_first_valid_section_evidence() -> None:
    report = _qa_report_with_sections(
        [
            ReportSection(
                heading="风险摘要",
                body="该链路必定会造成资金损失。",
                evidence_ids=["evidence-002", "evidence-001"],
            )
        ]
    )

    issue = _issue_by_type(report, QualityIssueType.OVER_INFERENCE)

    assert issue.section_id == "section-001"
    assert issue.evidence_id == "evidence-002"
    assert issue.evidence_ids == ["evidence-002", "evidence-001"]


def test_report_qa_sensitive_leak_issue_points_to_affected_section() -> None:
    report = _qa_report_with_sections(
        [
            ReportSection(
                heading="风险摘要",
                body="发现账号引流迹象，建议继续核查。",
                evidence_ids=["evidence-001"],
            ),
            ReportSection(
                heading="联系方式",
                body="对方留下手机号 13812341234 用于后续联系。",
                evidence_ids=["evidence-002"],
            ),
        ]
    )

    issue = _issue_by_type(report, QualityIssueType.SENSITIVE_LEAK)

    assert issue.section_id == "section-002"
    assert issue.evidence_id == "evidence-002"
    assert issue.evidence_ids == ["evidence-002"]
    assert "13812341234" not in report.sections[1].body


def test_report_qa_sensitive_leak_issue_does_not_mark_clean_sections() -> None:
    report = _qa_report_with_sections(
        [
            ReportSection(
                heading="外链",
                body="报告误带真实链接 https://malicious.example/path。",
                evidence_ids=["evidence-001"],
            ),
            ReportSection(
                heading="证据链",
                body="该段只有已脱敏账号 wx_****abc。",
                evidence_ids=["evidence-002"],
            ),
        ]
    )

    issue = _issue_by_type(report, QualityIssueType.SENSITIVE_LEAK)

    assert issue.section_id == "section-001"
    assert issue.evidence_id == "evidence-001"
    assert [item.type for item in report.quality_issues] == [
        QualityIssueType.SENSITIVE_LEAK
    ]


def test_report_qa_title_sensitive_leak_stays_report_level() -> None:
    report = report_generate._qa_report(
        Report(
            title="风险报告 13812341234",
            sections=[
                ReportSection(
                    heading="风险摘要",
                    body="已有证据显示该账号被用于引流。",
                    evidence_ids=["evidence-001"],
                )
            ],
            evidence_ids=["evidence-001"],
        ),
        [_evidence(evidence_id="evidence-001")],
    )

    issue = _issue_by_type(report, QualityIssueType.SENSITIVE_LEAK)

    assert issue.section_id is None
    assert issue.evidence_id == "evidence-001"
    assert "13812341234" not in report.title


def test_run_builds_report_from_llm_json_and_passes_cache_options(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    calls: list[dict[str, Any]] = []
    client = object()

    def fake_call_llm(prompt: str, model: str, **kwargs: Any) -> dict[str, Any]:
        calls.append({"prompt": prompt, "model": model, "kwargs": kwargs})
        return {
            "result": {
                "text": json.dumps(
                    {
                        "title": "灰黑产引流链路研判",
                        "sections": [
                            {
                                "heading": "风险摘要",
                                "body": (
                                    "发现账号向内部学习群引流，风险等级较高。"
                                ),
                                "evidenceIds": ["ev_001"],
                            }
                        ],
                        "evidenceIds": ["ev_001"],
                    },
                    ensure_ascii=False,
                )
            }
        }

    monkeypatch.setattr(report_generate, "call_llm", fake_call_llm)

    report = report_generate.run(
        entities=[_entity()],
        risk_findings=[_risk()],
        evidence_items=[_evidence()],
        llm_enabled=True,
        llm_allow_network=True,
        llm_model="cache-fill-model",
        llm_cache_dir=tmp_path,
        llm_client=client,
        llm_params={"temperature": 0.2, "top_p": 0.9},
    )

    assert len(calls) == 1
    prompt = calls[0]["prompt"]
    assert "结构化分析报告" in prompt
    assert "wx_****abc" in prompt
    assert "联系 wx_****abc 进入内部学习群" in prompt
    assert "raw-secret-001" not in prompt
    assert "entity-001" not in prompt
    assert "risk-001" not in prompt
    assert "evidence-001" not in prompt
    assert "ev_001" in prompt
    assert calls[0]["model"] == "cache-fill-model"
    assert calls[0]["kwargs"]["allow_network"] is True
    assert calls[0]["kwargs"]["cache_dir"] == tmp_path
    assert calls[0]["kwargs"]["client"] is client
    assert calls[0]["kwargs"]["temperature"] == 0.2
    assert calls[0]["kwargs"]["top_p"] == 0.9

    assert report.title == "灰黑产引流链路研判"
    assert report.sections[0].heading == "风险摘要"
    assert report.sections[0].evidence_ids == ["evidence-001"]
    assert report.evidence_ids == ["evidence-001"]
    assert report.quality_issues == []


def test_prompt_masks_unmasked_entity_and_evidence_values_before_llm_call(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    calls: list[str] = []

    def fake_call_llm(prompt: str, model: str, **kwargs: Any) -> dict[str, Any]:
        calls.append(prompt)
        return {
            "result": {
                "text": json.dumps(
                    {
                        "title": "脱敏报告",
                        "sections": [
                            {
                                "heading": "风险摘要",
                                "body": "发现联系信息引流。",
                                "evidenceIds": ["ev_001"],
                            }
                        ],
                        "evidenceIds": ["ev_001"],
                    },
                    ensure_ascii=False,
                )
            }
        }

    monkeypatch.setattr(report_generate, "call_llm", fake_call_llm)

    report_generate.run(
        entities=[
            Entity(
                id="entity-unsafe",
                type=EntityType.CONTACT,
                value_masked="13812341234",
                confidence=0.9,
                evidence_ids=["evidence-001"],
            )
        ],
        risk_findings=[_risk()],
        evidence_items=[
            _evidence(quote="联系 13812341234 进入内部学习群")
        ],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert len(calls) == 1
    assert "13812341234" not in calls[0]
    assert "****" in calls[0]


def test_prompt_cache_key_is_stable_across_runtime_ids() -> None:
    first_prompt = report_generate._llm_prompt(
        entities=[_entity(evidence_id="runtime-evidence-a")],
        risk_findings=[_risk(evidence_id="runtime-evidence-a")],
        evidence_items=[
            _evidence(
                evidence_id="runtime-evidence-a",
                source_intel_id="runtime-source-a",
            )
        ],
    )
    second_prompt = report_generate._llm_prompt(
        entities=[_entity(evidence_id="runtime-evidence-b")],
        risk_findings=[_risk(evidence_id="runtime-evidence-b")],
        evidence_items=[
            _evidence(
                evidence_id="runtime-evidence-b",
                source_intel_id="runtime-source-b",
            )
        ],
    )

    assert first_prompt == second_prompt
    assert "runtime-evidence" not in first_prompt
    assert "runtime-source" not in first_prompt
    assert "ev_001" in first_prompt


def test_llm_cache_miss_falls_back_to_valid_stub_report(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        report_generate,
        "call_llm",
        lambda *args, **kwargs: (_ for _ in ()).throw(LLMCacheMissError("miss")),
    )

    report = report_generate.run(
        entities=[_entity()],
        risk_findings=[_risk()],
        evidence_items=[_evidence()],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert report.title == "Day 5 试运行报告"
    assert report.sections[0].heading == "风险摘要"
    assert report.sections[0].evidence_ids == ["evidence-001"]
    assert report.evidence_ids == ["evidence-001"]
    assert report.quality_issues == []


def test_provider_exception_falls_back_to_valid_stub_report(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        report_generate,
        "call_llm",
        lambda *args, **kwargs: (_ for _ in ()).throw(ConnectionError("dns failed")),
    )

    report = report_generate.run(
        entities=[_entity()],
        risk_findings=[_risk()],
        evidence_items=[_evidence()],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert report.title == "Day 5 试运行报告"
    assert report.sections[0].evidence_ids == ["evidence-001"]


def test_invalid_llm_json_falls_back_to_valid_stub_report(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        report_generate,
        "call_llm",
        lambda *args, **kwargs: {"result": {"text": "not-json"}},
    )

    report = report_generate.run(
        entities=[_entity()],
        risk_findings=[_risk()],
        evidence_items=[_evidence()],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert report.title == "Day 5 试运行报告"
    assert len(report.sections) == 1
    assert report.evidence_ids == ["evidence-001"]


def test_report_qa_flags_no_evidence_over_inference_and_sensitive_leak(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        report_generate,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "title": "风险报告",
                        "sections": [
                            {
                                "heading": "风险摘要",
                                "body": "确认是诈骗，请联系 13812341234 取证。",
                                "evidenceIds": ["missing-evidence"],
                            }
                        ],
                        "evidenceIds": ["missing-evidence"],
                    },
                    ensure_ascii=False,
                )
            }
        },
    )

    report = report_generate.run(
        entities=[_entity()],
        risk_findings=[_risk()],
        evidence_items=[_evidence()],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    issue_types = {issue.type for issue in report.quality_issues}

    assert report.sections[0].evidence_ids == []
    assert report.evidence_ids == []
    assert QualityIssueType.NO_EVIDENCE in issue_types
    assert QualityIssueType.OVER_INFERENCE in issue_types
    assert QualityIssueType.SENSITIVE_LEAK in issue_types
    assert "13812341234" not in report.sections[0].body


def test_report_qa_detects_html_split_over_inference_and_top_level_bad_evidence(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        report_generate,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "title": "风险报告",
                        "sections": [
                            {
                                "heading": "风险摘要",
                                "body": "确<b>认是诈骗</b>，建议继续核查。",
                                "evidenceIds": ["ev_001"],
                            }
                        ],
                        "evidenceIds": ["missing-evidence"],
                    },
                    ensure_ascii=False,
                )
            }
        },
    )

    report = report_generate.run(
        entities=[_entity()],
        risk_findings=[_risk()],
        evidence_items=[_evidence()],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    issues = [issue.type for issue in report.quality_issues]

    assert report.sections[0].body == "确认是诈骗，建议继续核查。"
    assert QualityIssueType.OVER_INFERENCE in issues
    assert QualityIssueType.NO_EVIDENCE in issues


def test_run_skips_llm_when_disabled() -> None:
    report = report_generate.run(
        entities=[_entity()],
        risk_findings=[_risk()],
        evidence_items=[_evidence()],
        llm_enabled=False,
    )

    assert report.title == "Day 5 试运行报告"
    assert report.sections[0].evidence_ids == ["evidence-001"]
