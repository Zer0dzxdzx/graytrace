from __future__ import annotations

import hashlib
import json
import re
from collections import defaultdict
from pathlib import Path
from typing import Any

from backend.agents.relation_rules import build_relations
from backend.core.pseudonym import code_in, same_number_keys
from backend.core.safety import ACCOUNT_WORD, ADD_Q_LABEL, CHAT_APP_LABEL
from contracts.enums import ClusterType, EntityType, RelationType
from contracts.models import Entity, EvidenceItem, IntelCluster, Relation

DEFAULT_EMBEDDING_MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
DEFAULT_DBSCAN_EPS = 0.4
DEFAULT_DBSCAN_MIN_SAMPLES = 2
# 去掉这些之后什么都不剩，就是只有 "微信"、"群号" 这类字样加星号
MASK_ONLY_RE = re.compile(
    rf"https?://|{CHAT_APP_LABEL}|{ADD_Q_LABEL}|{ACCOUNT_WORD}|群号|群|[\s:：@_*/-]",
    re.IGNORECASE,
)


def _unique_ordered(values: list[str]) -> list[str]:
    return list(dict.fromkeys(values))


def _evidence_source_map(evidence_items: list[EvidenceItem]) -> dict[str, str]:
    return {item.id: item.source_intel_id for item in evidence_items}


def _is_fully_masked(value: str) -> bool:
    return "*" in value and not MASK_ONLY_RE.sub("", value)


def _dedupe_key_for(entity: Entity, number_keys: dict[str, str]) -> tuple[str, str]:
    if code_in(entity.value_masked):
        # 群号和 QQ 号可能是同一串数字，群单独算
        kind = entity.type if entity.type == EntityType.GROUP else EntityType.ACCOUNT
        return (kind.value, number_keys[entity.value_masked])
    # 整段脱敏的值认不出是谁，不同材料里的两个 **** 不能当成同一个
    if _is_fully_masked(entity.value_masked):
        return (entity.type.value, entity.id)
    if (
        entity.type in {EntityType.ACCOUNT, EntityType.CONTACT}
        and any(character.isalnum() for character in entity.value_masked)
    ):
        return (EntityType.ACCOUNT.value, entity.value_masked)
    return (entity.type.value, entity.value_masked)


def _prefer_dedupe_canonical(current: Entity, candidate: Entity) -> Entity:
    if current.type != EntityType.ACCOUNT and candidate.type == EntityType.ACCOUNT:
        return candidate.model_copy(
            update={"confidence": max(current.confidence, candidate.confidence)}
        )
    if candidate.confidence > current.confidence:
        return current.model_copy(update={"confidence": candidate.confidence})
    return current


def merge_duplicate_entities(
    entities: list[Entity],
    relations: list[Relation],
) -> tuple[list[Entity], list[Relation]]:
    canonical_by_key: dict[tuple[str, str], Entity] = {}
    canonical_order: list[tuple[str, str]] = []
    evidence_ids_by_id: dict[str, list[str]] = defaultdict(list)
    id_map: dict[str, str] = {}
    number_keys = same_number_keys([item.value_masked for item in entities])

    for item in entities:
        key = _dedupe_key_for(item, number_keys)
        if key not in canonical_by_key:
            canonical_by_key[key] = item
            canonical_order.append(key)
            evidence_ids_by_id[item.id].extend(item.evidence_ids)
            id_map[item.id] = item.id
            continue

        canonical = canonical_by_key[key]
        evidence_ids_by_id[canonical.id].extend(item.evidence_ids)
        next_canonical = _prefer_dedupe_canonical(canonical, item)
        if next_canonical.id != canonical.id:
            evidence_ids_by_id[next_canonical.id].extend(
                evidence_ids_by_id.pop(canonical.id, [])
            )
            for original_id, canonical_id in list(id_map.items()):
                if canonical_id == canonical.id:
                    id_map[original_id] = next_canonical.id
        canonical_by_key[key] = next_canonical
        id_map[item.id] = next_canonical.id

    merged_entities = [
        canonical_by_key[key].model_copy(
            update={
                "evidence_ids": _unique_ordered(
                    evidence_ids_by_id[id_map[canonical_by_key[key].id]]
                ),
            }
        )
        for key in canonical_order
    ]

    merged_relation_by_key: dict[tuple[str, str, RelationType], Relation] = {}
    relation_evidence_by_key: dict[tuple[str, str, RelationType], list[str]] = defaultdict(list)
    for item in relations:
        source_entity_id = id_map.get(item.source_entity_id, item.source_entity_id)
        target_entity_id = id_map.get(item.target_entity_id, item.target_entity_id)
        if source_entity_id == target_entity_id:
            continue
        key = (source_entity_id, target_entity_id, item.relation_type)
        relation_evidence_by_key[key].extend(item.evidence_ids)
        if key not in merged_relation_by_key:
            merged_relation_by_key[key] = item.model_copy(
                update={
                    "source_entity_id": source_entity_id,
                    "target_entity_id": target_entity_id,
                }
            )
            continue

        canonical = merged_relation_by_key[key]
        if item.confidence > canonical.confidence:
            merged_relation_by_key[key] = canonical.model_copy(
                update={"confidence": item.confidence}
            )

    merged_relations = [
        item.model_copy(
            update={
                "evidence_ids": _unique_ordered(relation_evidence_by_key[key]),
            }
        )
        for key, item in merged_relation_by_key.items()
    ]
    return merged_entities, merged_relations


