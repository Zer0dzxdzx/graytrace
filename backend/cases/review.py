"""判断怎么算。只有计算，不碰数据库。"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from backend.cases.models import CaseSummary, DecisionRequest, ReviewDecision, TopRisk
from backend.cases.snapshot import Snapshot, severity
from contracts.enums import RiskLevel
from contracts.models import RiskFinding


def apply_decision(decisions: list[ReviewDecision], request: DecisionRequest, at: datetime) -> list[ReviewDecision]:
    """返回新的判断列表，只动这一条。没有变化就原样返回，网络重试不会多记一条。"""
    target = (request.target_type, request.target_id)
    current = next((item for item in decisions if (item.target_type, item.target_id) == target), None)
    if current and (current.decision, current.reason, current.note) == (request.decision, request.reason, request.note):
        return decisions

    others = [item for item in decisions if (item.target_type, item.target_id) != target]
    if request.decision == "withdrawn":
        return others
    decided = ReviewDecision(
        target_type=request.target_type,
        target_id=request.target_id,
        decision=request.decision,
        reason=request.reason,
        note=request.note,
        created_at=at,
    )
    return [*others, decided]


@dataclass(frozen=True)
class _Judged:
    """一条材料：最严重的风险，分析成了没有，和人判了什么。"""

    number: int
    text: str
    risk: RiskFinding | None
    failed: bool
    verdict: str | None


def _verdict(message_id: str, findings: list[RiskFinding], decided: dict[tuple[str, str], str]) -> str | None:
    own = decided.get(("message", message_id))
    if own is not None:
        return own
    # 旧案件是按每条风险判的：这条材料的几条风险判得一致，才算判过
    for verdict in ("approved", "rejected"):
        if findings and all(decided.get(("risk", finding.id)) == verdict for finding in findings):
            return verdict
    return None


def _judged_messages(snapshot: Snapshot, decisions: list[ReviewDecision]) -> list[_Judged]:
    decided = {(item.target_type, item.target_id): item.decision for item in decisions}
    found = snapshot.findings_by_message()
    failed = set(snapshot.failed_intel_ids)
    return [
        _Judged(
            number=number,
            text=message.clean_text_masked,
            risk=next(iter(found[message.id]), None),
            failed=message.id in failed,
            verdict=_verdict(message.id, found[message.id], decided),
        )
        for number, message in enumerate(snapshot.clean_intels, start=1)
    ]


def _top_risk(messages: list[_Judged]) -> TopRisk | None:
    """最该先看的一条。一样严重时取前面的，判成误报的不算。"""
    real = [message for message in messages if message.risk and message.verdict != "rejected"]
    if not real:
        return None
    top = max(real, key=lambda message: severity(message.risk))
    return TopRisk(
        level=top.risk.risk_level,
        risk_type=top.risk.risk_type,
        message_number=top.number,
        quote_masked=top.text,
    )


def summarize(snapshot: Snapshot, decisions: list[ReviewDecision]) -> CaseSummary:
    messages = _judged_messages(snapshot, decisions)
    risky = [message for message in messages if message.risk]
    high = [message for message in risky if message.risk.risk_level == RiskLevel.HIGH]
    # 没发现风险、也还没人看过的。没分析成的另数，不能算没发现风险
    unread = [message for message in messages if not message.risk and message.verdict is None]
    failed_count = sum(message.failed for message in unread)
    return CaseSummary(
        report_id=snapshot.report.id if snapshot.report else None,
        message_count=len(messages),
        suspicious_count=len(risky),
        high_count=len(high),
        open_count=sum(message.verdict is None for message in risky),
        open_high_count=sum(message.verdict is None for message in high),
        unread_count=len(unread) - failed_count,
        failed_count=failed_count,
        missed_count=sum(not message.risk and message.verdict == "approved" for message in messages),
        top_risk=_top_risk(risky),
    )
