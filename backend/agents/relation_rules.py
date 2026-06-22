from __future__ import annotations

from collections import defaultdict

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


def build_relations(entities: list[Entity], evidence_items: list[EvidenceItem]) -> list[Relation]:
    evidence_sources = {item.id: item.source_intel_id for item in evidence_items}
    source_to_evidence_ids: dict[str, list[str]] = defaultdict(list)
    for item in evidence_items:
        source_to_evidence_ids[item.source_intel_id].append(item.id)

    relations: list[Relation] = []
    seen: set[tuple[str, str, RelationType]] = set()
    for source in entities:
        for target in entities:
            if source.id == target.id:
                continue
            shared_source_ids = _source_ids(source, evidence_sources) & _source_ids(target, evidence_sources)
            if not shared_source_ids:
                continue
            relation_type = _relation_type(source, target)
            if relation_type is None:
                continue
            key = (source.id, target.id, relation_type)
            if key in seen:
                continue
            seen.add(key)
            entity_evidence_ids = set(source.evidence_ids) | set(target.evidence_ids)
            evidence_ids = [
                evidence_id
                for source_id in sorted(shared_source_ids)
                for evidence_id in source_to_evidence_ids[source_id]
                if evidence_id in entity_evidence_ids
            ]
            if not evidence_ids:
                continue
            relations.append(
                Relation(
                    source_entity_id=source.id,
                    target_entity_id=target.id,
                    relation_type=relation_type,
                    confidence=min(source.confidence, target.confidence),
                    evidence_ids=list(dict.fromkeys(evidence_ids)),
                )
            )
    return relations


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