def embedding_text_for(entity: Entity, evidence_items: list[EvidenceItem]) -> str:
    evidence_by_id = {item.id: item for item in evidence_items}
    lines = [entity.value_masked]
    lines.extend(
        evidence_by_id[evidence_id].quote_masked
        for evidence_id in entity.evidence_ids
        if evidence_id in evidence_by_id and evidence_by_id[evidence_id].quote_masked
    )
    return "\n".join(lines)


def embedding_cache_key(text: str, embedding_model: str) -> str:
    return hashlib.sha256(f"{embedding_model}\n{text}".encode("utf-8")).hexdigest()


def embedding_cache_path(
    text: str,
    embedding_cache_dir: str | Path,
    embedding_model: str,
) -> Path:
    return Path(embedding_cache_dir) / f"{embedding_cache_key(text, embedding_model)}.json"


def save_embedding_cache(
    text: str,
    embedding_cache_dir: str | Path,
    embedding_model: str,
    embedding: list[float],
) -> Path:
    cache_dir = Path(embedding_cache_dir)
    cache_dir.mkdir(parents=True, exist_ok=True)
    path = embedding_cache_path(text, cache_dir, embedding_model)
    payload = {
        "sha256": embedding_cache_key(text, embedding_model),
        "model": embedding_model,
        "dim": len(embedding),
        "embedding": embedding,
    }
    path.write_text(
        json.dumps(payload, ensure_ascii=False, sort_keys=True),
        encoding="utf-8",
    )
    return path


def load_embedding_cache(
    text: str,
    embedding_cache_dir: str | Path,
    embedding_model: str,
) -> list[float] | None:
    path = embedding_cache_path(text, embedding_cache_dir, embedding_model)
    try:
        payload: Any = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if not isinstance(payload, dict):
        return None
    if payload.get("sha256") != embedding_cache_key(text, embedding_model):
        return None
    if payload.get("model") != embedding_model:
        return None
    embedding = payload.get("embedding")
    dim = payload.get("dim")
    if not isinstance(embedding, list) or not isinstance(dim, int):
        return None
    if len(embedding) != dim:
        return None
    if not all(isinstance(value, int | float) for value in embedding):
        return None
    return [float(value) for value in embedding]


def _compute_embeddings(texts: list[str], embedding_model: str) -> list[list[float]]:
    from sentence_transformers import SentenceTransformer

    model = SentenceTransformer(embedding_model)
    vectors = model.encode(texts)
    return [[float(value) for value in vector] for vector in vectors]


def _cluster_type_for(members: list[Entity]) -> ClusterType:
    counts: dict[EntityType, int] = {}
    for member in members:
        counts[member.type] = counts.get(member.type, 0) + 1
    dominant = max(counts, key=counts.get)
    if dominant in (EntityType.ACCOUNT, EntityType.CONTACT):
        return ClusterType.SAME_ACCOUNT
    if dominant == EntityType.LINK:
        return ClusterType.SIMILAR_LINK
    if dominant == EntityType.SLANG:
        return ClusterType.SIMILAR_SCRIPT
    return ClusterType.SUSPECTED_GANG


