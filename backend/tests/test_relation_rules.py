from __future__ import annotations

from backend.agents.relation_rules import MAX_NUMBERS_TO_PAIR, MAX_RELATIONS, build_relations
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


def _account_and_link_list(pairs: int, source_id: str = "intel-1") -> tuple[list[Entity], list[EvidenceItem]]:
    """一条材料里写了 pairs 个账号和 pairs 个链接。"""
    evidence = _evidence(f"ev-{source_id}", source_id, "一份名单")
    entities = [
        Entity(type=kind, value_masked=f"****{at}", confidence=0.9, evidence_ids=[evidence.id])
        for at in range(pairs)
        for kind in (EntityType.ACCOUNT, EntityType.LINK)
    ]
    return entities, [evidence]


def test_long_list_of_numbers_is_not_paired_up() -> None:
    at_most, over = MAX_NUMBERS_TO_PAIR // 2, MAX_NUMBERS_TO_PAIR // 2 + 1

    assert len(build_relations(*_account_and_link_list(at_most))) == at_most**2
    assert build_relations(*_account_and_link_list(over)) == []


def test_long_list_does_not_hide_relations_of_other_messages() -> None:
    entities, evidence = _account_and_link_list(MAX_NUMBERS_TO_PAIR)
    others, other_evidence = _account_and_link_list(1, "intel-2")

    relations = build_relations([*entities, *others], [*evidence, *other_evidence])

    assert [(item.source_entity_id, item.target_entity_id) for item in relations] == [(others[0].id, others[1].id)]


def test_relations_of_a_whole_batch_are_capped() -> None:
    lists = [_account_and_link_list(MAX_NUMBERS_TO_PAIR // 2, f"intel-{at}") for at in range(40)]
    entities = [item for one, _ in lists for item in one]
    evidence = [item for _, one in lists for item in one]

    assert len(build_relations(entities, evidence)) == MAX_RELATIONS
