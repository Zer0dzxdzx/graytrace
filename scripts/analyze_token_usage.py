from __future__ import annotations

import argparse
import json
import math
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

DEFAULT_CACHE_DIR = PROJECT_ROOT / "data" / "demo" / "llm_cache"
DEFAULT_V0_PATH = PROJECT_ROOT / "data" / "samples" / "v0" / "v0.json"
DEFAULT_COLLECTED_DIR = PROJECT_ROOT / "data" / "samples" / "collected" / "2026-06-01"
DEFAULT_OUTPUT_PATH = PROJECT_ROOT / "docs" / "Day13-token-usage.md"
AGENT_ORDER = ("compliance_clean", "classify_extract", "cluster_link", "report_generate", "report_qa")


@dataclass(frozen=True)
class AgentUsage:
    agent: str
    calls: int = 0
    prompt_tokens: int = 0
    response_tokens: int = 0
    total_tokens: int = 0

    @property
    def avg_prompt_tokens(self) -> int:
        return round(self.prompt_tokens / self.calls) if self.calls else 0

    @property
    def avg_response_tokens(self) -> int:
        return round(self.response_tokens / self.calls) if self.calls else 0


@dataclass(frozen=True)
class Scenario:
    key: str
    label: str
    llm_calls_per_sample: float
    total_llm_calls: int
    tokens_per_sample: int
    total_tokens: int
    savings_vs_baseline: float
    cache_hit_rate: float | None = None


@dataclass(frozen=True)
class TokenUsageReport:
    cache_file_count: int
    sample_count: int
    collected_count: int
    observed_total_tokens: int
    observed_prompt_tokens: int
    observed_response_tokens: int
    agent_usage: dict[str, AgentUsage]
    scenarios: dict[str, Scenario]


def estimate_tokens(text: str) -> int:
    """Conservative offline estimate without tokenizer dependencies.

    CJK characters are counted as one token each; non-CJK text is approximated
    as four characters per token.
    """
    if not text:
        return 0
    cjk_chars = sum(1 for char in text if "\u4e00" <= char <= "\u9fff")
    non_cjk_chars = len(text) - cjk_chars
    return max(1, cjk_chars + math.ceil(non_cjk_chars / 4))


def detect_agent(text: str, *, filename: str = "") -> str:
    haystack = f"{filename}\n{text}".lower()
    if any(keyword in haystack for keyword in ("实体抽取", "风险分类", "entities", "risk_findings", "riskfindings")):
        return "classify_extract"
    if any(keyword in haystack for keyword in ("聚类", "cluster", "关系判断", "relation")):
        return "cluster_link"
    if any(keyword in haystack for keyword in ("质检", "quality", "qa")):
        return "report_qa"
    if any(keyword in haystack for keyword in ("研判报告", "报告", "sections", "evidenceids", "title")):
        return "report_generate"
    if any(keyword in haystack for keyword in ("合规清洗", "来源合规")):
        return "compliance_clean"
    return "unknown"


def savings_percentage(*, baseline_tokens: int, scenario_tokens: int) -> float:
    if baseline_tokens <= 0:
        return 0.0
    return round(max(0.0, (baseline_tokens - scenario_tokens) * 100 / baseline_tokens), 1)


def _load_json(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"cache payload must be a JSON object: {path}")
    return payload


def cache_files(cache_dir: Path, *, project_root: Path = PROJECT_ROOT) -> list[Path]:
    """Return reproducible cache inputs.

    In a git checkout, only tracked cache files are counted so local generated
    cache entries do not drift the published Day 13 numbers. In exported
    source trees without git metadata, fall back to all JSON files.
    """
    try:
        output = subprocess.check_output(
            ["git", "ls-files", "--", str(cache_dir.relative_to(project_root))],
            cwd=project_root,
            text=True,
            stderr=subprocess.DEVNULL,
        )
    except (ValueError, subprocess.CalledProcessError, FileNotFoundError):
        return sorted(cache_dir.glob("*.json"))

    tracked_paths = [
        (project_root / line).resolve()
        for line in output.splitlines()
        if line.endswith(".json")
    ]
    return sorted(path for path in tracked_paths if path.parent == cache_dir.resolve())


