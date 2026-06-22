from __future__ import annotations

import json
from pathlib import Path

from backend.agents import classify_extract
from backend.agents.cluster_link import (
    DEFAULT_EMBEDDING_MODEL,
    embedding_text_for,
    run,
    save_embedding_cache,
)
from backend.core.safety import mask_sensitive_text_with_flags
from contracts.enums import ClusterType, RedactionStatus
from contracts.models import CleanIntel, Entity, EvidenceItem, IntelCluster

PROJECT_ROOT = Path(__file__).resolve().parents[2]
SAMPLES_PATH = PROJECT_ROOT / "data" / "samples" / "v0" / "v0.json"


def _clean_intels_from_samples(samples: list[dict[str, object]]) -> list[CleanIntel]:
    clean_intels: list[CleanIntel] = []
    for sample in samples:
        sample_id = str(sample["id"])
        masked_text, pii_flags = mask_sensitive_text_with_flags(str(sample["content"]))
        clean_intels.append(
            CleanIntel(
                id=sample_id,
                raw_intel_id=sample_id,
                clean_text_masked=masked_text,
                redaction_status=(
                    RedactionStatus.REDACTED
                    if masked_text != sample["content"]
                    else RedactionStatus.NOT_REQUIRED
                ),
                pii_flags=pii_flags,
            )
        )
    return clean_intels


def _covered_hints(
    *,
    samples: list[dict[str, object]],
    clusters: list[IntelCluster],
) -> set[str]:
    hint_by_intel = {
        str(item["id"]): str(item["_goldenLabels"]["expectedClusterHint"])
        for item in samples
        if isinstance(item.get("_goldenLabels"), dict)
        and item["_goldenLabels"].get("expectedClusterHint")
    }

    covered_hints: set[str] = set()
    for cluster in clusters:
        for intel_id in cluster.member_ids:
            if intel_id in hint_by_intel:
                covered_hints.add(hint_by_intel[intel_id])
    return covered_hints


def _seed_deterministic_day9_cache(
    *,
    cache_dir: Path,
    samples: list[dict[str, object]],
    entities: list[Entity],
    evidence_items: list[EvidenceItem],
) -> None:
    hint_by_intel = {
        str(item["id"]): str(item["_goldenLabels"]["expectedClusterHint"])
        for item in samples
        if isinstance(item.get("_goldenLabels"), dict)
        and item["_goldenLabels"].get("expectedClusterHint")
    }
    intel_by_evidence = {item.id: item.source_intel_id for item in evidence_items}
    vectors_by_hint = {
        "相似话术族:老师带首单体验": [1.0, 0.0, 0.0, 0.0],
        "同账号链族:wx_chain37跨情报复用": [0.0, 1.0, 0.0, 0.0],
        "相似链接族:safe-pay.example路径模式": [0.0, 0.0, 1.0, 0.0],
    }
    vector_index = 0
    for entity in entities:
        source_ids = {
            intel_by_evidence[evidence_id]
            for evidence_id in entity.evidence_ids
            if evidence_id in intel_by_evidence
        }
        hints = {hint_by_intel[source_id] for source_id in source_ids if source_id in hint_by_intel}
        vector = [0.0, 0.0, 0.0, 1.0 + vector_index]
        for hint, hint_vector in vectors_by_hint.items():
            if hint in hints:
                if hint.startswith("相似话术族") and entity.type.value != "slang":
                    continue
                if hint.startswith("同账号链族") and entity.type.value != "account":
                    continue
                vector = hint_vector
                break
        save_embedding_cache(
            embedding_text_for(entity, evidence_items),
            cache_dir,
            DEFAULT_EMBEDDING_MODEL,
            vector,
        )
        vector_index += 1


def test_day9_cluster_hint_coverage_from_embedding_cache(tmp_path: Path) -> None:
    samples = json.loads(SAMPLES_PATH.read_text(encoding="utf-8"))
    entities, _, evidence_items = classify_extract.run(
        _clean_intels_from_samples(samples),
        llm_enabled=False,
    )
    _seed_deterministic_day9_cache(
        cache_dir=tmp_path,
        samples=samples,
        entities=entities,
        evidence_items=evidence_items,
    )

    _, clusters = run(
        entities,
        evidence_items,
        embedding_enabled=True,
        embedding_allow_network=False,
        embedding_cache_dir=tmp_path,
        embedding_model=DEFAULT_EMBEDDING_MODEL,
    )

    required_hints = {
        "相似话术族:老师带首单体验",
        "同账号链族:wx_chain37跨情报复用",
        "相似链接族:safe-pay.example路径模式",
    }
    covered_hints = _covered_hints(
        samples=samples,
        clusters=clusters,
    )

    assert len(clusters) >= 2
    assert {cluster.cluster_type for cluster in clusters} >= {
        ClusterType.SIMILAR_SCRIPT,
        ClusterType.SAME_ACCOUNT,
    }
    assert len(covered_hints & required_hints) >= 2
