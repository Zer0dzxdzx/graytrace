from __future__ import annotations

import json
from pathlib import Path

import pytest

from contracts.enums import ClusterType, EntityType, EvidenceType, RelationType
from contracts.models import Entity, EvidenceItem, Relation

from backend.agents.cluster_link import (
    DEFAULT_DBSCAN_EPS,
    DEFAULT_DBSCAN_MIN_SAMPLES,
    DEFAULT_EMBEDDING_MODEL,
    embedding_cache_key,
    embedding_cache_path,
    embedding_text_for,
    save_embedding_cache,
    merge_duplicate_entities,
    run,
)


def evidence_item(
    evidence_id: str,
    source_intel_id: str,
    quote_masked: str,
) -> EvidenceItem:
    return EvidenceItem(
        id=evidence_id,
        source_intel_id=source_intel_id,
        quote_masked=quote_masked,
        evidence_type=EvidenceType.SOURCE_QUOTE,
        created_at="2026-05-20T10:00:00Z",
    )


def entity(
    entity_id: str,
    entity_type: EntityType,
    value_masked: str,
    confidence: float,
    evidence_ids: list[str],
) -> Entity:
    return Entity(
        id=entity_id,
        type=entity_type,
        value_masked=value_masked,
        confidence=confidence,
        evidence_ids=evidence_ids,
    )


def relation(
    relation_id: str,
    source_entity_id: str,
    target_entity_id: str,
    relation_type: RelationType,
    confidence: float,
    evidence_ids: list[str],
) -> Relation:
    return Relation(
        id=relation_id,
        source_entity_id=source_entity_id,
        target_entity_id=target_entity_id,
        relation_type=relation_type,
        confidence=confidence,
        evidence_ids=evidence_ids,
    )


@pytest.mark.parametrize(
    ("first", "second", "merged"),
    [
        ((EntityType.ACCOUNT, "wx_****kfmt"), (EntityType.ACCOUNT, "微信 ****kfmt"), True),
        ((EntityType.CONTACT, "****mfmt"), (EntityType.ACCOUNT, "微信 ****mfmt"), True),
        ((EntityType.ACCOUNT, "wx_****kfmt"), (EntityType.ACCOUNT, "wx_****kfmx"), False),
        ((EntityType.ACCOUNT, "wx_****"), (EntityType.ACCOUNT, "wx_****"), False),
        ((EntityType.ACCOUNT, "wx_****"), (EntityType.ACCOUNT, "wx_****kfmt"), False),
        ((EntityType.GROUP, "群号 ****kfmt"), (EntityType.ACCOUNT, "QQ ****kfmt"), False),
        ((EntityType.ACCOUNT, "wx_****bcdf"), (EntityType.ACCOUNT, "tg_****bcdf"), False),
    ],
    ids=["写法不同代号相同", "种类叫法不同", "代号不同", "都没有代号", "一个没有代号", "群号和QQ号同一串数字",
         "两个应用的账号"],
)
def test_entities_are_merged_by_code(
    first: tuple[EntityType, str], second: tuple[EntityType, str], merged: bool
) -> None:
    entities = [
        entity(f"entity-{at}", kind, value, 0.9, [f"evidence-{at}"])
        for at, (kind, value) in enumerate((first, second))
    ]
    shown, _relations = merge_duplicate_entities(entities, [])
    assert len(shown) == (1 if merged else 2)
    assert {item for one in shown for item in one.evidence_ids} == {"evidence-0", "evidence-1"}


def test_defaults_define_local_embedding_design() -> None:
    assert (
        DEFAULT_EMBEDDING_MODEL
        == "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
    )
    assert DEFAULT_DBSCAN_EPS == 0.4
    assert DEFAULT_DBSCAN_MIN_SAMPLES == 2