def _usage_from_payload(payload: dict[str, Any]) -> tuple[int, int, int]:
    usage = payload.get("usage")
    if isinstance(usage, dict):
        prompt_tokens = int(usage.get("prompt_tokens") or 0)
        response_tokens = int(usage.get("completion_tokens") or 0)
        total_tokens = int(usage.get("total_tokens") or (prompt_tokens + response_tokens))
        return prompt_tokens, response_tokens, total_tokens

    result = payload.get("result")
    response_text = ""
    if isinstance(result, dict):
        response_text = str(result.get("text") or "")
    response_tokens = estimate_tokens(response_text)
    return 0, response_tokens, response_tokens


def _result_text(payload: dict[str, Any]) -> str:
    result = payload.get("result")
    if not isinstance(result, dict):
        return ""
    return str(result.get("text") or "")


def _add_usage(
    usage_by_agent: dict[str, AgentUsage],
    *,
    agent: str,
    prompt_tokens: int,
    response_tokens: int,
    total_tokens: int,
) -> None:
    current = usage_by_agent.get(agent, AgentUsage(agent=agent))
    usage_by_agent[agent] = AgentUsage(
        agent=agent,
        calls=current.calls + 1,
        prompt_tokens=current.prompt_tokens + prompt_tokens,
        response_tokens=current.response_tokens + response_tokens,
        total_tokens=current.total_tokens + total_tokens,
    )


def _sample_count(v0_path: Path) -> int:
    payload = json.loads(v0_path.read_text(encoding="utf-8"))
    if not isinstance(payload, list):
        raise ValueError(f"v0 sample payload must be a JSON array: {v0_path}")
    return len(payload)


def _collected_count(collected_dir: Path) -> int:
    if not collected_dir.exists():
        return 0
    return len([path for path in collected_dir.glob("*.json") if path.name != "_index.json"])


def _scenario(
    *,
    key: str,
    label: str,
    llm_calls_per_sample: float,
    sample_count: int,
    tokens_per_sample: int,
    baseline_tokens: int,
    cache_hit_rate: float | None = None,
) -> Scenario:
    total_llm_calls = round(llm_calls_per_sample * sample_count)
    total_tokens = tokens_per_sample * sample_count
    return Scenario(
        key=key,
        label=label,
        llm_calls_per_sample=llm_calls_per_sample,
        total_llm_calls=total_llm_calls,
        tokens_per_sample=tokens_per_sample,
        total_tokens=total_tokens,
        savings_vs_baseline=savings_percentage(
            baseline_tokens=baseline_tokens,
            scenario_tokens=total_tokens,
        ),
        cache_hit_rate=cache_hit_rate,
    )


