"""
候选黑话管理：Agent 发现新疑似黑话 → 写入 _pending.json 候选区。
后续由人工在词库页面或 scripts/review-lexicon.py CLI accept/reject/merge。

候选区谁都能读，也不跟着案件一起删。所以案件按访客分开时只记词、次数和日期，
不记前后文和出自哪条材料；大家共用一份案件时才记。
"""

from __future__ import annotations

import json
import logging
import os
import tempfile
import threading
from datetime import datetime, timezone
from difflib import SequenceMatcher
from pathlib import Path

from backend.core.sharing import shared_cases

logger = logging.getLogger(__name__)

# Anchor lexicon paths to project root so register_candidate works regardless
# of process CWD (uvicorn / systemd / pytest --rootdir all set different
# CWDs; CWD-relative paths previously masked by test monkey-patching).
_PROJECT_ROOT = Path(__file__).resolve().parents[2]
_LEXICON_DIR = _PROJECT_ROOT / "data" / "lexicon"
PENDING_PATH = _LEXICON_DIR / "_pending.json"
VERSION_PATH = _LEXICON_DIR / "_version.json"
MAIN_LEXICON_PATH = _LEXICON_DIR / "jargon_v0.json"
SIMILARITY_THRESHOLD = 0.85
MAX_CONTEXTS_PER_CANDIDATE = 3
# 词库里最长的词 7 个字。比这还长的是一句话，不是词，不收
MAX_SLANG_LENGTH = 12

# _pending.json 是 read-modify-write 共享文件。classify_extract 在线多条 intel
# 已并行调用 register_candidate,且 FastAPI 同步端点会把并发请求放进线程池——
# 两条路径都会并发触发。原子写只防写半截文件,防不住"各读同一份、各自追加、
# 后写覆盖前写"的丢更新。用进程内锁把整个读改写串行化(写很快,LLM 仍并行)。
# 人工审核（review.py）也改同一个文件，所以两边用同一把锁。
_REGISTER_LOCK = threading.Lock()


def register_candidate(slang: str, context: str, source_intel_id: str) -> None:
    """
    把新疑似黑话写入候选区。失败时静默 + logger.warning（不抛异常）。

    去重逻辑：
    - 与主词库 (word + aliases) ratio >= 0.85 → 视为已收，直接 return
    - 与 pending 已有 slang ratio >= 0.85 → frequency += 1，source_intels 去重追加，contexts 追加保留最近 3 条，bump last_seen
    - 否则追加新项
    - 案件按访客分开时，写盘前去掉 source_intels 和 contexts
    """
    try:
        slang = slang.strip()
        if not slang or len(slang) > MAX_SLANG_LENGTH:
            return

        # 1. 人驳回过的词不再送回候选区；主词库已有的也跳过
        if slang in _load_rejected_slangs():
            return
        main_terms = _load_main_lexicon_terms()
        for term in main_terms:
            if SequenceMatcher(None, slang, term).ratio() >= SIMILARITY_THRESHOLD:
                return

        # 2~4. 读 pending → 比对/累加或追加 → 写回。整段必须在锁内串行,
        # 否则并发调用会丢更新(见 _REGISTER_LOCK 注释)。
        with _REGISTER_LOCK:
            pending = _load_pending()

            # 3. 与 pending 已有比对
            now_iso = datetime.now(timezone.utc).isoformat()
            for item in pending:
                existing_slang = item.get("slang", "")
                if not existing_slang:
                    # 损坏条目（缺 slang 键）跳过，不让单条坏数据中断整个 loop
                    continue
                if SequenceMatcher(None, slang, existing_slang).ratio() >= SIMILARITY_THRESHOLD:
                    # default=0 保证缺 frequency 键的损坏条目第一次命中只 +1=1，
                    # 维持 "frequency = distinct intels" 的语义不偏差。
                    item["frequency"] = item.get("frequency", 0) + 1
                    source_intels = item.setdefault("source_intels", [])
                    if source_intel_id not in source_intels:
                        source_intels.append(source_intel_id)
                    contexts = item.setdefault("contexts", [])
                    contexts.append(context)
                    # 保留最近 MAX_CONTEXTS_PER_CANDIDATE 条
                    if len(contexts) > MAX_CONTEXTS_PER_CANDIDATE:
                        item["contexts"] = contexts[-MAX_CONTEXTS_PER_CANDIDATE:]
                    item["last_seen"] = now_iso
                    _save_pending(pending)
                    return

            # 4. 全新候选词
            pending.append({
                "slang": slang,
                "frequency": 1,
                "source_intels": [source_intel_id],
                "contexts": [context],
                "first_seen": now_iso,
                "last_seen": now_iso,
            })
            _save_pending(pending)

    except Exception as exc:
        logger.warning("register_candidate failed for %r: %s", slang, exc)


