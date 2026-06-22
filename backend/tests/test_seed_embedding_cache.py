from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from scripts import seed_embedding_cache


class FakeModel:
    def __init__(self, model_name: str) -> None:
        self.model_name = model_name

    def encode(self, texts: list[str]) -> list[list[float]]:
        return [[float(index), 0.0, 1.0] for index, _ in enumerate(texts, start=1)]


def _write_samples(path: Path) -> None:
    path.write_text(
        json.dumps(
            [
                {
                    "id": "intel-031",
                    "content": "联系 wx_****abc 老师带首单体验",
                    "sourceType": "simulated",
                },
                {
                    "id": "intel-032",
                    "content": "打开 https://safe-pay.example/*** 看资料",
                    "sourceType": "simulated",
                },
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )


def test_seed_embedding_cache_dry_run_does_not_load_model_or_write(
    tmp_path: Path,
    monkeypatch: Any,
) -> None:
    samples_path = tmp_path / "samples.json"
    cache_dir = tmp_path / "cache"
    _write_samples(samples_path)
    monkeypatch.setattr(
        seed_embedding_cache,
        "SentenceTransformer",
        lambda model_name: (_ for _ in ()).throw(AssertionError(model_name)),
    )

    summary = seed_embedding_cache.seed_cache(
        samples_path=samples_path,
        cache_dir=cache_dir,
        dry_run=True,
    )

    assert summary.planned > 0
    assert summary.written == 0
    assert not cache_dir.exists()


def test_seed_embedding_cache_writes_vectors_without_source_text(
    tmp_path: Path,
    monkeypatch: Any,
) -> None:
    samples_path = tmp_path / "samples.json"
    cache_dir = tmp_path / "cache"
    _write_samples(samples_path)
    monkeypatch.setattr(seed_embedding_cache, "SentenceTransformer", FakeModel)

    summary = seed_embedding_cache.seed_cache(
        samples_path=samples_path,
        cache_dir=cache_dir,
        model="fake-model",
    )

    files = sorted(cache_dir.glob("*.json"))
    assert summary.planned == summary.written == len(files)
    assert files
    payload_text = "\n".join(path.read_text(encoding="utf-8") for path in files)
    assert "wx_****abc" not in payload_text
    assert "老师带首单体验" not in payload_text
    assert "safe-pay.example" not in payload_text
    for path in files:
        payload = json.loads(path.read_text(encoding="utf-8"))
        assert payload["model"] == "fake-model"
        assert payload["dim"] == 3
        assert len(payload["embedding"]) == 3