def test_merge_duplicate_entities_collapses_literal_duplicates() -> None:
    first = entity(
        "entity-account-1",
        EntityType.ACCOUNT,
        "wx_****abc",
        0.71,
        ["evidence-1", "evidence-2"],
    )
    duplicate = entity(
        "entity-account-2",
        EntityType.ACCOUNT,
        "wx_****abc",
        0.93,
        ["evidence-2", "evidence-3"],
    )
    # Use a generic masked contact so this test stays focused on same-type literal dedupe.
    distinct = entity(
        "entity-contact-1",
        EntityType.CONTACT,
        "****",
        0.88,
        ["evidence-4"],
    )

    merged_entities, merged_relations = merge_duplicate_entities(
        [first, duplicate, distinct],
        [],
    )

    assert merged_relations == []
    assert [item.id for item in merged_entities] == ["entity-account-1", "entity-contact-1"]
    assert merged_entities[0].confidence == 0.93
    assert merged_entities[0].evidence_ids == ["evidence-1", "evidence-2", "evidence-3"]


def test_merge_duplicate_entities_collapses_account_contact_with_same_value() -> None:
    contact = entity(
        "entity-contact",
        EntityType.CONTACT,
        "wx_****abc",
        0.82,
        ["evidence-contact"],
    )
    account = entity(
        "entity-account",
        EntityType.ACCOUNT,
        "wx_****abc",
        0.91,
        ["evidence-account"],
    )
    group = entity("entity-group", EntityType.GROUP, "群聊", 0.86, ["evidence-group"])
    source_relation = relation(
        "relation-1",
        "entity-contact",
        "entity-group",
        RelationType.LURES_TO,
        0.77,
        ["evidence-contact", "evidence-group"],
    )

    merged_entities, merged_relations = merge_duplicate_entities(
        [contact, account, group],
        [source_relation],
    )

    assert [(item.id, item.type, item.value_masked) for item in merged_entities] == [
        ("entity-account", EntityType.ACCOUNT, "wx_****abc"),
        ("entity-group", EntityType.GROUP, "群聊"),
    ]
    assert merged_entities[0].confidence == 0.91
    assert merged_entities[0].evidence_ids == ["evidence-contact", "evidence-account"]
    assert merged_relations[0].source_entity_id == "entity-account"


def test_merge_duplicate_entities_preserves_highest_confidence_when_account_becomes_canonical() -> None:
    contact = entity(
        "entity-contact",
        EntityType.CONTACT,
        "wx_****abc",
        0.96,
        ["evidence-contact"],
    )
    account = entity(
        "entity-account",
        EntityType.ACCOUNT,
        "wx_****abc",
        0.72,
        ["evidence-account"],
    )

    merged_entities, _ = merge_duplicate_entities([contact, account], [])

    assert [(item.id, item.type) for item in merged_entities] == [
        ("entity-account", EntityType.ACCOUNT),
    ]
    assert merged_entities[0].confidence == 0.96


def test_merge_duplicate_entities_does_not_cross_merge_generic_mask_placeholders() -> None:
    account = entity(
        "entity-account",
        EntityType.ACCOUNT,
        "****",
        0.72,
        ["evidence-account"],
    )
    contact = entity(
        "entity-contact",
        EntityType.CONTACT,
        "****",
        0.96,
        ["evidence-contact"],
    )

    merged_entities, _ = merge_duplicate_entities([account, contact], [])

    assert [(item.id, item.type, item.value_masked) for item in merged_entities] == [
        ("entity-account", EntityType.ACCOUNT, "****"),
        ("entity-contact", EntityType.CONTACT, "****"),
    ]


@pytest.mark.parametrize(
    ("entity_type", "value"),
    [
        (EntityType.CONTACT, "****"),
        (EntityType.LINK, "****"),
        (EntityType.LINK, "https://****"),
        (EntityType.ACCOUNT, "wx_****"),
        (EntityType.ACCOUNT, "微信 ****"),
        (EntityType.ACCOUNT, "QQ：****"),
        (EntityType.GROUP, "群号:****"),
    ],
)
def test_fully_masked_values_of_two_messages_are_never_merged(
    entity_type: EntityType,
    value: str,
) -> None:
    first = entity("entity-1", entity_type, value, 0.72, ["evidence-1"])
    second = entity("entity-2", entity_type, value, 0.72, ["evidence-2"])

    merged_entities, _ = merge_duplicate_entities([first, second], [])

    assert merged_entities == [first, second]