def list_pending() -> list[dict]:
    """返回当前 pending 列表（不存在或损坏返回 []）。"""
    try:
        return without_quotes(_load_pending())
    except Exception as exc:
        logger.warning("list_pending failed: %s", exc)
        return []


def main_lexicon_size() -> int:
    """返回主词库 word 数（不含 aliases）。当前 jargon_v0.json 有 38 条。"""
    try:
        return len(_load_main_lexicon_raw())
    except Exception as exc:
        logger.warning("main_lexicon_size failed: %s", exc)
        return 0


def current_version() -> str:
    """读 _version.json 里的 version；文件不存在返回 'v0'。"""
    try:
        if not VERSION_PATH.exists():
            return "v0"
        data = json.loads(VERSION_PATH.read_text(encoding="utf-8"))
        return str(data.get("version", "v0"))
    except Exception as exc:
        logger.warning("current_version failed: %s", exc)
        return "v0"


# ---------- 内部辅助 ----------

def _load_main_lexicon_raw() -> list[dict]:
    """jargon_v0.json 是 list of dict，每项含 word + aliases。

    损坏 / 非 list 时返回 []，避免污染上游（_load_main_lexicon_terms 迭代字符串
    会 AttributeError → outer except 静默吞掉，全量 slang 失去主词库 dedup）。
    """
    if not MAIN_LEXICON_PATH.exists():
        return []
    try:
        payload = json.loads(MAIN_LEXICON_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        logger.warning("jargon_v0.json corrupted, treating as empty: %s", exc)
        return []
    if not isinstance(payload, list):
        logger.warning(
            "jargon_v0.json must be a JSON list, got %s; treating as empty",
            type(payload).__name__,
        )
        return []
    return [item for item in payload if isinstance(item, dict)]


def _load_main_lexicon_terms() -> set[str]:
    """收集主词库所有 word + aliases，用于相似度比对。"""
    terms: set[str] = set()
    for item in _load_main_lexicon_raw():
        word = item.get("word")
        if word:
            terms.add(word)
        for alias in item.get("aliases", []) or []:
            terms.add(alias)
    return terms


def rejected_path() -> Path:
    return PENDING_PATH.with_name("_rejected.json")


def _load_rejected_slangs() -> set[str]:
    path = rejected_path()
    if not path.exists():
        return set()
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        logger.warning("_rejected.json corrupted, treating as empty: %s", exc)
        return set()
    if not isinstance(payload, list):
        return set()
    return {item["slang"] for item in payload if isinstance(item, dict) and item.get("slang")}


def _load_pending() -> list[dict]:
    """读 _pending.json；不存在 / 损坏 / 非 list / 含非 dict 项时 fallback 为 []。"""
    if not PENDING_PATH.exists():
        return []
    try:
        payload = json.loads(PENDING_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        logger.warning("_pending.json corrupted, treating as empty: %s", exc)
        return []
    if not isinstance(payload, list):
        logger.warning(
            "_pending.json must be a JSON list, got %s; treating as empty",
            type(payload).__name__,
        )
        return []
    return [item for item in payload if isinstance(item, dict)]


def without_quotes(pending: list[dict]) -> list[dict]:
    """案件按访客分开时去掉原话和出处。读的时候也去：共用时存下的，改成分开以后不能再露出来。"""
    if shared_cases():
        return pending
    return [{**item, "source_intels": [], "contexts": []} for item in pending]


def _save_pending(pending: list[dict]) -> None:
    _atomic_write_json(PENDING_PATH, without_quotes(pending))


def _atomic_write_json(path: Path, data: object) -> None:
    """原子写：先写 temp file，再 rename 到目标路径。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(prefix=path.name + ".", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
        os.replace(tmp_path, path)
    except Exception:
        # 写失败时清理 temp file
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise
