from __future__ import annotations

import importlib
import importlib.resources
import re

import pytest
from pydantic import ValidationError

from contracts import CONTRACT_VERSION
from contracts.enums import (
    AgentName,
    AgentStatus,
    QualityIssueType,
    RedactionStatus,
    RiskType,
    Severity,
    SourcePolicy,
    SourceType,
)
from contracts.errors import ErrResponse, OkResponse
from contracts.models import (
    AgentStep,
    CleanIntel,
    PageData,
    QualityIssue,
    RawIntelCreate,
    RawIntelImportRequest,
    RawIntelPublic,
)


def test_contract_version_is_frozen() -> None:
    assert CONTRACT_VERSION == "0.1.0"


def test_raw_intel_public_omits_raw_content() -> None:
    item = RawIntelPublic(
        id="intel-001",
        content_summary_masked="账号与链接已脱敏",
        source_type=SourceType.PUBLIC_SAMPLE,
        source_policy=SourcePolicy.ALLOWED,
        created_at="2026-05-20T10:00:00Z",
    )

    dumped = item.model_dump(mode="json", by_alias=True)

    assert "content" not in dumped
    assert dumped["contentSummaryMasked"] == "账号与链接已脱敏"
    assert dumped["sourceType"] == "public_sample"


def test_raw_intel_create_uses_camel_case_dump() -> None:
    item = RawIntelCreate(
        content="原始文本",
        source_type=SourceType.SIMULATED,
        source_policy=SourcePolicy.ALLOWED,
        created_at="2026-05-20T10:00:00Z",
    )

    dumped = item.model_dump(mode="json", by_alias=True)

    assert dumped["sourceType"] == "simulated"
    assert dumped["sourcePolicy"] == "allowed"
    assert dumped["createdAt"] == "2026-05-20T10:00:00Z"


def test_generated_types_export_raw_intel_create() -> None:
    types = importlib.resources.files("contracts").joinpath(
        "generated/types.ts"
    ).read_text(encoding="utf-8")

    assert "export interface RawIntelCreate" in types
    assert "content: string;" in types
    assert "sourcePolicy: SourcePolicy;" in types


def test_risk_type_contract_includes_day10_categories() -> None:
    expected_values = {
        "fraud_traffic",
        "tool_trade",
        "account_trade",
        "job_scam",
        "cheating",
        "other",
    }

    types = importlib.resources.files("contracts").joinpath(
        "generated/types.ts"
    ).read_text(encoding="utf-8")

    assert {risk_type.value for risk_type in RiskType} == expected_values
    match = re.search(r"export type RiskType\s*=\s*(.*?);", types, re.DOTALL)
    assert match is not None
    assert set(re.findall(r"'([^']+)'", match.group(1))) == expected_values


def test_quality_issue_exports_optional_section_and_evidence_ids() -> None:
    issue = QualityIssue(
        type=QualityIssueType.NO_EVIDENCE,
        severity=Severity.WARNING,
        message="章节未引用有效证据",
        section_id="section-001",
        evidence_id="evidence-001",
    )

    dumped = issue.model_dump(mode="json", by_alias=True)

    assert dumped["sectionId"] == "section-001"
    assert dumped["evidenceId"] == "evidence-001"

    legacy_issue = QualityIssue(
        type=QualityIssueType.OVER_INFERENCE,
        severity=Severity.WARNING,
        message="旧调用方不传新字段仍兼容",
    )

    assert legacy_issue.section_id is None
    assert legacy_issue.evidence_id is None


def test_generated_types_export_quality_issue_section_metadata() -> None:
    types = importlib.resources.files("contracts").joinpath(
        "generated/types.ts"
    ).read_text(encoding="utf-8")

    assert "sectionId?: string | null;" in types
    assert "evidenceId?: string | null;" in types


def test_agent_step_says_how_many_answers_came_from_the_model() -> None:
    step = AgentStep(
        agent_name=AgentName.CLASSIFY_EXTRACT,
        status=AgentStatus.SUCCESS,
        input_summary="",
        output_summary="",
        duration_ms=1,
    )
    types = importlib.resources.files("contracts").joinpath(
        "generated/types.ts"
    ).read_text(encoding="utf-8")

    # 以前存的案件没有这一项
    assert step.llm_answers is None
    assert "llmAnswers?: number | null;" in types


def test_raw_intel_import_request_does_not_accept_source_policy() -> None:
    item = RawIntelImportRequest(
        content="原始文本",
        source_type=SourceType.SIMULATED,
        created_at="2026-05-20T10:00:00Z",
    )

    dumped = item.model_dump(mode="json", by_alias=True)

    assert "sourcePolicy" not in dumped


def test_clean_intel_cannot_expose_pending_redaction_text() -> None:
    with pytest.raises(ValidationError):
        CleanIntel(
            raw_intel_id="intel-001",
            clean_text_masked="待脱敏文本",
            redaction_status=RedactionStatus.PENDING,
        )


def test_clean_intel_rejects_legacy_unmasked_field_name() -> None:
    with pytest.raises(ValidationError):
        CleanIntel.model_validate(
            {
                "rawIntelId": "intel-001",
                "cleanText": "旧字段名不允许作为公开契约输入",
                "redactionStatus": "redacted",
            }
        )


def test_paginated_payload_uses_page_size_alias() -> None:
    page = PageData[RawIntelPublic](
        items=[],
        total=0,
        page=1,
        page_size=20,
    )

    dumped = page.model_dump(by_alias=True)

    assert dumped["pageSize"] == 20


def test_response_wrappers_support_success_and_failure_shapes() -> None:
    ok = OkResponse[str](data="done")
    err = ErrResponse(error={"code": "INVALID_INPUT", "message": "bad input"})

    assert ok.model_dump() == {"ok": True, "data": "done", "error": None}
    assert err.model_dump()["ok"] is False


def test_error_response_rejects_unknown_error_code() -> None:
    with pytest.raises(ValidationError):
        ErrResponse(error={"code": "SOMETHING_ELSE", "message": "bad input"})


def test_deprecated_models_skeleton_is_not_importable() -> None:
    with pytest.raises(ImportError, match="contracts.models_skeleton is deprecated"):
        importlib.import_module("contracts.models_skeleton")