def test_merge_duplicate_entities_remaps_relation_endpoints() -> None:
    first = entity("entity-account-1", EntityType.ACCOUNT, "wx_****abc", 0.7, ["e1"])
    duplicate = entity("entity-account-2", EntityType.ACCOUNT, "wx_****abc", 0.8, ["e2"])
    group = entity("entity-group", EntityType.GROUP, "群聊", 0.9, ["e1"])
    source_relation = relation(
        "relation-1",
        "entity-account-2",
        "entity-group",
        RelationType.LURES_TO,
        0.66,
        ["e2", "e1"],
    )

    _, merged_relations = merge_duplicate_entities(
        [first, duplicate, group],
        [source_relation],
    )

    assert len(merged_relations) == 1
    assert merged_relations[0].source_entity_id == "entity-account-1"
    assert merged_relations[0].target_entity_id == "entity-group"


def test_merge_duplicate_entities_drops_self_loops_after_collapse() -> None:
    first = entity("entity-group-1", EntityType.GROUP, "群聊", 0.7, ["e1"])
    duplicate = entity("entity-group-2", EntityType.GROUP, "群聊", 0.8, ["e2"])
    source_relation = relation(
        "relation-1",
        "entity-group-1",
        "entity-group-2",
        RelationType.LURES_TO,
        0.6,
        ["e1", "e2"],
    )

    _, merged_relations = merge_duplicate_entities(
        [first, duplicate],
        [source_relation],
    )

    assert merged_relations == []


def test_merge_duplicate_entities_merges_duplicate_relations() -> None:
    account = entity("entity-account", EntityType.ACCOUNT, "wx_****abc", 0.8, ["e1"])
    group = entity("entity-group", EntityType.GROUP, "群聊", 0.9, ["e2"])
    first = relation(
        "relation-1",
        "entity-account",
        "entity-group",
        RelationType.LURES_TO,
        0.66,
        ["e1", "e2"],
    )
    duplicate = relation(
        "relation-2",
        "entity-account",
        "entity-group",
        RelationType.LURES_TO,
        0.81,
        ["e2", "e3"],
    )

    _, merged_relations = merge_duplicate_entities([account, group], [first, duplicate])

    assert len(merged_relations) == 1
    assert merged_relations[0].id == "relation-1"
    assert merged_relations[0].confidence == 0.81
    assert merged_relations[0].evidence_ids == ["e1", "e2", "e3"]


def test_run_without_embedding_returns_shared_evidence_relations_and_no_clusters() -> None:
    evidence = evidence_item("evidence-1", "intel-1", "联系 wx_****abc 下载专用 App")
    account = entity(
        "entity-account",
        EntityType.ACCOUNT,
        "wx_****abc",
        0.91,
        [evidence.id],
    )
    tool = entity("entity-tool", EntityType.TOOL, "专用 App", 0.88, [evidence.id])

    relations, clusters = run(
        [account, tool],
        [evidence],
        embedding_enabled=False,
        embedding_allow_network=False,
    )

    assert clusters == []
    assert len(relations) == 1
    assert relations[0].source_entity_id == "entity-account"
    assert relations[0].target_entity_id == "entity-tool"
    assert relations[0].relation_type == RelationType.USES_TOOL
    assert relations[0].confidence == 0.88
    assert relations[0].evidence_ids == ["evidence-1"]


def test_run_with_embedding_disabled_network_falls_back_without_clusters(
    tmp_path: Path,
) -> None:
    evidence = evidence_item("evidence-1", "intel-1", "联系 wx_****abc 进群")
    account = entity(
        "entity-account",
        EntityType.ACCOUNT,
        "wx_****abc",
        0.91,
        [evidence.id],
    )
    group = entity("entity-group", EntityType.GROUP, "群聊", 0.82, [evidence.id])

    relations, clusters = run(
        [account, group],
        [evidence],
        embedding_enabled=True,
        embedding_allow_network=False,
        embedding_cache_dir=tmp_path,
    )

    assert clusters == []
    assert [(item.source_entity_id, item.target_entity_id, item.relation_type) for item in relations] == [
        ("entity-account", "entity-group", RelationType.LURES_TO),
    ]


