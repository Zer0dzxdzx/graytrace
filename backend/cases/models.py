from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal
from uuid import uuid4

from pydantic import Field

from contracts.models import BaseSchema, PageData


def _id() -> str:
    return uuid4().hex


def _now() -> datetime:
    return datetime.now(timezone.utc)


ReviewTargetType = Literal["entity", "risk", "relation"]
ReviewDecisionValue = Literal["approved", "rejected", "corrected"]
CaseStatus = Literal["new", "in_review", "closed"]


class ReviewDecision(BaseSchema):
    id: str = Field(default_factory=_id)
    target_type: ReviewTargetType
    target_id: str = Field(min_length=1)
    decision: ReviewDecisionValue
    note: str = ""
    corrected_value_masked: str | None = None
    created_at: datetime = Field(default_factory=_now)


class CaseCreateRequest(BaseSchema):
    title: str = Field(min_length=1, max_length=120)
    analysis_snapshot: dict[str, Any]


class CaseReviewUpdateRequest(BaseSchema):
    decisions: list[ReviewDecision]


class AnalysisCase(BaseSchema):
    id: str = Field(default_factory=_id)
    title: str = Field(min_length=1)
    status: CaseStatus = "new"
    analysis_snapshot: dict[str, Any]
    review_decisions: list[ReviewDecision] = Field(default_factory=list)
    created_at: datetime = Field(default_factory=_now)
    updated_at: datetime = Field(default_factory=_now)


class CaseListItem(BaseSchema):
    id: str
    title: str
    status: CaseStatus
    entity_count: int
    risk_count: int
    review_decision_count: int
    created_at: datetime
    updated_at: datetime


CaseListResponse = PageData[CaseListItem]
