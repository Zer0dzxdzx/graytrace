from __future__ import annotations

import logging
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException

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
from backend.agents.compliance_clean import has_visible_text
from backend.api.visitor import visitor_owner
from backend.core.failures import where_it_broke
from backend.core.pseudonym import codes_for_visitor
from backend.graph import initial_graph_state, run_empty_pipeline

LOGGER = logging.getLogger(__name__)
router = APIRouter(prefix="/api/analyze")

# 普通文字再长也很快，但遇到 a.a.a. 这样的长串，长度翻倍，用时约变成四倍。一条聊天消息很少到这个长度
MAX_CONTENT_CHARS = 5_000
MAX_ITEMS = 200
MAX_TOTAL_CHARS = 100_000


class AnalysisRunResult(BaseSchema):
    """Day 2 analysis result shape for the import-page integration."""

    clean_intels: list[CleanIntel]
    # 放进来的第 k 条成了第几条材料，从 1 起。一字不差的合并成一条，写同一个数；
    # 没有能看见的字的不算材料，写 null
    material_numbers: list[int | None]
    # 分析时出了错、没有结果的材料。没有结果不等于没有风险
    failed_intel_ids: list[str] = []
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


def _check_payload(payload: list[RawIntelImportRequest]) -> None:
    if not payload:
        raise HTTPException(status_code=422, detail="还没有材料，先放进至少一条再分析")
    if len(payload) > MAX_ITEMS:
        raise HTTPException(
            status_code=413,
            detail=f"一次最多分析 {MAX_ITEMS} 条材料，现在有 {len(payload)} 条，请分几次",
        )
    for index, item in enumerate(payload, start=1):
        if len(item.content) > MAX_CONTENT_CHARS:
            raise HTTPException(
                status_code=413,
                detail=f"第 {index} 条材料超过 {MAX_CONTENT_CHARS} 字，请拆成几条再分析",
            )
    if sum(len(item.content) for item in payload) > MAX_TOTAL_CHARS:
        raise HTTPException(
            status_code=413,
            detail=f"材料合计超过 {MAX_TOTAL_CHARS // 10_000} 万字，请分几次分析",
        )
    if not any(has_visible_text(item.content) for item in payload):
        raise HTTPException(status_code=422, detail="放进来的材料里没有能看见的字，没法分析")


@router.post(
    "/run",
    response_model=OkResponse[AnalysisRunResult],
    response_model_by_alias=True,
)
def run_analysis(
    payload: list[RawIntelImportRequest],
    owner: str = Depends(visitor_owner),
) -> OkResponse[AnalysisRunResult]:
    _check_payload(payload)
    try:
        return OkResponse(data=_analyze(payload, owner))
    except Exception as error:
        # 自带的日志会把错误信息整个写下来，里面可能有没打码的原文
        LOGGER.error("analyze failed: %s", where_it_broke(error))
        raise HTTPException(status_code=500, detail="分析时出了错，请稍后再试") from None


def _analyze(payload: list[RawIntelImportRequest], owner: str) -> AnalysisRunResult:
    raw_intels = [_to_internal(item) for item in payload]
    state = initial_graph_state(run_id=uuid4().hex, raw_intels=raw_intels)
    with codes_for_visitor(owner):
        result = run_empty_pipeline(state)
    # 显示层去重：跨 intel 同 (type, valueMasked) 实体合并为单节点，关系两端重映射。
    # 只改返回给页面的这一份：报告已经按每条材料各自的实体写好了。
    original_entities = result.get("entities", [])
    merged_entities, merged_relations = merge_duplicate_entities(
        original_entities,
        result.get("relations", []),
    )
    return AnalysisRunResult(
        clean_intels=result.get("clean_intels", []),
        material_numbers=result.get("material_numbers", []),
        failed_intel_ids=result.get("failed_intel_ids", []),
        entities=merged_entities,
        relations=merged_relations,
        clusters=result.get("clusters", []),
        risk_findings=result.get("risk_findings", []),
        evidence_items=result.get("evidence_items", []),
        agent_steps=result.get("agent_steps", []),
        report=result.get("report"),
    )