def test_run_reads_embedding_cache_and_builds_clusters(tmp_path: Path) -> None:
    evidence = evidence_item("evidence-1", "intel-1", "联系 wx_****abc 进群")
    account = entity(
        "entity-account",
        EntityType.ACCOUNT,
        "wx_****abc",
        0.91,
        [evidence.id],
    )
    second_account = entity(
        "entity-account-2",
        EntityType.ACCOUNT,
        "wx_****def",
        0.82,
        [evidence.id],
    )
    link_evidence = evidence_item("evidence-2", "intel-2", "打开 https://safe.example/*** 进群")
    link = entity(
        "entity-link",
        EntityType.LINK,
        "https://safe.example/***",
        0.86,
        [link_evidence.id],
    )
    save_embedding_cache(
        embedding_text_for(account, [evidence, link_evidence]),
        tmp_path,
        DEFAULT_EMBEDDING_MODEL,
        [1.0, 0.0, 0.0],
    )
    save_embedding_cache(
        embedding_text_for(second_account, [evidence, link_evidence]),
        tmp_path,
        DEFAULT_EMBEDDING_MODEL,
        [0.99, 0.01, 0.0],
    )
    save_embedding_cache(
        embedding_text_for(link, [evidence, link_evidence]),
        tmp_path,
        DEFAULT_EMBEDDING_MODEL,
        [0.0, 1.0, 0.0],
    )

    relations, clusters = run(
        [account, second_account, link],
        [evidence, link_evidence],
        embedding_enabled=True,
        embedding_allow_network=False,
        embedding_cache_dir=tmp_path,
    )

    assert len(clusters) == 1
    assert clusters[0].cluster_type == ClusterType.SAME_ACCOUNT
    assert clusters[0].member_ids == ["intel-1"]
    assert clusters[0].confidence == (0.91 + 0.82) / 2
    assert relations == []


def test_run_infers_cluster_type_from_dominant_member_type(tmp_path: Path) -> None:
    evidence = evidence_item("evidence-1", "intel-1", "账号和链接组合")
    account = entity("entity-account", EntityType.ACCOUNT, "wx_****abc", 0.9, [evidence.id])
    first_link = entity("entity-link-1", EntityType.LINK, "https://safe.example/a", 0.9, [evidence.id])
    second_link = entity("entity-link-2", EntityType.LINK, "https://safe.example/b", 0.9, [evidence.id])
    for target in [account, first_link, second_link]:
        save_embedding_cache(
            embedding_text_for(target, [evidence]),
            tmp_path,
            DEFAULT_EMBEDDING_MODEL,
            [1.0, 0.0, 0.0],
        )

    _, clusters = run(
        [account, first_link, second_link],
        [evidence],
        embedding_enabled=True,
        embedding_allow_network=False,
        embedding_cache_dir=tmp_path,
    )

    assert len(clusters) == 1
    assert clusters[0].cluster_type == ClusterType.SIMILAR_LINK
    assert clusters[0].member_ids == ["intel-1"]


def test_run_fallback_relation_rules_match_graph_precedence_for_context_sources() -> None:
    evidence = evidence_item(
        "evidence-1",
        "intel-1",
        "联系 wx_****abc 打开短链，换平台，黑话指向工具，群里提到金额",
    )
    entities = [
        entity("entity-account", EntityType.ACCOUNT, "wx_****abc", 0.91, [evidence.id]),
        entity("entity-link", EntityType.LINK, "https://t.example/***", 0.86, [evidence.id]),
        entity("entity-platform", EntityType.PLATFORM, "外部平台", 0.84, [evidence.id]),
        entity("entity-slang", EntityType.SLANG, "内部话术", 0.78, [evidence.id]),
        entity("entity-tool", EntityType.TOOL, "专用 App", 0.88, [evidence.id]),
        entity("entity-group", EntityType.GROUP, "群聊", 0.82, [evidence.id]),
        entity("entity-amount", EntityType.AMOUNT, "199 元", 0.8, [evidence.id]),
    ]

    relations, clusters = run(
        entities,
        [evidence],
        embedding_enabled=False,
        embedding_allow_network=False,
    )
    relation_pairs = {
        (item.source_entity_id, item.target_entity_id, item.relation_type)
        for item in relations
    }

    assert clusters == []
    assert ("entity-account", "entity-link", RelationType.LURES_TO) in relation_pairs
    assert ("entity-account", "entity-platform", RelationType.LURES_TO) in relation_pairs
    assert ("entity-account", "entity-platform", RelationType.ON_PLATFORM) not in relation_pairs
    assert ("entity-slang", "entity-tool", RelationType.USES_TOOL) in relation_pairs
    assert ("entity-account", "entity-amount", RelationType.TRANSACTS_VIA) in relation_pairs
    assert ("entity-group", "entity-amount", RelationType.TRANSACTS_VIA) in relation_pairs


