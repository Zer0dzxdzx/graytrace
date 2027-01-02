from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Iterator
from itertools import islice

from contracts.enums import EntityType, RelationType
from contracts.models import Entity, EvidenceItem, Relation


RELATION_TYPE_BY_TARGET = {
    EntityType.GROUP: RelationType.LURES_TO,
    EntityType.LINK: RelationType.LURES_TO,
    EntityType.PLATFORM: RelationType.ON_PLATFORM,
    EntityType.TOOL: RelationType.USES_TOOL,
    EntityType.AMOUNT: RelationType.TRANSACTS_VIA,
}
RELATION_SOURCE_TYPES = {EntityType.ACCOUNT, EntityType.CONTACT}
RELATION_CONTEXT_SOURCE_TYPES = {EntityType.GROUP, EntityType.LINK, EntityType.SLANG}
CHANNEL_TYPES = {EntityType.GROUP, EntityType.LINK, EntityType.PLATFORM}
RELATION_TARGET_TYPES = CHANNEL_TYPES | {EntityType.AMOUNT, EntityType.TOOL}
NUMBER_TYPES = {EntityType.ACCOUNT, EntityType.CONTACT, EntityType.GROUP, EntityType.LINK}
# 一条材料里写了这么多号，是一份名单，两两相连没有意义。不设上限的话，几千个号会连出几十万条
MAX_NUMBERS_TO_PAIR = 30
# 一批材料最多连这么多条，再多图上也看不清
MAX_RELATIONS = 5_000


def build_relations(entities: list[Entity], evidence_items: list[EvidenceItem]) -> list[Relation]:
    return list(islice(_relations(entities, evidence_items), MAX_RELATIONS))


def _relations(entities: list[Entity], evidence_items: list[EvidenceItem]) -> Iterator[Relation]:
    evidence_sources = {item.id: item.source_intel_id for item in evidence_items}
    evidence_order = {item.id: (item.source_intel_id, at) for at, item in enumerate(evidence_items)}
    source_ids = [_source_ids(entity, evidence_sources) for entity in entities]
    numbers = Counter(
        source_id
        for entity, own_source_ids in zip(entities, source_ids)
        if entity.type in NUMBER_TYPES
        for source_id in own_source_ids
    )
    # 只和同一条材料里的比。一批材料有几千个号时，两两都比要几十秒
    targets_by_source: dict[str, list[int]] = defaultdict(list)
    for at, entity in enumerate(entities):
        if entity.type in RELATION_TARGET_TYPES:
            for source_id in source_ids[at]:
                if numbers[source_id] <= MAX_NUMBERS_TO_PAIR:
                    targets_by_source[source_id].append(at)

    seen: set[tuple[str, str, RelationType]] = set()
    for source, own_source_ids in zip(entities, source_ids):
        for at in sorted({at for item in own_source_ids for at in targets_by_source[item]}):
            target = entities[at]
            relation_type = _relation_type(source, target)
            if source.id == target.id or relation_type is None:
                continue
            key = (source.id, target.id, relation_type)
            if key in seen:
                continue
            seen.add(key)
            shared_source_ids = own_source_ids & source_ids[at]
            evidence_ids = {
                evidence_id
                for evidence_id in (*source.evidence_ids, *target.evidence_ids)
                if evidence_sources.get(evidence_id) in shared_source_ids
            }
            yield Relation(
                source_entity_id=source.id,
                target_entity_id=target.id,
                relation_type=relation_type,
                confidence=min(source.confidence, target.confidence),
                evidence_ids=sorted(evidence_ids, key=evidence_order.__getitem__),
            )


def _source_ids(entity: Entity, evidence_sources: dict[str, str]) -> set[str]:
    return {evidence_sources[evidence_id] for evidence_id in entity.evidence_ids if evidence_id in evidence_sources}


def _relation_type(source: Entity, target: Entity) -> RelationType | None:
    if source.type in RELATION_SOURCE_TYPES and target.type in CHANNEL_TYPES:
        return RelationType.LURES_TO
    if source.type in RELATION_SOURCE_TYPES | RELATION_CONTEXT_SOURCE_TYPES and target.type == EntityType.AMOUNT:
        return RelationType.TRANSACTS_VIA
    if source.type in RELATION_SOURCE_TYPES | RELATION_CONTEXT_SOURCE_TYPES and target.type == EntityType.TOOL:
        return RelationType.USES_TOOL
    if source.type in RELATION_SOURCE_TYPES | RELATION_CONTEXT_SOURCE_TYPES and target.type == EntityType.PLATFORM:
        return RelationType.ON_PLATFORM
    return None
