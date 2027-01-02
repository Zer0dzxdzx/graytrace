from __future__ import annotations

from contextlib import contextmanager
import json
import os
import platform
import tempfile
from dataclasses import dataclass
from datetime import datetime, timezone
from difflib import SequenceMatcher
from pathlib import Path
from typing import Literal

if platform.system() == "Windows":
    import msvcrt
else:
    import fcntl

from backend.lexicon import candidates

REJECTED_PATH: Path | None = None
_THREAD_LOCK = candidates._REGISTER_LOCK


class LexiconReviewError(ValueError):
    """Raised for user-correctable lexicon review failures."""


class LexiconWordNotFoundError(LexiconReviewError):
    """要处理的词不在候选区或主词库里。"""


@dataclass(frozen=True)
class MainTerm:
    word: str
    aliases: list[str]


@dataclass(frozen=True)
class ReviewResult:
    action: Literal["accepted", "merged", "rejected"]
    slang: str
    lexicon_version: str
    target_word: str | None = None


def list_main_terms() -> list[MainTerm]:
    return [
        MainTerm(
            word=str(item.get("word", "")),
            aliases=[
                alias for alias in item.get("aliases", []) or []
                if isinstance(alias, str)
            ],
        )
        for item in _load_main_lexicon_strict()
        if item.get("word")
    ]


def accept_candidate(slang: str) -> ReviewResult:
    slang = _normalize_slang(slang)
    with _review_lock():
        pending = _load_pending_strict()
        item, remaining = _pop_pending_candidate(pending, slang)
        main_lexicon = _load_main_lexicon_strict()
        if _is_covered_by_main(slang, main_lexicon):
            raise LexiconReviewError("这个词主词库里已经有了")

        main_lexicon.append({"word": item["slang"], "aliases": [], "confirmed": [item["slang"]]})
        version = _next_version(_load_current_version_strict())
        _write_json_group(
            [
                (candidates.MAIN_LEXICON_PATH, main_lexicon),
                (candidates.PENDING_PATH, remaining),
                (candidates.VERSION_PATH, {"version": version}),
            ]
        )
        return ReviewResult(
            action="accepted",
            slang=item["slang"],
            lexicon_version=version,
        )


def merge_candidate(slang: str, target_word: str) -> ReviewResult:
    slang = _normalize_slang(slang)
    target_word = target_word.strip()
    if not target_word:
        raise LexiconReviewError("请先选要并入的词")

    with _review_lock():
        pending = _load_pending_strict()
        item, remaining = _pop_pending_candidate(pending, slang)
        main_lexicon = _load_main_lexicon_strict()
        target = _find_main_entry(main_lexicon, target_word)
        if target is None:
            raise LexiconWordNotFoundError("主词库里没有要并入的这个词")

        aliases = [
            alias for alias in target.get("aliases", []) or []
            if isinstance(alias, str)
        ]
        if item["slang"] not in aliases and item["slang"] != target_word:
            aliases.append(item["slang"])
        target["aliases"] = aliases
        confirmed = target.get("confirmed") or []
        if item["slang"] not in confirmed:
            target["confirmed"] = [*confirmed, item["slang"]]
        version = _next_version(_load_current_version_strict())
        _write_json_group(
            [
                (candidates.MAIN_LEXICON_PATH, main_lexicon),
                (candidates.PENDING_PATH, remaining),
                (candidates.VERSION_PATH, {"version": version}),
            ]
        )
        return ReviewResult(
            action="merged",
            slang=item["slang"],
            lexicon_version=version,
            target_word=target_word,
        )


def reject_candidate(slang: str, reason: str | None = None) -> ReviewResult:
    slang = _normalize_slang(slang)
    with _review_lock():
        pending = _load_pending_strict()
        item, remaining = _pop_pending_candidate(pending, slang)
        rejected = _load_rejected_strict()
        rejected_item = {
            **item,
            "rejected_at": datetime.now(timezone.utc).isoformat(),
        }
        cleaned_reason = (reason or "").strip()
        if cleaned_reason:
            rejected_item["reason"] = cleaned_reason
        rejected.append(rejected_item)
        current_version = _load_current_version_strict()
        _write_json_group(
            [
                (_rejected_path(), rejected),
                (candidates.PENDING_PATH, remaining),
            ]
        )
        return ReviewResult(
            action="rejected",
            slang=item["slang"],
            lexicon_version=current_version,
        )


def nearest_main_terms(slang: str, *, limit: int = 5) -> list[tuple[str, float]]:
    slang = slang.strip()
    scored: list[tuple[str, float]] = []
    for item in candidates._load_main_lexicon_raw():
        terms = [item.get("word", "")] + list(item.get("aliases", []) or [])
        for term in terms:
            if isinstance(term, str) and term:
                scored.append((term, SequenceMatcher(None, slang, term).ratio()))
    scored.sort(key=lambda item: item[1], reverse=True)
    return scored[:limit]


