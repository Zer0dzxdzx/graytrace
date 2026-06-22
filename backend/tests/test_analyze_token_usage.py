from __future__ import annotations

import json
from pathlib import Path

from scripts.analyze_token_usage import (
    AgentUsage,
    Scenario,
    analyze_cache_dir,
    cache_files,
    detect_agent,
    estimate_tokens,
    render_markdown,
    savings_percentage,
)
from scripts.perf_benchmark import cache_file_count


def _write_cache_file(
    cache_dir: Path,
    name: str,
    *,
    result_text: str = "{}",
    usage: dict[str, int] | None = None,
) -> None:
    payload: dict[str, object] = {
        "metadata": {"model": "demo-model"},
        "result": {"text": result_text},
    }
    if usage is not None:
        payload["usage"] = usage
    (cache_dir / f"{name}.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def test_token_estimate_chinese_chars() -> None:
    assert estimate_tokens("合规清洗任务") == 6


def test_agent_keyword_detection() -> None:
    assert detect_agent("请完成实体抽取，并输出风险分类 JSON") == "classify_extract"


def test_report_text_with_redaction_word_is_not_compliance_clean() -> None:
    text = '{"title":"可疑交易风险分析报告","sections":[{"body":"已脱敏展示证据"}]}'

    assert detect_agent(text) == "report_generate"


def test_zero_calls_in_offline_scenario(tmp_path: Path) -> None:
    _write_cache_file(
        tmp_path,
        "a" * 64,
        usage={"prompt_tokens": 20, "completion_tokens": 10, "total_tokens": 30},
    )

    report = analyze_cache_dir(tmp_path, sample_count=65)
    offline = report.scenarios["offline_cache_hit"]

    assert offline.llm_calls_per_sample == 0
    assert offline.total_llm_calls == 0
    assert offline.total_tokens == 0
    assert offline.cache_hit_rate == 1.0


def test_savings_percentage_calculation() -> None:
    assert savings_percentage(baseline_tokens=1000, scenario_tokens=0) == 100.0
    assert savings_percentage(baseline_tokens=1000, scenario_tokens=250) == 75.0


def test_analyze_cache_uses_usage_when_available(tmp_path: Path) -> None:
    _write_cache_file(
        tmp_path,
        "b" * 64,
        result_text='{"entities": []}',
        usage={"prompt_tokens": 120, "completion_tokens": 40, "total_tokens": 160},
    )

    report = analyze_cache_dir(tmp_path, sample_count=2)

    assert report.cache_file_count == 1
    assert report.observed_total_tokens == 160
    assert report.agent_usage["classify_extract"] == AgentUsage(
        agent="classify_extract",
        calls=1,
        prompt_tokens=120,
        response_tokens=40,
        total_tokens=160,
    )
    assert isinstance(report.scenarios["all_llm_baseline"], Scenario)


def test_render_markdown_handles_integer_call_counts(tmp_path: Path) -> None:
    _write_cache_file(
        tmp_path,
        "c" * 64,
        usage={"prompt_tokens": 80, "completion_tokens": 20, "total_tokens": 100},
    )

    markdown = render_markdown(analyze_cache_dir(tmp_path, sample_count=1))

    assert "离线 cache hit" in markdown
    assert "| 全联网 + 全 LLM 基线" in markdown


def test_perf_cache_file_count_counts_json_only(tmp_path: Path) -> None:
    (tmp_path / "a.json").write_text("{}", encoding="utf-8")
    (tmp_path / "b.txt").write_text("{}", encoding="utf-8")

    assert cache_file_count(tmp_path) == 1


def test_cache_files_uses_tracked_files_when_git_available(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    cache_dir = repo / "data" / "demo" / "llm_cache"
    cache_dir.mkdir(parents=True)
    tracked = cache_dir / f"{'d' * 64}.json"
    untracked = cache_dir / f"{'e' * 64}.json"
    tracked.write_text("{}", encoding="utf-8")
    untracked.write_text("{}", encoding="utf-8")

    import subprocess

    subprocess.run(["git", "init"], cwd=repo, check=True, stdout=subprocess.DEVNULL)
    subprocess.run(["git", "add", str(tracked.relative_to(repo))], cwd=repo, check=True)

    assert cache_files(cache_dir, project_root=repo) == [tracked.resolve()]


def test_render_markdown_does_not_include_cache_payload_text(tmp_path: Path) -> None:
    _write_cache_file(
        tmp_path,
        "f" * 64,
        result_text="bearer secret should stay out of generated docs",
        usage={"prompt_tokens": 10, "completion_tokens": 20, "total_tokens": 30},
    )

    markdown = render_markdown(analyze_cache_dir(tmp_path, sample_count=1))

    assert "bearer secret" not in markdown.lower()
