from __future__ import annotations

from uuid import uuid4

from fastapi import APIRouter, HTTPException

from contracts.enums import SourcePolicy
from contracts.errors import OkResponse
from contracts.models import (
    AgentStep,
    BaseSchema,
    CleanIntel,
    Entity,
    EvidenceItem,
    IntelCluster,
    RawIntelImportRequest,
    RawIntelInternal,
    Relation,
    Report,
    RiskFinding,
)

from backend.agents.cluster_link import merge_duplicate_entities
from backend.graph import initial_graph_state, run_empty_pipeline

router = APIRouter(prefix="/api/analyze")

# 普通文字再长也很快，但遇到 a.a.a. 这样的长串，长度翻倍，用时约变成四倍。一条聊天消息很少到这个长度
MAX_CONTENT_CHARS = 5_000


class AnalysisRunResult(BaseSchema):
    """Day 2 analysis result shape for the import-page integration."""

    clean_intels: list[CleanIntel]
    entities: list[Entity]
    relations: list[Relation] = []
    clusters: list[IntelCluster] = []
    risk_findings: list[RiskFinding]
    evidence_items: list[EvidenceItem]
    agent_steps: list[AgentStep]
    report: Report | None = None


def _source_policy_for(payload: RawIntelImportRequest) -> SourcePolicy:
    # Public imports are untrusted even when callers label the source as
    # authorized/desensitized. Trusted collectors should use an internal path.
    return SourcePolicy.NEEDS_REDACTION


def _to_internal(payload: RawIntelImportRequest) -> RawIntelInternal:
    return RawIntelInternal(
        content=payload.content,
        source_type=payload.source_type,
        source_policy=_source_policy_for(payload),
        created_at=payload.created_at,
    )


@router.post(
    "/run",
    response_model=OkResponse[AnalysisRunResult],
    response_model_by_alias=True,
)
def run_analysis(
    payload: list[RawIntelImportRequest],
) -> OkResponse[AnalysisRunResult]:
    for index, item in enumerate(payload, start=1):
        if len(item.content) > MAX_CONTENT_CHARS:
            raise HTTPException(
                status_code=413,
                detail=f"第 {index} 条材料超过 {MAX_CONTENT_CHARS} 字，请拆成几条再分析",
            )
    raw_intels = [_to_internal(item) for item in payload]
    state = initial_graph_state(run_id=uuid4().hex, raw_intels=raw_intels)
    result = run_empty_pipeline(state)
    # 显示层去重：跨 intel 同 (type, valueMasked) 实体合并为单节点，关系两端重映射。
    # 只改返回给页面的这一份：报告已经按每条材料各自的实体写好了。
    original_entities = result.get("entities", [])
    merged_entities, merged_relations = merge_duplicate_entities(
        original_entities,
        result.get("relations", []),
    )
    return OkResponse(
        data=AnalysisRunResult(
            clean_intels=result.get("clean_intels", []),
            entities=merged_entities,
            relations=merged_relations,
            clusters=result.get("clusters", []),
            risk_findings=result.get("risk_findings", []),
            evidence_items=result.get("evidence_items", []),
            agent_steps=result.get("agent_steps", []),
            report=result.get("report"),
        )
    )
