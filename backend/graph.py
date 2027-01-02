from __future__ import annotations

import importlib
import logging
import os
import time
from collections import defaultdict
from collections.abc import Callable, Collection
from functools import partial
from pathlib import Path
from typing import Any, TypedDict, TypeVar

from langgraph.graph import END, START, StateGraph

from backend.agents import cluster_link, compliance_clean
from backend.agents.report_generate import (
    BATCH_REPORT_TITLE,
    DETAIL_HEADING_SUFFIX,
    FAILED_NOTE,
    FALLBACK_REPORT_TITLE,
    UNWRITTEN_NOTE,
    rule_note,
)
from backend.core.failures import where_it_broke
from backend.core.safety import mask_sensitive_text
from contracts.enums import AgentName, AgentStatus
from contracts.models import (
    AgentStep,
    CleanIntel,
    Entity,
    EvidenceItem,
    IntelCluster,
    QualityIssue,
    RawIntelInternal,
    Relation,
    Report,
    ReportSection,
    RiskFinding,
)


class PipelineState(TypedDict, total=False):
    """Minimal state passed through the Day 1 empty pipeline."""

    run_id: str
    raw_intel_ids: list[str]
    raw_intels: list[RawIntelInternal]
    clean_intels: list[CleanIntel]
    material_numbers: list[int | None]
    evidence_items: list[EvidenceItem]
    entities: list[Entity]
    relations: list[Relation]
    risk_findings: list[RiskFinding]
    # 分析时出了错、没有结果的材料，写的是清洗后的 id
    failed_intel_ids: list[str]
    clusters: list[IntelCluster]
    report: Report | None
    quality_issues: list[QualityIssue]
    agent_steps: list[AgentStep]
    external_trace_id: str


PIPELINE_ORDER = (
    AgentName.COMPLIANCE_CLEAN,
    AgentName.CLASSIFY_EXTRACT,
    AgentName.CLUSTER_LINK,
    AgentName.REPORT_QA,
)
LOGGER = logging.getLogger(__name__)
_Text = TypeVar("_Text", str, Report)

# Collapse per-source LLM report calls into one when batch size hits this
# threshold. Default 10 keeps ≤9 batches sectioned per source (existing
# narrative UX) and avoids the N× LLM cost on larger batches. Override via
# BATCH_REPORT_SOURCE_SPLIT_LIMIT env var for demo tuning.
_DEFAULT_BATCH_REPORT_SOURCE_SPLIT_LIMIT = 10


def _batch_report_source_split_limit() -> int:
    raw = os.environ.get("BATCH_REPORT_SOURCE_SPLIT_LIMIT", "").strip()
    if not raw:
        return _DEFAULT_BATCH_REPORT_SOURCE_SPLIT_LIMIT
    try:
        value = int(raw)
    except ValueError:
        LOGGER.warning(
            "BATCH_REPORT_SOURCE_SPLIT_LIMIT=%r is not an int; falling back to %d",
            raw,
            _DEFAULT_BATCH_REPORT_SOURCE_SPLIT_LIMIT,
        )
        return _DEFAULT_BATCH_REPORT_SOURCE_SPLIT_LIMIT
    if value < 2:
        LOGGER.warning(
            "BATCH_REPORT_SOURCE_SPLIT_LIMIT=%d < 2 disables per-source split;"
            " falling back to %d",
            value,
            _DEFAULT_BATCH_REPORT_SOURCE_SPLIT_LIMIT,
        )
        return _DEFAULT_BATCH_REPORT_SOURCE_SPLIT_LIMIT
    if value > 1000:
        # Defensive sanity bound — value=10000 silently runs N×1 LLM calls for
        # every batch and burns $$$ before anyone notices. Demo tuning never
        # needs > 1000 (the whole batch report flow tops out around 100 intels).
        LOGGER.warning(
            "BATCH_REPORT_SOURCE_SPLIT_LIMIT=%d unusually large; per-source"
            " split will rarely trigger and N× LLM cost will dominate."
            " Continuing as configured.",
            value,
        )
    return value


PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_EMBEDDING_CACHE_DIR = PROJECT_ROOT / "data" / "demo" / "embedding_cache"


def _llm_cache_dir_from_env() -> str | None:
    return os.environ.get("LLM_CACHE_DIR") or None


def _llm_allow_network_from_env() -> bool:
    """Read LLM_ALLOW_NETWORK env var. Default False (D-007 离线优先)."""
    return os.environ.get("LLM_ALLOW_NETWORK", "").strip().lower() in ("true", "1", "yes", "on")