def analyze_cache_dir(
    cache_dir: Path = DEFAULT_CACHE_DIR,
    *,
    sample_count: int,
    collected_count: int = 0,
) -> TokenUsageReport:
    usage_by_agent: dict[str, AgentUsage] = {}
    observed_prompt_tokens = 0
    observed_response_tokens = 0
    observed_total_tokens = 0
    cache_inputs = cache_files(cache_dir)

    for path in cache_inputs:
        payload = _load_json(path)
        prompt_tokens, response_tokens, total_tokens = _usage_from_payload(payload)
        observed_prompt_tokens += prompt_tokens
        observed_response_tokens += response_tokens
        observed_total_tokens += total_tokens
        agent = detect_agent(_result_text(payload), filename=path.name)
        _add_usage(
            usage_by_agent,
            agent=agent,
            prompt_tokens=prompt_tokens,
            response_tokens=response_tokens,
            total_tokens=total_tokens,
        )

    observed_calls = sum(usage.calls for usage in usage_by_agent.values())
    observed_tokens_per_call = round(observed_total_tokens / observed_calls) if observed_calls else 0
    all_llm_tokens_per_sample = observed_tokens_per_call * 4
    non_llm_tokens_per_sample = round(all_llm_tokens_per_sample * 0.65)
    baseline_total_tokens = all_llm_tokens_per_sample * sample_count

    scenarios = {
        "offline_cache_hit": _scenario(
            key="offline_cache_hit",
            label="离线 cache hit（demo 主路径）",
            llm_calls_per_sample=0,
            sample_count=sample_count,
            tokens_per_sample=0,
            baseline_tokens=baseline_total_tokens,
            cache_hit_rate=1.0,
        ),
        "all_llm_baseline": _scenario(
            key="all_llm_baseline",
            label="全联网 + 全 LLM 基线（理论极值）",
            llm_calls_per_sample=4,
            sample_count=sample_count,
            tokens_per_sample=all_llm_tokens_per_sample,
            baseline_tokens=baseline_total_tokens,
        ),
        "non_llm_first_online": _scenario(
            key="non_llm_first_online",
            label="非 LLM 优先 + 全联网（不命中 cache）",
            llm_calls_per_sample=2.6,
            sample_count=sample_count,
            tokens_per_sample=non_llm_tokens_per_sample,
            baseline_tokens=baseline_total_tokens,
        ),
        "non_llm_first_offline_cache": _scenario(
            key="non_llm_first_offline_cache",
            label="非 LLM 优先 + 离线 cache（当前主路径）",
            llm_calls_per_sample=0,
            sample_count=sample_count,
            tokens_per_sample=0,
            baseline_tokens=baseline_total_tokens,
            cache_hit_rate=1.0,
        ),
    }

    return TokenUsageReport(
        cache_file_count=len(cache_inputs),
        sample_count=sample_count,
        collected_count=collected_count,
        observed_total_tokens=observed_total_tokens,
        observed_prompt_tokens=observed_prompt_tokens,
        observed_response_tokens=observed_response_tokens,
        agent_usage=usage_by_agent,
        scenarios=scenarios,
    )


def _format_int(value: int) -> str:
    return f"{value:,}"


def _format_calls(value: float) -> str:
    numeric = float(value)
    return str(int(numeric)) if numeric.is_integer() else f"{numeric:.1f}"


def _markdown_table(report: TokenUsageReport) -> str:
    rows = [
        f"| 场景 | LLM 调用 / 样本 | tokens / 样本 | 总 tokens（{report.sample_count} 样本） | 相对场景 2 节省 |",
        "|---|---:|---:|---:|---:|",
    ]
    for key in (
        "offline_cache_hit",
        "all_llm_baseline",
        "non_llm_first_online",
        "non_llm_first_offline_cache",
    ):
        scenario = report.scenarios[key]
        rows.append(
            "| "
            f"{scenario.label} | "
            f"{_format_calls(scenario.llm_calls_per_sample)} | "
            f"{_format_int(scenario.tokens_per_sample)} | "
            f"{_format_int(scenario.total_tokens)} | "
            f"{scenario.savings_vs_baseline:.1f}% |"
        )
    return "\n".join(rows)


def _agent_table(report: TokenUsageReport) -> str:
    rows = [
        "| Agent | 观测 cache 调用 | 平均 prompt tokens | 平均 response tokens | 备注 |",
        "|---|---:|---:|---:|---|",
    ]
    notes = {
        "compliance_clean": "D-012 全规则，不应调用 LLM",
        "classify_extract": "实体/风险边界样本使用 LLM fallback",
        "cluster_link": "embedding / 规则优先，LLM 仅作理论对照",
        "report_generate": "报告生成需要 LLM；cache 命中时不联网",
        "report_qa": "质检需要 LLM；cache 命中时不联网",
        "unknown": "cache 不保存 prompt，仅按脱敏输出启发式归类",
    }
    for agent in (*AGENT_ORDER, "unknown"):
        usage = report.agent_usage.get(agent, AgentUsage(agent=agent))
        rows.append(
            "| "
            f"{agent} | "
            f"{usage.calls} | "
            f"{usage.avg_prompt_tokens or '-'} | "
            f"{usage.avg_response_tokens or '-'} | "
            f"{notes.get(agent, '')} |"
        )
    return "\n".join(rows)


