from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from backend.lexicon import candidates, review


@pytest.fixture
def lexicon_paths(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> dict[str, Path]:
    pending = tmp_path / "_pending.json"
    rejected = tmp_path / "_rejected.json"
    version = tmp_path / "_version.json"
    main = tmp_path / "jargon_v0.json"
    main.write_text(
        json.dumps(
            [
                {"word": "进群", "aliases": ["拉群"]},
                {"word": "纯C源", "aliases": []},
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    version.write_text(json.dumps({"version": "v1"}), encoding="utf-8")
    pending.write_text(
        json.dumps(
            [
                {
                    "slang": "资料群",
                    "frequency": 3,
                    "source_intels": ["intel-1"],
                    "contexts": ["...资料群..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                },
                {
                    "slang": "专人带",
                    "frequency": 2,
                    "source_intels": ["intel-2"],
                    "contexts": ["...专人带..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                },
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(candidates, "PENDING_PATH", pending)
    monkeypatch.setattr(candidates, "VERSION_PATH", version)
    monkeypatch.setattr(candidates, "MAIN_LEXICON_PATH", main)
    monkeypatch.setattr(review, "REJECTED_PATH", rejected)
    return {"pending": pending, "rejected": rejected, "version": version, "main": main}


def _read(path: Path) -> object:
    return json.loads(path.read_text(encoding="utf-8"))


def test_accept_candidate_moves_pending_to_main_and_bumps_version(
    lexicon_paths: dict[str, Path],
) -> None:
    result = review.accept_candidate("资料群")

    assert result.action == "accepted"
    assert result.slang == "资料群"
    assert result.lexicon_version == "v2"
    main = _read(lexicon_paths["main"])
    assert {"word": "资料群", "aliases": [], "confirmed": ["资料群"]} in main  # type: ignore[operator]
    pending = _read(lexicon_paths["pending"])
    assert [item["slang"] for item in pending] == ["专人带"]  # type: ignore[index]
    assert _read(lexicon_paths["version"]) == {"version": "v2"}


def test_merge_candidate_adds_alias_removes_pending_and_bumps_version(
    lexicon_paths: dict[str, Path],
) -> None:
    result = review.merge_candidate("资料群", "进群")

    assert result.action == "merged"
    assert result.target_word == "进群"
    main = _read(lexicon_paths["main"])
    entry = next(item for item in main if item["word"] == "进群")  # type: ignore[index]
    assert entry["aliases"] == ["拉群", "资料群"]
    assert entry["confirmed"] == ["资料群"]
    pending = _read(lexicon_paths["pending"])
    assert [item["slang"] for item in pending] == ["专人带"]  # type: ignore[index]
    assert _read(lexicon_paths["version"]) == {"version": "v2"}


def test_reject_candidate_moves_pending_to_rejected_without_bumping_version(
    lexicon_paths: dict[str, Path],
) -> None:
    result = review.reject_candidate("资料群", reason="不是黑话")

    assert result.action == "rejected"
    pending = _read(lexicon_paths["pending"])
    assert [item["slang"] for item in pending] == ["专人带"]  # type: ignore[index]
    rejected = _read(lexicon_paths["rejected"])
    assert rejected[0]["slang"] == "资料群"  # type: ignore[index]
    assert rejected[0]["reason"] == "不是黑话"  # type: ignore[index]
    assert "rejected_at" in rejected[0]  # type: ignore[operator]
    assert _read(lexicon_paths["version"]) == {"version": "v1"}


def test_accept_candidate_rejects_missing_candidate(
    lexicon_paths: dict[str, Path],
) -> None:
    with pytest.raises(review.LexiconReviewError, match="候选区里没有这个词，可能已经处理过"):
        review.accept_candidate("不存在")


def test_merge_candidate_rejects_unknown_target(
    lexicon_paths: dict[str, Path],
) -> None:
    with pytest.raises(review.LexiconReviewError, match="主词库里没有要并入的这个词"):
        review.merge_candidate("资料群", "未知主词")


def test_accept_candidate_rejects_duplicate_main_term(
    lexicon_paths: dict[str, Path],
) -> None:
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "拉群",
                    "frequency": 1,
                    "source_intels": ["intel-dup"],
                    "contexts": ["...拉群..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    with pytest.raises(review.LexiconReviewError, match="主词库里已经有了"):
        review.accept_candidate("拉群")


def test_accept_candidate_fails_closed_when_main_lexicon_is_corrupted(
    lexicon_paths: dict[str, Path],
) -> None:
    lexicon_paths["main"].write_text("{broken json", encoding="utf-8")

    with pytest.raises(review.LexiconReviewError, match="main lexicon file is corrupted"):
        review.accept_candidate("资料群")

    assert lexicon_paths["main"].read_text(encoding="utf-8") == "{broken json"
    pending = _read(lexicon_paths["pending"])
    assert [item["slang"] for item in pending] == ["资料群", "专人带"]  # type: ignore[index]
    assert _read(lexicon_paths["version"]) == {"version": "v1"}


def test_reject_candidate_fails_closed_when_rejected_log_is_corrupted(
    lexicon_paths: dict[str, Path],
) -> None:
    lexicon_paths["rejected"].write_text("{broken json", encoding="utf-8")

    with pytest.raises(review.LexiconReviewError, match="rejected log file is corrupted"):
        review.reject_candidate("资料群")

    assert lexicon_paths["rejected"].read_text(encoding="utf-8") == "{broken json"
    pending = _read(lexicon_paths["pending"])
    assert [item["slang"] for item in pending] == ["资料群", "专人带"]  # type: ignore[index]


def test_concurrent_accepts_do_not_overwrite_each_other(
    lexicon_paths: dict[str, Path],
) -> None:
    lexicon_paths["main"].write_text("[]", encoding="utf-8")
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "资料群A",
                    "frequency": 1,
                    "source_intels": ["intel-a"],
                    "contexts": ["...资料群A..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                },
                {
                    "slang": "资料群B",
                    "frequency": 1,
                    "source_intels": ["intel-b"],
                    "contexts": ["...资料群B..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                },
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(review.accept_candidate, ["资料群A", "资料群B"]))

    assert {result.lexicon_version for result in results} == {"v2", "v3"}
    main = _read(lexicon_paths["main"])
    assert {item["word"] for item in main} == {"资料群A", "资料群B"}  # type: ignore[index]
    assert _read(lexicon_paths["pending"]) == []
    assert _read(lexicon_paths["version"]) == {"version": "v3"}


def test_list_main_terms_returns_words_and_aliases(
    lexicon_paths: dict[str, Path],
) -> None:
    terms = review.list_main_terms()

    assert terms == [
        review.MainTerm(word="进群", aliases=["拉群"]),
        review.MainTerm(word="纯C源", aliases=[]),
    ]
