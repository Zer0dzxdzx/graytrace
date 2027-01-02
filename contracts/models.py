from __future__ import annotations

from datetime import datetime, timezone
from typing import Generic, TypeVar
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, model_validator
from pydantic.alias_generators import to_camel

from .enums import (
    AgentName,
    AgentStatus,
    ClusterType,
    EntityType,
    EvidenceType,
    QualityIssueType,
    RedactionStatus,
    RelationType,
    RiskLevel,
    RiskType,
    Severity,
    SourcePolicy,
    SourceType,
)

T = TypeVar("T")


def _id() -> str:
    return uuid4().hex


def _now() -> datetime:
    return datetime.now(timezone.utc)


class BaseSchema(BaseModel):
    """Base class for all public contracts.

    Python code uses snake_case; JSON payloads use camelCase by alias.
    """

    model_config = ConfigDict(
        alias_generator=to_camel,
        extra="forbid",
        populate_by_name=True,
    )


class PageData(BaseSchema, Generic[T]):
    """Generic paginated payload."""

    items: list[T]
    total: int = Field(ge=0)
    page: int = Field(ge=1)
    page_size: int = Field(ge=1, le=500)


class RawIntelCreate(BaseSchema):
    """Backend create payload after source compliance has been assessed.

    Do not use this model as the public ingestion request shape.
    """

    content: str = Field(min_length=1)
    source_type: SourceType
    source_policy: SourcePolicy
    created_at: datetime = Field(default_factory=_now)


class RawIntelImportRequest(BaseSchema):
    """Public ingestion request for untrusted raw intel.

    SourcePolicy is assigned by the backend compliance step, not by callers.
    """

    # 空的也收：和只有空格的一样，不分析，也不拦着同一批里别的
    content: str
    source_type: SourceType
    created_at: datetime = Field(default_factory=_now)


class RawIntelInternal(BaseSchema):
    """Backend-only raw intel representation.

    Do not return this model from public API handlers.
    """

    id: str = Field(default_factory=_id)
    content: str
    source_type: SourceType
    source_policy: SourcePolicy
    created_at: datetime = Field(default_factory=_now)


class RawIntelPublic(BaseSchema):
    """Public raw-intel view. It intentionally omits raw content."""

    id: str
    content_summary_masked: str = Field(min_length=1)
    source_type: SourceType
    source_policy: SourcePolicy
    created_at: datetime


class CleanIntel(BaseSchema):
    """Cleaned and redacted intel text safe for downstream display."""

    id: str = Field(default_factory=_id)
    raw_intel_id: str
    clean_text_masked: str = Field(min_length=1)
    redaction_status: RedactionStatus
    pii_flags: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def require_redacted_output(self) -> CleanIntel:
        if self.redaction_status == RedactionStatus.PENDING:
            raise ValueError("CleanIntel cannot expose text while redaction is pending")
        return self


class EvidenceItem(BaseSchema):
    """Evidence bound to a claim or generated conclusion."""

    id: str = Field(default_factory=_id)
    source_intel_id: str
    quote_masked: str = Field(min_length=1)
    evidence_type: EvidenceType
    created_at: datetime = Field(default_factory=_now)


class Entity(BaseSchema):
    """Extracted entity with masked display value."""

    id: str = Field(default_factory=_id)
    type: EntityType
    value_masked: str = Field(min_length=1)
    confidence: float = Field(ge=0.0, le=1.0)
    evidence_ids: list[str] = Field(default_factory=list)


class Relation(BaseSchema):
    """Relationship between two extracted entities."""

    id: str = Field(default_factory=_id)
    source_entity_id: str
    target_entity_id: str
    relation_type: RelationType
    confidence: float = Field(ge=0.0, le=1.0)
    evidence_ids: list[str] = Field(default_factory=list)


class RiskFinding(BaseSchema):
    """Risk finding with level, confidence, and evidence references."""

    id: str = Field(default_factory=_id)
    risk_type: RiskType
    risk_level: RiskLevel
    confidence: float = Field(ge=0.0, le=1.0)
    evidence_ids: list[str] = Field(default_factory=list)
    # The exact words of the message that led to this finding, as written there.
    quotes_masked: list[str] = Field(default_factory=list)


class IntelCluster(BaseSchema):
    """Cluster of related intel or entities."""

    id: str = Field(default_factory=_id)
    cluster_type: ClusterType
    member_ids: list[str] = Field(default_factory=list)
    summary: str = Field(min_length=1)
    confidence: float = Field(ge=0.0, le=1.0)


class AgentStep(BaseSchema):
    """Trace entry for one Agent pipeline step."""

    id: str = Field(default_factory=_id)
    agent_name: AgentName
    status: AgentStatus
    input_summary: str
    output_summary: str
    duration_ms: int = Field(ge=0)
    # How many messages an LLM answer was used for. None when the step does not record it.
    llm_answers: int | None = Field(default=None, ge=0)
    created_at: datetime = Field(default_factory=_now)


class QualityIssue(BaseSchema):
    """Report QA issue."""

    id: str = Field(default_factory=_id)
    type: QualityIssueType
    severity: Severity
    message: str = Field(min_length=1)
    evidence_ids: list[str] = Field(default_factory=list)
    section_id: str | None = None
    evidence_id: str | None = None


class ReportSection(BaseSchema):
    """One report section. Body is text, not trusted HTML."""

    heading: str = Field(min_length=1)
    body: str = Field(min_length=1)
    evidence_ids: list[str] = Field(default_factory=list)


class Report(BaseSchema):
    """Final intelligence analysis report."""

    id: str = Field(default_factory=_id)
    title: str = Field(min_length=1)
    sections: list[ReportSection] = Field(default_factory=list)
    evidence_ids: list[str] = Field(default_factory=list)
    quality_issues: list[QualityIssue] = Field(default_factory=list)
    created_at: datetime = Field(default_factory=_now)
