from __future__ import annotations

import json
import re
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
V0_DIR = PROJECT_ROOT / "data" / "samples" / "v0"
V0_AGGREGATE = V0_DIR / "v0.json"
MULTISOURCE_DIR = PROJECT_ROOT / "data" / "samples" / "v0_multisource"
LEXICON_PATH = PROJECT_ROOT / "data" / "lexicon" / "jargon_v0.json"

ALLOWED_SOURCE_PLATFORMS = {
    "tieba",
    "x_twitter",
    "telegram",
    "douyin_comment",
    "xianyu",
    "zhuanzhuan",
    "xiaohongshu",
    "bilibili",
}

EXPECTED_V0_SAMPLE_COUNT = 65

EXPECTED_V0_PLATFORM_BACKFILLS = {
    "intel-014": "telegram",
    "intel-027": "telegram",
    "intel-039": "telegram",
    "intel-040": "telegram",
    "intel-041": "telegram",
    "intel-042": "telegram",
    "intel-050": "telegram",
    "intel-064": "douyin_comment",
}

ALLOWED_LEXICON_SOURCES = {
    "威胁猎人公众号公开文章归纳",
    "公开资料归纳 + 团队脱敏改写",
    "团队自造脱敏样例",
}

ALLOWED_THREAT_HUNTER_REFS = {
    "威胁猎人《在线视频流量欺诈黑灰产研究报告》",
    "威胁猎人《黑话词典2.0：打击欺诈行为，快速了解黑灰产黑话（业务欺诈篇）》",
}

BAD_SAMPLE_PATTERNS = [
    re.compile(r"@\w+"),
    re.compile(r"sk-[A-Za-z0-9]"),
    re.compile(r"t\.me/", re.IGNORECASE),
    re.compile(r"(?<!\*)1[3-9]\d{9}(?!\*)"),
    re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"),
    re.compile(r"https?://(?!example\.com|example\.org|example\.net)", re.IGNORECASE),
]


def _load_json(path: Path) -> object:
    return json.loads(path.read_text(encoding="utf-8"))


def _metadata_platform(sample: dict[str, object]) -> str | None:
    metadata = sample.get("metadata")
    if not isinstance(metadata, dict):
        return None
    platform = metadata.get("sourcePlatform")
    return platform if isinstance(platform, str) else None


def _v0_file_sample_ids() -> set[str]:
    ids: set[str] = set()
    for path in V0_DIR.glob("intel-*.json"):
        payload = _load_json(path)
        assert isinstance(payload, dict)
        ids.add(str(payload["id"]))
    return ids


def test_multisource_samples_are_isolated_from_v0_aggregate() -> None:
    multisource_samples = [
        _load_json(path)
        for path in sorted(MULTISOURCE_DIR.glob("intel-*.json"))
    ]
    assert len(multisource_samples) >= 5

    aggregate = _load_json(V0_AGGREGATE)
    assert isinstance(aggregate, list)
    aggregate_ids = {str(item.get("id")) for item in aggregate if isinstance(item, dict)}

    assert len(aggregate) == EXPECTED_V0_SAMPLE_COUNT
    assert aggregate_ids == _v0_file_sample_ids()

    for sample in multisource_samples:
        assert isinstance(sample, dict)
        sample_id = str(sample.get("id"))
        assert sample_id not in aggregate_ids


def test_multisource_samples_have_complete_platform_metadata() -> None:
    multisource_paths = sorted(MULTISOURCE_DIR.glob("intel-*.json"))
    assert len(multisource_paths) >= 5

    for path in multisource_paths:
        sample = _load_json(path)
        assert isinstance(sample, dict)
        metadata = sample.get("metadata")
        assert isinstance(metadata, dict), f"{path.name} missing metadata"
        assert metadata.get("sourcePlatform") in ALLOWED_SOURCE_PLATFORMS
        assert isinstance(metadata.get("sourceChannel"), str) and metadata["sourceChannel"]
        assert isinstance(metadata.get("sourceNote"), str) and metadata["sourceNote"]


def test_source_platform_values_are_whitelisted_and_cover_five_platforms() -> None:
    samples: list[dict[str, object]] = []
    for path in sorted(V0_DIR.glob("intel-*.json")):
        payload = _load_json(path)
        assert isinstance(payload, dict)
        samples.append(payload)
    for path in sorted(MULTISOURCE_DIR.glob("intel-*.json")):
        payload = _load_json(path)
        assert isinstance(payload, dict)
        samples.append(payload)

    platforms = {
        platform
        for sample in samples
        if (platform := _metadata_platform(sample)) is not None
    }

    assert platforms <= ALLOWED_SOURCE_PLATFORMS
    assert len(platforms) >= 5


def test_existing_v0_platform_metadata_is_synced_to_aggregate() -> None:
    aggregate = _load_json(V0_AGGREGATE)
    assert isinstance(aggregate, list)
    aggregate_by_id = {str(item["id"]): item for item in aggregate if isinstance(item, dict)}

    for sample_id, expected_platform in EXPECTED_V0_PLATFORM_BACKFILLS.items():
        file_sample = _load_json(V0_DIR / f"{sample_id}.json")
        assert isinstance(file_sample, dict)
        aggregate_sample = aggregate_by_id[sample_id]

        assert _metadata_platform(file_sample) == expected_platform
        assert _metadata_platform(aggregate_sample) == expected_platform


def test_lexicon_entries_have_defensible_sources() -> None:
    payload = _load_json(LEXICON_PATH)
    assert isinstance(payload, list)
    assert payload

    for entry in payload:
        assert isinstance(entry, dict)
        source = entry.get("source")
        assert isinstance(source, str) and source.strip()
        assert source in ALLOWED_LEXICON_SOURCES
        if source == "威胁猎人公众号公开文章归纳":
            source_ref = entry.get("sourceRef")
            assert isinstance(source_ref, str) and source_ref.strip()
            assert source_ref in ALLOWED_THREAT_HUNTER_REFS


def test_multisource_samples_do_not_expose_reusable_pii_or_links() -> None:
    for path in sorted(MULTISOURCE_DIR.glob("intel-*.json")):
        sample = _load_json(path)
        assert isinstance(sample, dict)
        content = str(sample.get("content", ""))
        for pattern in BAD_SAMPLE_PATTERNS:
            assert not pattern.search(content), f"{path.name} matched {pattern.pattern}"