def _cluster_summary(members: list[Entity]) -> str:
    member_types = ", ".join(
        f"{entity_type.value}×{count}"
        for entity_type, count in sorted(
            {
                member.type: sum(1 for item in members if item.type == member.type)
                for member in members
            }.items(),
            key=lambda item: item[0].value,
        )
    )
    return f"相似实体簇：{member_types}"


def _cluster_id_for(index: int, members: list[Entity]) -> str:
    fingerprint = "|".join(sorted(member.id for member in members))
    digest = hashlib.sha256(fingerprint.encode("utf-8")).hexdigest()[:12]
    return f"cluster-{index + 1:03d}-{digest}"


def _cluster_member_source_ids(
    members: list[Entity],
    evidence_sources: dict[str, str],
) -> list[str]:
    source_ids: list[str] = []
    for member in members:
        source_ids.extend(
            evidence_sources[evidence_id]
            for evidence_id in member.evidence_ids
            if evidence_id in evidence_sources
        )
    return _unique_ordered(source_ids)


def _build_clusters(
    entities: list[Entity],
    vectors: list[list[float]],
    evidence_items: list[EvidenceItem],
    *,
    eps: float = DEFAULT_DBSCAN_EPS,
    min_samples: int = DEFAULT_DBSCAN_MIN_SAMPLES,
) -> list[IntelCluster]:
    if len(entities) < min_samples:
        return []

    from sklearn.cluster import DBSCAN

    clusters: list[IntelCluster] = []
    evidence_sources = _evidence_source_map(evidence_items)
    for entity_type in sorted({entity.type for entity in entities}, key=lambda item: item.value):
        indexes = [
            index
            for index, entity in enumerate(entities)
            if entity.type == entity_type
        ]
        if len(indexes) < min_samples:
            continue
        labels = DBSCAN(
            eps=eps,
            min_samples=min_samples,
            metric="cosine",
        ).fit_predict([vectors[index] for index in indexes])
        for label in sorted({int(value) for value in labels if int(value) != -1}):
            member_indexes = [
                indexes[index]
                for index, entity_label in enumerate(labels)
                if int(entity_label) == label
            ]
            members = [entities[index] for index in member_indexes]
            member_source_ids = _cluster_member_source_ids(members, evidence_sources)
            if len(members) < min_samples or len(member_source_ids) < 1:
                continue
            clusters.append(
                IntelCluster(
                    id=_cluster_id_for(len(clusters), members),
                    cluster_type=_cluster_type_for(members),
                    member_ids=member_source_ids,
                    summary=_cluster_summary(members),
                    confidence=sum(member.confidence for member in members) / len(members),
                )
            )
    return clusters


def run(
    entities: list[Entity],
    evidence_items: list[EvidenceItem],
    *,
    embedding_enabled: bool = False,
    embedding_allow_network: bool = False,
    embedding_cache_dir: str | Path | None = None,
    embedding_model: str = DEFAULT_EMBEDDING_MODEL,
) -> tuple[list[Relation], list[IntelCluster]]:
    relations = build_relations(entities, evidence_items)
    if not embedding_enabled or not entities:
        return relations, []

    texts = [embedding_text_for(entity, evidence_items) for entity in entities]
    vectors: list[list[float]] = []
    if embedding_cache_dir is not None:
        for text in texts:
            cached = load_embedding_cache(text, embedding_cache_dir, embedding_model)
            if cached is None:
                vectors = []
                break
            vectors.append(cached)

    if not vectors:
        if not embedding_allow_network:
            return relations, []
        vectors = _compute_embeddings(texts, embedding_model)
        if embedding_cache_dir is not None:
            for text, vector in zip(texts, vectors, strict=True):
                save_embedding_cache(text, embedding_cache_dir, embedding_model, vector)

    if len({len(vector) for vector in vectors}) != 1:
        return relations, []
    return relations, _build_clusters(entities, vectors, evidence_items)
