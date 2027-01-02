"""案件里存的分析结果：能不能存，里面有什么。"""

from __future__ import annotations

import json
import re
from collections.abc import Iterator
from datetime import datetime
from typing import Annotated, Any, TypeVar

from pydantic import BeforeValidator, ConfigDict, StringConstraints, ValidationError

from backend.cases.errors import CaseTooLarge, InvalidCase
from backend.core.safety import contains_unmasked_sensitive_value, mask_sensitive_text
from contracts.enums import RiskLevel
from contracts.models import (
    AgentStep,
    BaseSchema,
    CleanIntel,
    Entity,
    EvidenceItem,
    IntelCluster,
    Relation,
    Report,
    RiskFinding,
)

# 一次最多分析 200 条，条条都有账号、电话和链接时，结果将近 2 MB
MAX_SNAPSHOT_BYTES = 3 * 1024 * 1024
_LEVELS = [RiskLevel.LOW, RiskLevel.MEDIUM, RiskLevel.HIGH]
_Kind = TypeVar("_Kind", bound="Snapshot")


def _written_as_time(value: object) -> object:
    """光是一串数字也会被当成时间戳，手机号就混进来了，所以先看写法。"""
    if not (isinstance(value, str) and re.match(r"\d{4}-\d{2}-\d{2}T", value)):
        raise ValueError("要写成 2026-06-04T08:00:00Z 这样")
    return value


_MessageTime = Annotated[datetime, BeforeValidator(_written_as_time)]
_MessageOrigin = Annotated[str, StringConstraints(min_length=1, max_length=120)]


class Snapshot(BaseSchema):
    """每一项都要符合接口契约。最外层多出来的字段不看：旧快照里可能还有。"""

    model_config = ConfigDict(extra="ignore")

    clean_intels: list[CleanIntel]
    entities: list[Entity]
    relations: list[Relation]
    risk_findings: list[RiskFinding]
    evidence_items: list[EvidenceItem]
    agent_steps: list[AgentStep]
    report: Report | None = None
    # 没分析成的材料，见 backend/api/analyze.py。旧快照里没有
    failed_intel_ids: list[str] = []

    def has_target(self, target_type: str, target_id: str) -> bool:
        items = self.clean_intels if target_type == "message" else self.entities
        return any(item.id == target_id for item in items)

    def findings_by_message(self) -> dict[str, list[RiskFinding]]:
        """每条材料的风险结论，最严重的在前。没有结论的材料也在里面，是空列表。"""
        message_of = {m.raw_intel_id: m.id for m in self.clean_intels} | {m.id: m.id for m in self.clean_intels}
        source_of = {e.id: message_of.get(e.source_intel_id) for e in self.evidence_items}
        found: dict[str, list[RiskFinding]] = {m.id: [] for m in self.clean_intels}
        for finding in sorted(self.risk_findings, key=severity, reverse=True):
            for message_id in {source_of.get(evidence_id) for evidence_id in finding.evidence_ids}:
                if message_id is not None:
                    found[message_id].append(finding)
        return found


class NewSnapshot(Snapshot):
    """要存的：多一个字段都不收，能写字的地方都查一遍有没有打码。"""

    model_config = ConfigDict(extra="forbid")

    clusters: list[IntelCluster] = []
    # 页面加的两项，和材料一一对应，不知道的是 null：什么时候发的、回原系统怎么找
    message_times: list[_MessageTime | None] = []
    message_origins: list[_MessageOrigin | None] = []
    # 放进来的第 k 条成了第几条材料，见 backend/api/analyze.py
    material_numbers: list[int | None] = []

    def has_matching_notes(self) -> bool:
        """时间和来源按位置对材料，少一项就会全部错位。编号和没分析成的也要对得上这里的材料。"""
        count = len(self.clean_intels)
        return (
            all(len(notes) in (0, count) for notes in (self.message_times, self.message_origins))
            and (not self.material_numbers or set(self.material_numbers) - {None} == set(range(1, count + 1)))
            and set(self.failed_intel_ids) <= {message.id for message in self.clean_intels}
        )

    def shown_texts(self) -> Iterator[str]:
        """能写字的地方。编号不在里面：随机编号里可能碰巧有一段像手机号。"""
        for message in self.clean_intels:
            yield message.clean_text_masked
            yield from message.pii_flags
        yield from (entity.value_masked for entity in self.entities)
        yield from (evidence.quote_masked for evidence in self.evidence_items)
        yield from (cluster.summary for cluster in self.clusters)
        yield from (origin for origin in self.message_origins if origin is not None)
        for step in self.agent_steps:
            yield step.input_summary
            yield step.output_summary
        if self.report is not None:
            yield from self._report_texts(self.report)

    def _report_texts(self, report: Report) -> Iterator[str]:
        yield report.title
        yield from (issue.message for issue in report.quality_issues)
        # 逐条明细的标题是「情报 <编号> 明细」
        ids = {id_ for message in self.clean_intels for id_ in (message.id, message.raw_intel_id)}
        for section in report.sections:
            yield " ".join(word for word in section.heading.split(" ") if word not in ids)
            yield section.body


def severity(finding: RiskFinding) -> tuple[int, float]:
    return _LEVELS.index(finding.risk_level), finding.confidence


def read_snapshot(text: str) -> Snapshot:
    return _read(Snapshot, text)


def _with_masked_origins(data: dict[str, Any]) -> dict[str, Any]:
    """来源是人写的，和案件名一样，里面有号码就打码，不为它退回整个案件。"""
    origins = data.get("messageOrigins")
    if not isinstance(origins, list):
        return data
    masked = [mask_sensitive_text(origin) if isinstance(origin, str) else origin for origin in origins]
    return {**data, "messageOrigins": masked}


def check_snapshot(data: dict[str, Any]) -> tuple[Snapshot, str]:
    """能存才返回：读好的快照，和写进库里的文字。"""
    try:
        text = json.dumps(_with_masked_origins(data), ensure_ascii=False, sort_keys=True, allow_nan=False)
        size = len(text.encode("utf-8"))
    except ValueError as exc:
        raise InvalidCase("分析结果里有存不了的字符") from exc
    if size > MAX_SNAPSHOT_BYTES:
        raise CaseTooLarge(f"分析结果超过 {MAX_SNAPSHOT_BYTES // 1024**2} MB，请少放几条材料再分析")
    snapshot = _read(NewSnapshot, text)
    if not snapshot.has_matching_notes():
        raise InvalidCase("材料的时间、来源或编号和材料条数对不上，没有保存")
    if any(contains_unmasked_sensitive_value(shown) for shown in snapshot.shown_texts()):
        raise InvalidCase("分析结果里还有没打码的号码或网址，没有保存")
    return snapshot, text


def _read(kind: type[_Kind], text: str) -> _Kind:
    try:
        return kind.model_validate_json(text)
    except ValidationError as exc:
        where = ".".join(str(part) for part in exc.errors()[0]["loc"])
        raise InvalidCase(f"分析结果的格式不对：{where}") from exc