def _summarize_state(state: PipelineState) -> str:
    raw_count = len(state.get("raw_intels", []))
    raw_id_count = len(state.get("raw_intel_ids", []))
    step_count = len(state.get("agent_steps", []))
    return (
        "empty pipeline state counts: "
        f"rawIntels={raw_count}, rawIntelIds={raw_id_count}, agentSteps={step_count}"
    )


def _append_step(
    state: PipelineState,
    agent_name: AgentName,
    started_at: float,
    output_summary: str = "state passed through without analysis output",
    llm_answers: int | None = None,
    status: AgentStatus = AgentStatus.SUCCESS,
) -> PipelineState:
    duration_ms = int((time.perf_counter() - started_at) * 1000)
    step = AgentStep(
        agent_name=agent_name,
        status=status,
        input_summary=_summarize_state(state),
        output_summary=output_summary,
        duration_ms=max(duration_ms, 0),
        llm_answers=llm_answers,
    )
    next_state: PipelineState = dict(state)
    next_state["agent_steps"] = [*state.get("agent_steps", []), step]
    return next_state


def _pass_through_node(agent_name: AgentName, state: PipelineState) -> PipelineState:
    started_at = time.perf_counter()
    return _append_step(state, agent_name, started_at)


def _compliance_clean_node(state: Any) -> dict[str, Any]:
    started_at = time.perf_counter()
    raw_intels = list(state.get("raw_intels", []))
    clean_intels, stats = compliance_clean.run_with_stats(raw_intels)
    next_state: PipelineState = dict(state)
    next_state["clean_intels"] = clean_intels
    next_state["material_numbers"] = stats.material_numbers
    return _append_step(
        next_state,
        AgentName.COMPLIANCE_CLEAN,
        started_at,
        output_summary=stats.to_output_summary(),
    )


def _classify_extract_node(state: Any) -> dict[str, Any]:
    started_at = time.perf_counter()
    # Keep classify_extract lazy-loaded so graph tests can swap the agent module
    # without importing the concrete implementation at backend.graph import time.
    classify_extract = importlib.import_module("backend.agents.classify_extract")
    clean_intels = list(state.get("clean_intels", []))
    llm_answered: list[str] = []
    failed: list[str] = []
    entities, risk_findings, evidence_items = classify_extract.run(
        clean_intels,
        llm_enabled=True,
        llm_allow_network=_llm_allow_network_from_env(),
        llm_cache_dir=_llm_cache_dir_from_env(),
        llm_model=classify_extract.resolve_llm_model(),
        on_llm_answer=llm_answered.append,
        on_failure=failed.append,
    )

    next_state: PipelineState = dict(state)
    next_state["entities"] = list(entities)
    next_state["risk_findings"] = list(risk_findings)
    next_state["evidence_items"] = list(evidence_items)
    next_state["failed_intel_ids"] = failed
    return _append_step(
        next_state,
        AgentName.CLASSIFY_EXTRACT,
        started_at,
        output_summary=(
            f"entities={len(next_state['entities'])}, "
            f"riskFindings={len(next_state['risk_findings'])}, "
            f"evidenceItems={len(next_state['evidence_items'])}, "
            f"failed={len(failed)}"
        ),
        llm_answers=len(llm_answered),
        # 有一条没分析成就算这一步没做成，页面会提醒结果可能不完整
        status=AgentStatus.FAILED if failed else AgentStatus.SUCCESS,
    )


def _cluster_link_node(state: Any) -> dict[str, Any]:
    started_at = time.perf_counter()
    entities = list(state.get("entities", []))
    evidence_items = list(state.get("evidence_items", []))
    status = AgentStatus.SUCCESS
    try:
        relations, clusters = cluster_link.run(
            entities,
            evidence_items,
            # 向量聚类默认不开：界面上还没有地方看，样例也没用到
            embedding_enabled=False,
            embedding_allow_network=False,
            embedding_cache_dir=DEFAULT_EMBEDDING_CACHE_DIR,
        )
    except Exception as error:
        # 只少了对象之间的连线，判断和证据照样交出去
        LOGGER.error("cluster_link failed: %s", where_it_broke(error))
        relations, clusters, status = [], [], AgentStatus.FAILED

    next_state: PipelineState = dict(state)
    next_state["relations"] = relations
    next_state["clusters"] = clusters
    return _append_step(
        next_state,
        AgentName.CLUSTER_LINK,
        started_at,
        output_summary=f"relations={len(relations)}, clusters={len(clusters)}",
        status=status,
    )


