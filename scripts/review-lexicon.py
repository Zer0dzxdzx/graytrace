#!/usr/bin/env python
"""Interactive review tool for the lexicon pending area."""

from __future__ import annotations

import json
import sys
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.lexicon import review

PENDING_PATH = PROJECT_ROOT / "data" / "lexicon" / "_pending.json"
VERSION_PATH = PROJECT_ROOT / "data" / "lexicon" / "_version.json"
MAIN_LEXICON_PATH = PROJECT_ROOT / "data" / "lexicon" / "jargon_v0.json"


def _load_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return default


def _load_json_strict(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except OSError as exc:
        raise SystemExit(f"{path} 读取失败 ({exc})，请先修复后重试") from exc
    except json.JSONDecodeError as exc:
        raise SystemExit(f"{path} 文件损坏 ({exc})，请先修复或备份后删除") from exc


def _nearest_main_term(
    slang: str,
    main_lexicon: list[dict[str, Any]],
) -> tuple[str, float] | None:
    best: tuple[str, float] | None = None
    for item in main_lexicon:
        candidate_terms = [item.get("word", "")] + list(item.get("aliases", []) or [])
        for term in candidate_terms:
            if not term:
                continue
            ratio = SequenceMatcher(None, slang, term).ratio()
            if best is None or ratio > best[1]:
                best = (term, ratio)
    return best


def _render_candidate(
    item: dict[str, Any],
    index: int,
    total: int,
    main_lexicon: list[dict[str, Any]],
) -> None:
    slang = item.get("slang", "?")
    frequency = item.get("frequency", 0)
    source_intels = item.get("source_intels", [])
    contexts = item.get("contexts", [])
    first_seen = item.get("first_seen", "?")
    print()
    print(
        f'[{index}/{total}] "{slang}" '
        f"(freq={frequency}, intels={source_intels}, first_seen={first_seen})"
    )
    if contexts:
        print("      contexts:")
        for context_index, context in enumerate(contexts, 1):
            print(f"        {context_index}) {context}")
    nearest = _nearest_main_term(str(slang), main_lexicon)
    if nearest:
        term, ratio = nearest
        print(f'      similar in main lexicon: "{term}" ({ratio:.0%} sim)')


def _prompt_action() -> str:
    while True:
        choice = (
            input("      [a]ccept / [r]eject / [m]erge / [s]kip / [q]uit > ")
            .strip()
            .lower()
        )
        if choice in {"a", "r", "m", "s", "q"}:
            return choice
        print("      请输入 a / r / m / s / q")


def _prompt_merge_target(main_lexicon: list[dict[str, Any]]) -> str | None:
    words = [item.get("word", "") for item in main_lexicon if item.get("word")]
    print(f"      主词库 word 列表（共 {len(words)} 条）:")
    for word in words:
        print(f"        - {word}")
    target = input("      输入要 merge 到的 word（空 = 取消 merge）> ").strip()
    if not target:
        return None
    if target not in words:
        print(f'      "{target}" 不在主词库，已取消 merge')
        return None
    return target


def main() -> int:
    pending = _load_json(PENDING_PATH, [])
    if not pending:
        print(f"候选区为空 ({PENDING_PATH}); nothing to review.")
        return 0

    main_lexicon = _load_json_strict(MAIN_LEXICON_PATH, [])
    version_obj = _load_json_strict(VERSION_PATH, {"version": "v0"})
    current_version = str(version_obj.get("version", "v0"))

    pending.sort(key=lambda item: item.get("frequency", 0), reverse=True)
    did_review = False
    bumped = False

    total = len(pending)
    # 追踪已成功处理的下标，避免 KeyboardInterrupt 落在 continue 之后、下一次
    # 迭代取值之前那个窗口时，循环变量 `index` 还停在已处理项上 — 否则会把已
    # accept/merge 的条目错误地保留回 pending，下次 CLI 会重复处理。
    last_completed = 0
    try:
        for index, item in enumerate(pending, start=1):
            _render_candidate(item, index, total, main_lexicon)
            action = _prompt_action()
            if action == "q":
                last_completed = total
                break
            if action == "s":
                last_completed = index
                continue

            slang = str(item["slang"])
            if action == "a":
                result = review.accept_candidate(slang)
                print(f'      accept: "{slang}" 已加入主词库')
                did_review = True
                bumped = True
                last_completed = index
                current_version = result.lexicon_version
                main_lexicon = _load_json_strict(MAIN_LEXICON_PATH, [])
                continue
            if action == "m":
                target = _prompt_merge_target(main_lexicon)
                if target is None:
                    last_completed = index
                    continue
                result = review.merge_candidate(slang, target)
                print(f'      merge: "{slang}" -> alias of "{target}"')
                did_review = True
                bumped = True
                last_completed = index
                current_version = result.lexicon_version
                main_lexicon = _load_json_strict(MAIN_LEXICON_PATH, [])
                continue
            if action == "r":
                review.reject_candidate(slang)
                print(f'      reject: "{slang}" 已记录到 _rejected.json')
                did_review = True
                last_completed = index
    except (KeyboardInterrupt, EOFError):
        print("\n中断，保留未处理候选词到 pending。")

    if did_review:
        latest_pending = _load_json(PENDING_PATH, [])
        latest_main = _load_json_strict(MAIN_LEXICON_PATH, [])
        latest_version = str(
            _load_json_strict(VERSION_PATH, {"version": current_version}).get(
                "version",
                current_version,
            )
        )
        if bumped:
            print(f"\n版本: {version_obj.get('version', 'v0')} -> {latest_version}")
        print(f"已写盘: pending {len(latest_pending)} 条 / 主词库 {len(latest_main)} 条")
    else:
        print("\n无改动，未写盘。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
