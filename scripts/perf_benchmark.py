"""Day 12 perf benchmark: 跑 v0 cache 命中场景 + 新文本联网场景，收集 p50/p95/max + 各 agent 阶段耗时。

用法示例：
    # 本地，离线 v0 50 条 cache 命中
    uv run python scripts/perf_benchmark.py --target local --mode offline --samples v0

    # 本地，联网 5 条新文本（需要 LLM_ALLOW_NETWORK=true + OPENAI_API_KEY）
    uv run python scripts/perf_benchmark.py --target local --mode online --samples new

    # 线上 sslip.io，离线 v0 50 条
    uv run python scripts/perf_benchmark.py --target online --mode offline --samples v0

    # 线上 sslip.io，联网新文本（实时分析路径，需服务器临时 LLM_ALLOW_NETWORK=true）
    uv run python scripts/perf_benchmark.py --target online --mode online --samples new

输出: stdout 文字摘要 + --output 指定的 JSON。

注意：脚本本身不改服务器配置，不联网。是否真打 LLM 取决于 backend 进程的环境变量。
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from pathlib import Path
from typing import Any

import httpx

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

# content_preview 直接存原文会让 NEW_TEXTS 里的 @handle / wx_xxx 等字面进 committed JSON；
# mask_sensitive_text 覆盖不全。这里只存 sha256 前 16 位作指纹（跨 run 识别同一输入），
# 不存任何文本片段。要看是哪条样本，按 sample_idx 反查脚本里 V0 / NEW_TEXTS 即可。
import hashlib


def _content_fingerprint(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


DEFAULT_SAMPLES_PATH = PROJECT_ROOT / "data" / "samples" / "v0" / "v0.json"
DEFAULT_LLM_CACHE_DIR = PROJECT_ROOT / "data" / "demo" / "llm_cache"
STUB_REPORT_TITLE = "Day 5 试运行报告"
STUB_BODY_PREFIX = "共发现 "

LOCAL_URL = "http://127.0.0.1:8000"
ONLINE_URL = "http://prompt2insight-129-226-157-248.sslip.io"

# 用于 --samples new 的非 v0 文本（模拟自带输入风格），固定 5 条避免每次结果漂移
NEW_TEXTS: list[str] = [
    "急招兼职刷单日结 加微信 yyzx_2026 包教包会无门槛",
    "一手银行卡四件套出售 联系飞机 t.me/cardseller2026 工本费 800",
    "日入 800+ 兼职 加飞机 @new_test_2026",
    "代充优惠 6 折 微信付款秒到 wx_chargecheap_alpha",
    "VPN 翻墙加速器免费版 关注公众号领激活码 不限速无门槛",
]


def load_v0(samples_path: Path, limit: int = 50) -> list[dict[str, Any]]:
    payload = json.loads(samples_path.read_text(encoding="utf-8"))
    return payload[:limit]


def build_payload(samples: list[dict[str, Any]] | list[str]) -> list[dict[str, str]]:
    if samples and isinstance(samples[0], str):
        return [{"content": str(s), "source_type": "simulated"} for s in samples]
    return [
        {"content": s["content"], "source_type": s.get("source_type", "simulated")}
        for s in samples
    ]


def is_stub_report(report: dict[str, Any] | None) -> bool:
    if not report:
        return True
    title = report.get("title") or ""
    if title == STUB_REPORT_TITLE:
        return True
    sections = report.get("sections") or []
    if sections and any(
        (s.get("body") or "").startswith(STUB_BODY_PREFIX) for s in sections
    ):
        return True
    return False


def post_one(client: httpx.Client, url: str, payload_item: dict[str, str]) -> dict[str, Any]:
    """跑单条 intel，返回 timing + agent 拆解 + cache hit 判定。"""
    t0 = time.perf_counter()
    try:
        resp = client.post(f"{url}/api/analyze/run", json=[payload_item], timeout=60.0)
        elapsed_ms = int((time.perf_counter() - t0) * 1000)
        resp.raise_for_status()
    except Exception as exc:
        return {
            "content_sha256": _content_fingerprint(payload_item["content"]),
            "total_ms": int((time.perf_counter() - t0) * 1000),
            "ok": False,
            "error": f"{type(exc).__name__}: {exc}",
        }

    body = resp.json()
    data = body.get("data") or {}
    report = data.get("report") or {}
    agent_steps = data.get("agentSteps") or data.get("agent_steps") or []
    agent_breakdown = {}
    for step in agent_steps:
        name = step.get("agentName") or step.get("agent_name") or "unknown"
        dur = step.get("durationMs") or step.get("duration_ms") or 0
        agent_breakdown[name] = dur

    return {
        "content_sha256": _content_fingerprint(payload_item["content"]),
        "total_ms": elapsed_ms,
        "ok": body.get("ok") is True,
        "report_title": report.get("title"),
        "is_stub": is_stub_report(report),
        "entities": len(data.get("entities") or []),
        "risk_findings": len(data.get("riskFindings") or data.get("risk_findings") or []),
        "agent_breakdown_ms": agent_breakdown,
    }


def pXX(values: list[int], pct: float) -> int:
    if not values:
        return 0
    sorted_vals = sorted(values)
    idx = int(len(sorted_vals) * pct / 100)
    idx = min(idx, len(sorted_vals) - 1)
    return sorted_vals[idx]


def summarize(results: list[dict[str, Any]]) -> dict[str, Any]:
    ok_results = [r for r in results if r.get("ok")]
    totals = [r["total_ms"] for r in ok_results]
    summary: dict[str, Any] = {
        "total_requests": len(results),
        "successful": len(ok_results),
        "failed": len(results) - len(ok_results),
        "stub_reports": sum(1 for r in ok_results if r.get("is_stub")),
        "non_stub_reports": sum(1 for r in ok_results if not r.get("is_stub")),
    }
    if totals:
        summary.update(
            {
                "p50_ms": int(statistics.median(totals)),
                "p95_ms": pXX(totals, 95),
                "max_ms": max(totals),
                "min_ms": min(totals),
                "mean_ms": int(statistics.mean(totals)),
            }
        )
    # Per-agent p50/p95（仅基于成功请求）
    if ok_results:
        agent_names: set[str] = set()
        for r in ok_results:
            agent_names.update(r.get("agent_breakdown_ms", {}).keys())
        agent_stats: dict[str, dict[str, int]] = {}
        for name in sorted(agent_names):
            vals = [
                r.get("agent_breakdown_ms", {}).get(name, 0) or 0
                for r in ok_results
            ]
            vals = [v for v in vals if v is not None]
            if not vals:
                continue
            agent_stats[name] = {
                "p50": int(statistics.median(vals)),
                "p95": pXX(vals, 95),
                "max": max(vals),
            }
        summary["agent_ms"] = agent_stats
    return summary


def cache_file_count(cache_dir: Path = DEFAULT_LLM_CACHE_DIR) -> int:
    return len(list(cache_dir.glob("*.json"))) if cache_dir.exists() else 0


def print_markdown(args: argparse.Namespace, summary: dict[str, Any]) -> None:
    print(f"\n===== Perf benchmark: target={args.target} mode={args.mode} samples={args.samples} runs={args.runs} =====")
    print(f"  total / ok / failed:    {summary['total_requests']} / {summary['successful']} / {summary['failed']}")
    print(f"  stub / non-stub:        {summary.get('stub_reports', 0)} / {summary.get('non_stub_reports', 0)}")
    if "cache_files_delta" in summary:
        print(f"  cache delta:            {summary['cache_files_delta']:+d}")
    if "p50_ms" in summary:
        print(
            f"  total_ms:               p50={summary['p50_ms']}  p95={summary['p95_ms']}  "
            f"max={summary['max_ms']}  min={summary['min_ms']}  mean={summary['mean_ms']}"
        )
    if summary.get("agent_ms"):
        print("\n  各 Agent 耗时 (ms):")
        print(f"    {'agent':<25} {'p50':>6} {'p95':>6} {'max':>6}")
        for name, stats in summary["agent_ms"].items():
            print(f"    {name:<25} {stats['p50']:>6} {stats['p95']:>6} {stats['max']:>6}")
    print()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("--target", choices=["local", "online"], default="local")
    parser.add_argument("--mode", choices=["offline", "online"], default="offline",
                        help="文档/分类用，不改 backend 配置；只用于输出 label")
    parser.add_argument("--samples", choices=["v0", "new"], default="v0")
    parser.add_argument("--runs", type=int, default=1, help="每条样本跑 N 次取统计")
    parser.add_argument("--limit", type=int, default=50, help="--samples v0 时取前 N 条")
    parser.add_argument("--samples-path", type=Path, default=DEFAULT_SAMPLES_PATH)
    parser.add_argument("--output", type=Path, default=None, help="JSON 输出路径（默认 stdout 摘要只）")
    args = parser.parse_args()

    url = LOCAL_URL if args.target == "local" else ONLINE_URL

    if args.samples == "v0":
        raw = load_v0(args.samples_path, limit=args.limit)
    else:
        raw = NEW_TEXTS  # type: ignore[assignment]

    payload = build_payload(raw)
    print(f"benchmark target: {url}  | samples: {len(payload)} × runs={args.runs}", flush=True)

    cache_files_before = cache_file_count()
    results: list[dict[str, Any]] = []
    with httpx.Client() as client:
        for run_idx in range(args.runs):
            for i, item in enumerate(payload):
                r = post_one(client, url, item)
                r["run"] = run_idx + 1
                r["sample_idx"] = i + 1
                results.append(r)
                # progress dot
                mark = "." if r.get("ok") and not r.get("is_stub") else ("s" if r.get("is_stub") else "x")
                print(mark, end="", flush=True)
            print(f" [run {run_idx + 1}/{args.runs} done]", flush=True)

    summary = summarize(results)
    summary["cache_files_delta"] = cache_file_count() - cache_files_before
    print_markdown(args, summary)

    out_payload = {
        "target": args.target,
        "url": url,
        "mode": args.mode,
        "samples": args.samples,
        "runs": args.runs,
        "results": results,
        "summary": summary,
    }
    if args.output:
        args.output.write_text(json.dumps(out_payload, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"  → wrote {args.output}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