def _evidence_source_map(evidence_items: list[EvidenceItem]) -> dict[str, str]:
    return {item.id: item.source_intel_id for item in evidence_items}


def _unique_ordered(values: list[str]) -> list[str]:
    return list(dict.fromkeys(values))


def _section_id_for_index(index: int) -> str:
    return f"section-{index:03d}"


def _section_index(section_id: str | None) -> int | None:
    if section_id is None or not section_id.startswith("section-"):
        return None
    suffix = section_id.removeprefix("section-")
    if not suffix.isdigit():
        return None
    return int(suffix)


def _with_section_offset(issue: QualityIssue, section_offset: int) -> QualityIssue:
    section_index = _section_index(issue.section_id)
    if section_index is None:
        return issue
    return issue.model_copy(
        update={"section_id": _section_id_for_index(section_offset + section_index)}
    )


def _source_ids_for_evidence_ids(
    evidence_ids: list[str],
    evidence_sources: dict[str, str],
) -> set[str]:
    return {
        evidence_sources[evidence_id]
        for evidence_id in evidence_ids
        if evidence_id in evidence_sources
    }


def _items_for_source(
    *,
    source_ids: set[str],
    entities: list[Entity],
    risk_findings: list[RiskFinding],
    evidence_items: list[EvidenceItem],
) -> tuple[list[Entity], list[RiskFinding], list[EvidenceItem]]:
    evidence_sources = _evidence_source_map(evidence_items)
    source_evidence = [
        evidence
        for evidence in evidence_items
        if evidence.source_intel_id in source_ids
    ]
    source_entities = [
        entity
        for entity in entities
        if _source_ids_for_evidence_ids(entity.evidence_ids, evidence_sources)
        & source_ids
    ]
    source_risks = [
        finding
        for finding in risk_findings
        if _source_ids_for_evidence_ids(
            finding.evidence_ids,
            evidence_sources,
        )
        & source_ids
    ]
    return source_entities, source_risks, source_evidence


def _placeholder_report(body: str, evidence_items: Collection[EvidenceItem] = ()) -> Report:
    """没有结果或没写出来的，照样占一章，不然后面的章节会对错材料。"""
    evidence_ids = [item.id for item in evidence_items]
    return Report(
        title=FALLBACK_REPORT_TITLE,
        sections=[ReportSection(heading="风险摘要", body=body, evidence_ids=evidence_ids)],
        evidence_ids=evidence_ids,
        quality_issues=[],
    )


def _written_or(otherwise: _Text, write: Callable[[], _Text]) -> _Text:
    """写一段说明。出了错只少这一段：记日志，换成 otherwise，判断和证据照样交出去。"""
    try:
        return write()
    except Exception as error:
        LOGGER.error("report_qa failed for one text: %s", where_it_broke(error))
        return otherwise


def _merge_reports(reports: list[Report]) -> Report:
    if not reports:
        return Report(
            title=FALLBACK_REPORT_TITLE,
            sections=[
                ReportSection(
                    heading="风险摘要",
                    body="未生成有效报告。",
                    evidence_ids=[],
                )
            ],
            evidence_ids=[],
            quality_issues=[],
        )
    if len(reports) == 1:
        return reports[0]

    sections: list[ReportSection] = []
    quality_issues: list[QualityIssue] = []
    section_offset = 0
    for report in reports:
        sections.extend(report.sections)
        quality_issues.extend(
            _with_section_offset(issue, section_offset)
            for issue in report.quality_issues
        )
        section_offset += len(report.sections)

    return Report(
        title=BATCH_REPORT_TITLE,
        sections=sections,
        evidence_ids=_unique_ordered(
            [
                evidence_id
                for report in reports
                for evidence_id in report.evidence_ids
            ]
        ),
        quality_issues=quality_issues,
    )


def _group_by_source(
    *,
    entities: list[Entity],
    risk_findings: list[RiskFinding],
    evidence_items: list[EvidenceItem],
) -> dict[str, tuple[list[Entity], list[RiskFinding], list[EvidenceItem]]]:
    """One pass over a large batch, instead of one _items_for_source scan per intel."""
    groups: dict[str, tuple[list[Entity], list[RiskFinding], list[EvidenceItem]]] = (
        defaultdict(lambda: ([], [], []))
    )
    evidence_sources = _evidence_source_map(evidence_items)
    for entity in entities:
        for source_id in _source_ids_for_evidence_ids(entity.evidence_ids, evidence_sources):
            groups[source_id][0].append(entity)
    for finding in risk_findings:
        for source_id in _source_ids_for_evidence_ids(finding.evidence_ids, evidence_sources):
            groups[source_id][1].append(finding)
    for evidence in evidence_items:
        groups[evidence.source_intel_id][2].append(evidence)
    return groups