def render_markdown(report: TokenUsageReport) -> str:
    return f"""# Day 13 LLM Token 用量分析

## 总览

本项目「非 LLM 优先」双策略下，主链路 demo 路径 **0 token 消耗 / 0 LLM 调用**。本文保留与「全 LLM 方案」对照的离线估算，用于量化「把非大模型能解决的步骤前置」带来的成本节省。

## 数据基础

- LLM cache 文件数：{report.cache_file_count}
- v0 主样本数：{report.sample_count}
- D 轨采集样本数：{report.collected_count if report.collected_count else "当前 base 未检测到 collected/2026-06-01 目录"}
- cache 观测 token：prompt {_format_int(report.observed_prompt_tokens)} / response {_format_int(report.observed_response_tokens)} / total {_format_int(report.observed_total_tokens)}
- Token 数据来源：优先读取 cache `usage.total_tokens`；缺失 usage 时使用 CJK 字符按 1 token、非 CJK 约 4 字符 1 token 的离线估算
- 可复现性：git checkout 内默认只统计已跟踪 cache 文件，忽略本地未提交 cache
- 场景估算假设：场景 2 按 4 次 LLM / 样本建模；场景 3 按 2.6 次 LLM / 样本和场景 2 的 65% tokens 建模，用于答辩量级对照而非线上账单

## 场景对比

{_markdown_table(report)}

## 按 Agent 分解（cache 观测）

cache 不保存 prompt；Agent 归类按脱敏输出关键字启发式估计，不作为精确来源字段。

{_agent_table(report)}

## 结论

> 65 条 v0 demo 数据，主路径 LLM 调用次数 = 0，token 消耗 = 0。相比「每条都打 LLM」的方案省了 100%。这是工程权衡：规则 + 词库 + embedding 把能确定的步骤前置，LLM 只兜底真正需要语义理解的部分——非大模型能解决的，用更省、更快、更可复现的方式解决。

## D 轨采集数据

- `collected/` 数据经 `compliance_clean` 跑全规则路径，理论 LLM 调用为 0。
- 当前分支若未包含 PR-E 的 `data/samples/collected/2026-06-01/`，脚本会把 D 轨样本数记为 0，不伪造采集数量。

## 决策对应

- D-007：离线 LLM 缓存让答辩 demo 不依赖实时供应商、额度和网络波动。
- D-012：合规清洗、去重、聚类等确定性步骤优先走规则 / embedding，减少 LLM 调用面。

## 数据来源

- `data/demo/llm_cache/`
- `data/samples/v0/v0.json`
- `docs/decisions.md` D-007 / D-012
- 本文由 `scripts/analyze_token_usage.py` 离线扫描生成
"""


def _contains_secret_marker(text: str) -> bool:
    pattern = re.compile(r"sk-[a-zA-Z0-9]{20,}|ep-[0-9]{14,}|api[_-]?key|bearer|OPENAI", re.IGNORECASE)
    return pattern.search(text) is not None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Analyze offline LLM cache token usage.")
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE_DIR)
    parser.add_argument("--v0-path", type=Path, default=DEFAULT_V0_PATH)
    parser.add_argument("--collected-dir", type=Path, default=DEFAULT_COLLECTED_DIR)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_PATH)
    parser.add_argument("--print-json", action="store_true")
    args = parser.parse_args(argv)

    report = analyze_cache_dir(
        args.cache_dir,
        sample_count=_sample_count(args.v0_path),
        collected_count=_collected_count(args.collected_dir),
    )
    markdown = render_markdown(report)
    if _contains_secret_marker(markdown):
        raise RuntimeError("generated token usage doc contains a secret-like marker")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(markdown, encoding="utf-8")

    if args.print_json:
        print(json.dumps(report, default=lambda obj: obj.__dict__, ensure_ascii=False, indent=2))
    else:
        print(f"wrote {args.output}")
        print(
            f"cache_files={report.cache_file_count} "
            f"samples={report.sample_count} "
            f"observed_tokens={report.observed_total_tokens}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
