"""校验给定 LLM_MODEL 串对 v0 样例的离线 cache 命中率。

背景（Day 10）：LLM cache key = sha256({model, params, prompt})，模型名是 key 的
一部分（见 backend/core/llm.py::hash_input）。换模型 = 全部 cache miss → demo 主链路
要么联网（违反 D-007）要么报错。上服务器前用本脚本先验证命中率，避免换 .env 后才发现全 miss。

本脚本只检查 **classify_extract 阶段**（每条情报 1 个 key，确定性、不跑 pipeline）：
对每条样例用「目标模型串」重算 cache key，检查 data/demo/llm_cache/ 里是否存在对应文件。
report 阶段的 key 依赖 classify 输出（实体/风险），无法脱离 pipeline 单独算，故不在本脚本范围；
但 classify 阶段全 miss 即可断定整链路在该模型下不可用。

用法：
    # 用本地 .env 的 LLM_MODEL 验证
    uv run python scripts/check_cache_hit.py

    # 验证服务器要切的模型串（不改 .env，纯算 key）
    uv run python scripts/check_cache_hit.py --model deepseek-v4-pro

    # 只看某几条
    uv run python scripts/check_cache_hit.py --model deepseek-v4-pro --intel-ids intel-031,intel-050

退出码：全部命中 → 0；有 miss → 1（可用于 CI / 上线前 gate）。
"""

from __future__ import annotations

import argparse
import glob
import json
import sys
from collections import Counter
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

# 注意：.env 在 main() 里加载，不在模块导入期——避免 import 本模块即污染 os.environ。

from backend.agents import classify_extract  # noqa: E402
from backend.core.llm import DEFAULT_CACHE_DIR, hash_input  # noqa: E402
from backend.core.safety import mask_sensitive_text_with_flags  # noqa: E402

DEFAULT_SAMPLES_PATH = PROJECT_ROOT / "data" / "samples" / "v0" / "v0.json"
# seed_llm_cache.py 用 temperature=0 生成 key，必须保持一致，否则即使模型对也 miss。
SEED_PARAMS = {"temperature": 0}


def _load_samples(samples_path: Path) -> list[dict]:
    payload = json.loads(samples_path.read_text(encoding="utf-8"))
    if not isinstance(payload, list):
        raise ValueError(f"samples file must contain a JSON array: {samples_path}")
    return payload


def _classify_key(content: str, model: str) -> str:
    """复刻 seed_llm_cache._cache_key_for_clean_intel 的算法。"""
    masked_text, _ = mask_sensitive_text_with_flags(content)
    prompt = classify_extract._llm_prompt(masked_text)
    return hash_input(prompt, model, SEED_PARAMS)


def _seeded_models(cache_dir: Path) -> Counter:
    """扫 cache 目录里 metadata.model 分布，提示当前 cache 是用哪个模型 seed 的。"""
    counter: Counter = Counter()
    for path in glob.glob(str(cache_dir / "*.json")):
        try:
            data = json.loads(Path(path).read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            continue
        counter[data.get("metadata", {}).get("model", "?")] += 1
    return counter


def main(argv: list[str] | None = None) -> int:
    # CLI 入口：--model 默认值取自 LLM_MODEL，运行前必须加载 .env。
    load_dotenv(PROJECT_ROOT / ".env")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--model",
        default=classify_extract.resolve_llm_model(),
        help="要验证的 LLM_MODEL 串（默认取当前环境 LLM_MODEL）",
    )
    parser.add_argument(
        "--samples",
        type=Path,
        default=DEFAULT_SAMPLES_PATH,
        help="样例 JSON 路径（默认 data/samples/v0/v0.json）",
    )
    parser.add_argument(
        "--cache-dir",
        type=Path,
        default=Path(DEFAULT_CACHE_DIR),
        help="LLM cache 目录（默认 data/demo/llm_cache）",
    )
    parser.add_argument(
        "--intel-ids",
        default="",
        help="只检查指定 intel id（逗号分隔），默认全部",
    )
    parser.add_argument(
        "--quiet",
        action="store_true",
        help="只输出 JSON 摘要，不打印逐条 miss",
    )
    args = parser.parse_args(argv)

    samples = _load_samples(args.samples)
    wanted = {s.strip() for s in args.intel_ids.split(",") if s.strip()}
    if wanted:
        available = {str(s.get("id", "")) for s in samples}
        missing = sorted(wanted - available)
        if missing:
            # 不静默忽略未知 id：否则过滤后 0 条样例会让 misses=[] → ok=true 假阳性通过。
            parser.error(f"unknown intel ids: {', '.join(missing)}")
        samples = [s for s in samples if str(s.get("id", "")) in wanted]

    cache_dir: Path = args.cache_dir
    hits: list[str] = []
    misses: list[str] = []
    for sample in samples:
        intel_id = str(sample.get("id", "?"))
        content = str(sample.get("content", ""))
        key = _classify_key(content, args.model)
        if (cache_dir / f"{key}.json").exists():
            hits.append(intel_id)
        else:
            misses.append(intel_id)

    total = len(samples)
    hit_rate = (len(hits) / total) if total else 0.0
    seeded = _seeded_models(cache_dir)

    summary = {
        "model": args.model,
        "stage": "classify_extract",
        "cacheDir": str(cache_dir),
        "total": total,
        "hits": len(hits),
        "misses": len(misses),
        "hitRate": round(hit_rate, 4),
        "missIntelIds": misses,
        "cacheSeededModels": dict(seeded),
        "ok": len(misses) == 0,
    }

    if not args.quiet:
        print(f"模型串      : {args.model}")
        print(f"cache 目录  : {cache_dir}")
        print(f"cache seed 模型分布: {dict(seeded)}")
        print(f"命中        : {len(hits)}/{total}  (命中率 {hit_rate:.0%})")
        if misses:
            print(f"未命中 ({len(misses)}): {', '.join(misses)}")
            seeded_names = set(seeded) - {"?"}
            if args.model not in seeded_names and seeded_names:
                print(
                    f"⚠️  当前 cache 是用 {sorted(seeded_names)} seed 的，"
                    f"模型串与 {args.model!r} 不一致 → 这是 miss 的根因。"
                )
        else:
            print("✅ 全部命中。")
        print("--- JSON ---")
    print(json.dumps(summary, ensure_ascii=False, indent=2))

    return 0 if summary["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