def _per_source_section(
    *,
    clean_intel: CleanIntel,
    entities: list[Entity],
    risk_findings: list[RiskFinding],
    evidence_items: list[EvidenceItem],
    failed: bool,
) -> ReportSection:
    """Build a per-source 明细 section, always emit one per intel.

    Previously returned None for 0-evidence sources, but that made the section
    count silently diverge from the input intel count (10 intels → 9 明细) and
    confused demo viewers. Now always emit one section per intel; the 0-evidence
    body says plainly that nothing was found, so the absence is visible.
    """
    return ReportSection(
        heading=f"情报 {clean_intel.raw_intel_id}{DETAIL_HEADING_SUFFIX}",
        # 和总述一样再过一遍打码：「留下的账号是 kf_****9vx」这样写，kf_ 就像个没遮的号，整批会存不上
        body=FAILED_NOTE
        if failed
        else mask_sensitive_text(
            _written_or(
                UNWRITTEN_NOTE,
                partial(rule_note, entities, risk_findings, evidence_items, clean_intel),
            )
        ),
        evidence_ids=[item.id for item in evidence_items],
    )


def _expand_collapsed_report(
    report: Report,
    *,
    clean_intels: list[CleanIntel],
    entities: list[Entity],
    risk_findings: list[RiskFinding],
    evidence_items: list[EvidenceItem],
    failed: Collection[str] = (),
) -> Report:
    """Re-shape the single-call report to preserve per-source sectioning.

    The ≥threshold path only invokes report_generate once for cost reasons;
    it returns one 综合 section, written by the LLM or, when the LLM gives
    nothing usable, by rules. To keep parity with the ≤threshold path (one
    section per source), we append a rule-written 明细 section per source.
    """
    # _per_source_section 每条 intel 都返回一个 section，保证 N intels → 1 综合 + N 明细。
    groups = _group_by_source(
        entities=entities,
        risk_findings=risk_findings,
        evidence_items=evidence_items,
    )
    per_source_sections = []
    for clean_intel in clean_intels:
        # 证据的来源可能记成清洗后的 id，也可能记成原始 id；两个 id 相同时只取一次
        own = [groups[item] for item in _unique_ordered([clean_intel.id, clean_intel.raw_intel_id])]
        per_source_sections.append(
            _per_source_section(
                clean_intel=clean_intel,
                entities=[entity for group in own for entity in group[0]],
                risk_findings=[finding for group in own for finding in group[1]],
                evidence_items=[evidence for group in own for evidence in group[2]],
                failed=clean_intel.id in failed,
            )
        )
    # LLM 实际 cited 的 evidence 可能只是输入子集；per-source 明细引用的 evidence
    # 也要 union 进 report.evidence_ids，否则前端渲染引用列表会 miss。
    merged_evidence_ids = _unique_ordered(
        list(report.evidence_ids)
        + [eid for section in per_source_sections for eid in section.evidence_ids]
    )
    sections = [*report.sections, *per_source_sections]
    if failed:
        # 总述只数了有结果的，先说清楚少了几条
        note = f"有 {len(failed)} 条材料没分析成，不在下面的数里，要人工看。"
        sections[0] = sections[0].model_copy(update={"body": note + sections[0].body})
    return report.model_copy(
        update={
            "title": BATCH_REPORT_TITLE,
            "sections": sections,
            "evidence_ids": merged_evidence_ids,
        }
    )


