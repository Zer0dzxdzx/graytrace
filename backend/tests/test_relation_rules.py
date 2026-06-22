from __future__ import annotations

from backend.agents.relation_rules import build_relations
from contracts.enums import EntityType, EvidenceType, RelationType
from contracts.models import Entity, EvidenceItem


def _evidence(id_: str, source_id: str, quote: str) -> EvidenceItem:
    return EvidenceItem(id=id_, source_intel_id=source_id, quote_masked=quote, evidence_type=EvidenceType.SOURCE_QUOTE)


def test_account_lures_to_group_and_transacts_via_amount_in_same_source() -> None:
    ev = _evidence("ev-1", "intel-1", "加 wx_****abc 进体验群，首单 39 元")
    account = Entity(type=EntityType.ACCOUNT, value_masked="wx_****abc", confidence=0.9, evidence_ids=[ev.id])
    group = Entity(type=EntityType.GROUP, value_masked="体验群", confidence=0.8, evidence_ids=[ev.id])
    slang = Entity(type=EntityType.SLANG, value_masked="首单", confidence=0.84, evidence_ids=[ev.id])
    amount = Entity(type=EntityType.AMOUNT, value_masked="39 元", confidence=0.8, evidence_ids=[ev.id])

    relations = build_relations([account, group, slang, amount], [ev])

    assert {(r.source_entity_id, r.target_entity_id, r.relation_type) for r in relations} == {
        (account.id, group.id, RelationType.LURES_TO),
        (account.id, amount.id, RelationType.TRANSACTS_VIA),
        (group.id, amount.id, RelationType.TRANSACTS_VIA),
        (slang.id, amount.id, RelationType.TRANSACTS_VIA),
    }
    assert all(r.evidence_ids == [ev.id] for r in relations)


def test_relation_rules_do_not_link_across_unshared_sources() -> None:
    ev_account = _evidence("ev-account", "intel-1", "联系 wx_****abc")
    ev_group = _evidence("ev-group", "intel-2", "进体验群")
    account = Entity(type=EntityType.ACCOUNT, value_masked="wx_****abc", confidence=0.9, evidence_ids=[ev_account.id])
    group = Entity(type=EntityType.GROUP, value_masked="体验群", confidence=0.8, evidence_ids=[ev_group.id])

    relations = build_relations([account, group], [ev_account, ev_group])

    assert relations == []


def test_group_uses_tool_when_same_source_mentions_internal_app() -> None:
    ev = _evidence("ev-1", "intel-1", "内部 App 下载包已更新，进群后按教程装")
    group = Entity(type=EntityType.GROUP, value_masked="进群", confidence=0.78, evidence_ids=[ev.id])
    tool = Entity(type=EntityType.TOOL, value_masked="内部 App", confidence=0.82, evidence_ids=[ev.id])

    relations = build_relations([group, tool], [ev])

    assert [(r.source_entity_id, r.target_entity_id, r.relation_type) for r in relations] == [
        (group.id, tool.id, RelationType.USES_TOOL)
    ]


def test_slang_context_keeps_existing_uses_tool_behavior() -> None:
    ev = _evidence("ev-1", "intel-1", "群文件提供内部 App 下载包")
    slang = Entity(type=EntityType.SLANG, value_masked="群文件", confidence=0.84, evidence_ids=[ev.id])
    tool = Entity(type=EntityType.TOOL, value_masked="内部 App", confidence=0.82, evidence_ids=[ev.id])

    relations = build_relations([slang, tool], [ev])

    assert [(r.source_entity_id, r.target_entity_id, r.relation_type) for r in relations] == [
        (slang.id, tool.id, RelationType.USES_TOOL)
    ]