def _normalize_slang(slang: str) -> str:
    value = slang.strip()
    if not value:
        raise LexiconReviewError("缺少要审核的词")
    return value


def _pop_pending_candidate(
    pending: list[dict],
    slang: str,
) -> tuple[dict, list[dict]]:
    remaining: list[dict] = []
    matched: dict | None = None
    for item in pending:
        if item.get("slang") == slang and matched is None:
            matched = item
            continue
        remaining.append(item)
    if matched is None:
        raise LexiconWordNotFoundError("候选区里没有这个词，可能已经处理过")
    return matched, remaining


def _is_covered_by_main(slang: str, main_lexicon: list[dict]) -> bool:
    for item in main_lexicon:
        terms = [item.get("word", "")] + list(item.get("aliases", []) or [])
        for term in terms:
            if isinstance(term, str) and term:
                ratio = SequenceMatcher(None, slang, term).ratio()
                if ratio >= candidates.SIMILARITY_THRESHOLD:
                    return True
    return False


def _find_main_entry(main_lexicon: list[dict], target_word: str) -> dict | None:
    for item in main_lexicon:
        if item.get("word") == target_word:
            return item
    return None


def _next_version(current: str) -> str:
    if current.startswith("v") and current[1:].isdigit():
        return f"v{int(current[1:]) + 1}"
    return "v1"


@contextmanager
def _review_lock():
    lock_path = candidates.PENDING_PATH.with_name(".review.lock")
    with _THREAD_LOCK:
        lock_path.parent.mkdir(parents=True, exist_ok=True)
        with lock_path.open("a+", encoding="utf-8") as lock_file:
            if platform.system() == "Windows":
                msvcrt.locking(lock_file.fileno(), msvcrt.LK_LOCK, 1)
            else:
                fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX)
            try:
                yield
            finally:
                if platform.system() == "Windows":
                    msvcrt.locking(lock_file.fileno(), msvcrt.LK_UNLCK, 1)
                else:
                    fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)


def _load_main_lexicon_strict() -> list[dict]:
    return _load_json_list_strict(
        candidates.MAIN_LEXICON_PATH,
        missing_error="main lexicon file is missing",
        corrupted_error="main lexicon file is corrupted",
        type_error="main lexicon file must be a JSON list",
    )


def _load_pending_strict() -> list[dict]:
    if not candidates.PENDING_PATH.exists():
        return []
    pending = _load_json_list_strict(
        candidates.PENDING_PATH,
        missing_error="pending file is missing",
        corrupted_error="pending file is corrupted",
        type_error="pending file must be a JSON list",
    )
    return candidates.without_quotes(pending)


def _load_rejected_strict() -> list[dict]:
    path = _rejected_path()
    if not path.exists():
        return []
    return _load_json_list_strict(
        path,
        missing_error="rejected log file is missing",
        corrupted_error="rejected log file is corrupted",
        type_error="rejected log file must be a JSON list",
    )


def _load_json_list_strict(
    path: Path,
    *,
    missing_error: str,
    corrupted_error: str,
    type_error: str,
) -> list[dict]:
    if not path.exists():
        raise LexiconReviewError(missing_error)
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        raise LexiconReviewError(corrupted_error) from None
    if not isinstance(payload, list):
        raise LexiconReviewError(type_error)
    if not all(isinstance(item, dict) for item in payload):
        raise LexiconReviewError(f"{path.name} contains invalid entries")
    return payload


def _load_current_version_strict() -> str:
    path = candidates.VERSION_PATH
    if not path.exists():
        return "v0"
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        raise LexiconReviewError("version file is corrupted") from None
    if not isinstance(payload, dict):
        raise LexiconReviewError("version file must be a JSON object")
    return str(payload.get("version", "v0"))


def _write_json_group(writes: list[tuple[Path, object]]) -> None:
    backups: dict[Path, str | None] = {
        path: path.read_text(encoding="utf-8") if path.exists() else None
        for path, _ in writes
    }
    written: list[Path] = []
    try:
        for path, payload in writes:
            candidates._atomic_write_json(path, payload)
            written.append(path)
    except Exception:
        for path in reversed(written):
            previous = backups[path]
            if previous is None:
                try:
                    path.unlink()
                except FileNotFoundError:
                    pass
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                fd, tmp_path = tempfile.mkstemp(
                    prefix=path.name + ".rollback.",
                    dir=str(path.parent),
                )
                try:
                    with os.fdopen(fd, "w", encoding="utf-8") as file:
                        file.write(previous)
                    os.replace(tmp_path, path)
                except Exception:
                    try:
                        os.unlink(tmp_path)
                    except OSError:
                        pass
                    raise
        raise


def _rejected_path() -> Path:
    return REJECTED_PATH or candidates.rejected_path()
