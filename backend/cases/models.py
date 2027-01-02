from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import uuid4

from pydantic import Field, StringConstraints, model_validator

from contracts.enums import RiskLevel
from contracts.models import BaseSchema, PageData

# risk 和 relation 只在旧案件里有，现在只判整条材料和对象
ReviewTargetType = Literal["message", "entity", "risk", "relation"]
FalseAlarmReason = Literal["normal", "evidence", "slang", "other"]
CaseStatus = Literal["new", "in_review", "closed"]
CaseAction = Literal["created", "decided", "withdrawn", "closed", "reopened", "renamed"]
CaseTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class ReviewDecision(BaseSchema):
    """现在有效的一条判断。corrected 和 correctedValueMasked 只在旧案件里有。"""

    id: str = Field(default_factory=lambda: uuid4().hex)
    target_type: ReviewTargetType
    target_id: str
    decision: Literal["approved", "rejected", "corrected"]
    reason: FalseAlarmReason | None = None
    note: str = ""
    corrected_value_masked: str | None = None
    created_at: datetime


class CaseEvent(BaseSchema):
    """做过的一步，只增不改。改名时 note 是新标题。"""

    seq: int
    at: datetime
    action: CaseAction
    target_type: ReviewTargetType | None = None
    target_id: str | None = None
    decision: Literal["approved", "rejected"] | None = None
    reason: FalseAlarmReason | None = None
    note: str | None = None


class CaseProgress(BaseSchema):
    id: str
    title: str
    status: CaseStatus
    review_decisions: list[ReviewDecision]
    events: list[CaseEvent]
    created_at: datetime
    updated_at: datetime
    closed_at: datetime | None


class AnalysisCase(CaseProgress):
    analysis_snapshot: dict[str, Any]


class TopRisk(BaseSchema):
    level: RiskLevel
    risk_type: str
    message_number: int
    quote_masked: str


class CaseSummary(BaseSchema):
    """列表上的数字。写入时算好存成列，列表不用读快照。"""

    report_id: str | None = None
    message_count: int = 0
    suspicious_count: int = 0
    high_count: int = 0
    open_count: int = 0
    open_high_count: int = 0
    unread_count: int = 0
    failed_count: int = 0
    # 系统没判出风险，人看过以后标成有问题的
    missed_count: int = 0
    top_risk: TopRisk | None = None


class CaseListItem(CaseSummary):
    id: str
    title: str
    status: CaseStatus
    created_at: datetime
    updated_at: datetime
    closed_at: datetime | None


CaseListResponse = PageData[CaseListItem]


class CaseCreateRequest(BaseSchema):
    title: CaseTitle
    analysis_snapshot: dict[str, Any]


class CaseRenameRequest(BaseSchema):
    title: CaseTitle


class DecisionRequest(BaseSchema):
    target_type: Literal["message", "entity"]
    target_id: str = Field(min_length=1)
    decision: Literal["approved", "rejected", "withdrawn"]
    reason: FalseAlarmReason | None = None
    note: str = Field(default="", max_length=200)

    @model_validator(mode="after")
    def reason_needs_rejected(self) -> DecisionRequest:
        if self.reason is not None and self.decision != "rejected":
            raise ValueError("只有标成误报才写原因")
        return self


class CaseDeleted(BaseSchema):
    deleted: Literal[True] = True