def _report_qa_node(state: Any) -> dict[str, Any]:
    started_at = time.perf_counter()
    # Resolve report_generate via importlib so graph tests can swap the agent
    # module via monkeypatch.setitem(sys.modules, ...) and have run() /
    # resolve_llm_model() picked up here. The title constants imported at the
    # top of this module (FALLBACK_REPORT_TITLE / BATCH_REPORT_TITLE) are
    # captured at import time — that is intentional, since they are content
    # contract strings, not behavior we want tests to swap. Same for rule_note.
    report_generate = importlib.import_module("backend.agents.report_generate")
    entities = list(state.get("entities", []))
    risk_findings = list(state.get("risk_findings", []))
    evidence_items = list(state.get("evidence_items", []))
    clean_intels = list(state.get("clean_intels", []))
    failed = set(state.get("failed_intel_ids", []))
    source_id_groups = [
        {clean_intel.id, clean_intel.raw_intel_id} for clean_intel in clean_intels
    ]
    report_kwargs = {
        "llm_enabled": True,
        "llm_allow_network": _llm_allow_network_from_env(),
        "llm_cache_dir": _llm_cache_dir_from_env(),
        "llm_model": report_generate.resolve_llm_model(),
    }

    def write_report(
        messages: list[CleanIntel],
        entities: list[Entity],
        risk_findings: list[RiskFinding],
        evidence_items: list[EvidenceItem],
    ) -> Report:
        return _written_or(
            _placeholder_report(UNWRITTEN_NOTE, evidence_items),
            partial(
                report_generate.run,
                entities=entities,
                risk_findings=risk_findings,
                evidence_items=evidence_items,
                clean_intels=messages,
                **report_kwargs,
            ),
        )

    if len(source_id_groups) <= 1:
        reports = [write_report(clean_intels, entities, risk_findings, evidence_items)]
    elif len(source_id_groups) >= _batch_report_source_split_limit():
        LOGGER.info(
            "report_qa: collapsing %d sources into single LLM report call",
            len(source_id_groups),
        )
        analyzed = [item for item in clean_intels if item.id not in failed]
        report = write_report(analyzed, entities, risk_findings, evidence_items)
        reports = [
            _expand_collapsed_report(
                report,
                clean_intels=clean_intels,
                entities=entities,
                risk_findings=risk_findings,
                evidence_items=evidence_items,
                failed=failed,
            )
        ]
    else:
        reports = []
        for clean_intel, source_ids in zip(clean_intels, source_id_groups):
            if clean_intel.id in failed:
                reports.append(_placeholder_report(FAILED_NOTE))
                continue
            own = _items_for_source(
                source_ids=source_ids,
                entities=entities,
                risk_findings=risk_findings,
                evidence_items=evidence_items,
            )
            reports.append(write_report([clean_intel], *own))

    next_state: PipelineState = dict(state)
    report = _merge_reports(reports)
    unwritten = sum(section.body.endswith(UNWRITTEN_NOTE) for section in report.sections)
    next_state["report"] = report
    return _append_step(
        next_state,
        AgentName.REPORT_QA,
        started_at,
        output_summary=f"sections={len(report.sections)}, failed={unwritten}",
        status=AgentStatus.FAILED if unwritten else AgentStatus.SUCCESS,
    )


def build_graph() -> Any:
    """Build the Day 1 LangGraph empty pipeline."""
    graph = StateGraph(dict[str, Any])
    graph.add_node(AgentName.COMPLIANCE_CLEAN.value, _compliance_clean_node)
    graph.add_node(AgentName.CLASSIFY_EXTRACT.value, _classify_extract_node)
    graph.add_node(AgentName.CLUSTER_LINK.value, _cluster_link_node)
    graph.add_node(AgentName.REPORT_QA.value, _report_qa_node)
    graph.add_edge(START, AgentName.COMPLIANCE_CLEAN.value)
    graph.add_edge(AgentName.COMPLIANCE_CLEAN.value, AgentName.CLASSIFY_EXTRACT.value)
    graph.add_edge(AgentName.CLASSIFY_EXTRACT.value, AgentName.CLUSTER_LINK.value)
    graph.add_edge(AgentName.CLUSTER_LINK.value, AgentName.REPORT_QA.value)
    graph.add_edge(AgentName.REPORT_QA.value, END)
    return graph.compile()


def initial_graph_state(
    run_id: str,
    raw_intels: list[RawIntelInternal],
) -> PipelineState:
    """Create the initial Day 1 graph state without deriving analysis output."""
    return {
        "run_id": run_id,
        "raw_intel_ids": [item.id for item in raw_intels],
        "raw_intels": list(raw_intels),
        "clean_intels": [],
        "material_numbers": [],
        "evidence_items": [],
        "entities": [],
        "relations": [],
        "risk_findings": [],
        "failed_intel_ids": [],
        "clusters": [],
        "report": None,
        "quality_issues": [],
        "agent_steps": [],
    }


def run_empty_pipeline(initial_state: dict[str, Any] | PipelineState) -> PipelineState:
    """Run the Day 1 LangGraph pass-through pipeline.

    This intentionally avoids real LLM calls and business logic. It proves the
    four-step Agent trace shape that later LangGraph nodes will preserve.
    """
    state: PipelineState = dict(initial_state)
    state["agent_steps"] = list(state.get("agent_steps", []))
    if "raw_intel_ids" in state:
        state["raw_intel_ids"] = list(state["raw_intel_ids"])
    return build_graph().invoke(state)