def test_run_fallback_relation_rules_use_contact_source_precedence() -> None:
    evidence = evidence_item(
        "evidence-1",
        "intel-1",
        "联系 **** 后进群、打开短链，并转到外部平台",
    )
    entities = [
        entity("entity-contact", EntityType.CONTACT, "****", 0.89, [evidence.id]),
        entity("entity-group", EntityType.GROUP, "群聊", 0.82, [evidence.id]),
        entity("entity-link", EntityType.LINK, "https://t.example/***", 0.86, [evidence.id]),
        entity("entity-platform", EntityType.PLATFORM, "外部平台", 0.84, [evidence.id]),
    ]

    relations, clusters = run(
        entities,
        [evidence],
        embedding_enabled=False,
        embedding_allow_network=False,
    )
    relation_pairs = {
        (item.source_entity_id, item.target_entity_id, item.relation_type)
        for item in relations
    }

    assert clusters == []
    assert ("entity-contact", "entity-group", RelationType.LURES_TO) in relation_pairs
    assert ("entity-contact", "entity-link", RelationType.LURES_TO) in relation_pairs
    assert ("entity-contact", "entity-platform", RelationType.LURES_TO) in relation_pairs
    assert ("entity-contact", "entity-platform", RelationType.ON_PLATFORM) not in relation_pairs


def test_embedding_text_for_uses_masked_value_and_ordered_quotes_only() -> None:
    first = evidence_item("evidence-1", "intel-1", "第一条脱敏证据")
    second = evidence_item("evidence-2", "intel-1", "第二条脱敏证据")
    target = entity(
        "entity-account",
        EntityType.ACCOUNT,
        "wx_****abc",
        0.91,
        ["missing", "evidence-2", "evidence-1"],
    )

    text = embedding_text_for(target, [first, second])

    assert text == "wx_****abc\n第二条脱敏证据\n第一条脱敏证据"


def test_embedding_cache_key_is_sha256_hex_and_includes_model_and_text() -> None:
    key = embedding_cache_key("wx_****abc", DEFAULT_EMBEDDING_MODEL)

    assert len(key) == 64
    assert all(character in "0123456789abcdef" for character in key)
    assert key != embedding_cache_key("wx_****def", DEFAULT_EMBEDDING_MODEL)
    assert key != embedding_cache_key("wx_****abc", "other-model")


def test_embedding_cache_path_uses_cache_dir_and_key(tmp_path: Path) -> None:
    text = "wx_****abc"
    expected_key = embedding_cache_key(text, DEFAULT_EMBEDDING_MODEL)

    assert embedding_cache_path(text, tmp_path, DEFAULT_EMBEDDING_MODEL) == (
        tmp_path / f"{expected_key}.json"
    )


def test_save_embedding_cache_does_not_store_source_text(tmp_path: Path) -> None:
    text = "wx_****abc\n脱敏证据"

    path = save_embedding_cache(text, tmp_path, DEFAULT_EMBEDDING_MODEL, [0.1, 0.2, 0.3])

    payload = json.loads(path.read_text(encoding="utf-8"))
    assert payload == {
        "sha256": embedding_cache_key(text, DEFAULT_EMBEDDING_MODEL),
        "model": DEFAULT_EMBEDDING_MODEL,
        "dim": 3,
        "embedding": [0.1, 0.2, 0.3],
    }
    assert text not in path.read_text(encoding="utf-8")
