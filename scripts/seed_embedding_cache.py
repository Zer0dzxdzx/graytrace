from __future__ import annotations

import argparse
import json
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from sentence_transformers import SentenceTransformer

from backend.agents import classify_extract
from backend.agents.cluster_link import (
    DEFAULT_EMBEDDING_MODEL,
    embedding_text_for,
    save_embedding_cache,
)
from backend.core.safety import mask_sensitive_text_with_flags
from contracts.enums import RedactionStatus, SourceType
from contracts.models import CleanIntel

DEFAULT_SAMPLES_PATH = PROJECT_ROOT / "data" / "samples" / "v0" / "v0.json"
DEFAULT_CACHE_DIR = PROJECT_ROOT / "data" / "demo" / "embedding_cache"


@dataclass(frozen=True)
class SeedSummary:
    planned: int
    written: int
    cache_dir: Path
    model: str


def _load_samples(samples_path: Path) -> list[dict[str, Any]]:
    payload = json.loads(samples_path.read_text(encoding="utf-8"))
    if not isinstance(payload, list):
        raise ValueError(f"samples file must contain a JSON array: {samples_path}")
    samples = [item for item in payload if isinstance(item, dict)]
    for index, sample in enumerate(samples):
        if not isinstance(sample.get("content"), str) or not sample["content"]:
            raise ValueError(f"sample at index {index} must include string content")
    return samples


def _clean_intels_from_samples(samples: list[dict[str, Any]]) -> list[CleanIntel]:
    clean_intels: list[CleanIntel] = []
    for index, sample in enumerate(samples):
        raw_id = str(sample.get("id") or f"sample-{index + 1:03d}")
        masked_text, pii_flags = mask_sensitive_text_with_flags(str(sample["content"]))
        clean_intels.append(
            CleanIntel(
                id=raw_id,
                raw_intel_id=raw_id,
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


def _embedding_texts(samples: list[dict[str, Any]]) -> list[str]:
    clean_intels = _clean_intels_from_samples(samples)
    entities, _, evidence_items = classify_extract.run(clean_intels, llm_enabled=False)
    return [embedding_text_for(entity, evidence_items) for entity in entities]


def seed_cache(
    *,
    samples_path: str | Path = DEFAULT_SAMPLES_PATH,
    cache_dir: str | Path = DEFAULT_CACHE_DIR,
    model: str = DEFAULT_EMBEDDING_MODEL,
    dry_run: bool = False,
) -> SeedSummary:
    samples = _load_samples(Path(samples_path))
    texts = _embedding_texts(samples)
    output_dir = Path(cache_dir)
    if dry_run:
        return SeedSummary(
            planned=len(texts),
            written=0,
            cache_dir=output_dir,
            model=model,
        )

    encoder = SentenceTransformer(model)
    vectors = encoder.encode(texts)
    written = 0
    for text, vector in zip(texts, vectors, strict=True):
        save_embedding_cache(
            text,
            output_dir,
            model,
            [float(value) for value in vector],
        )
        written += 1
    return SeedSummary(
        planned=len(texts),
        written=written,
        cache_dir=output_dir,
        model=model,
    )


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Seed offline embedding cache files.")
    parser.add_argument("--samples-path", type=Path, default=DEFAULT_SAMPLES_PATH)
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE_DIR)
    parser.add_argument("--model", default=DEFAULT_EMBEDDING_MODEL)
    parser.add_argument("--dry-run", action="store_true")
    return parser.parse_args()


def main() -> int:
    args = _parse_args()
    summary = seed_cache(
        samples_path=args.samples_path,
        cache_dir=args.cache_dir,
        model=args.model,
        dry_run=args.dry_run,
    )
    print(
        json.dumps(
            {
                "planned": summary.planned,
                "written": summary.written,
                "cacheDir": str(summary.cache_dir),
                "model": summary.model,
            },
            ensure_ascii=False,
            sort_keys=True,
        )
    )
    return 0


def cli() -> int:
    try:
        return main()
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(cli())
