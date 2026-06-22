from __future__ import annotations

import argparse
import json
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

# .env is loaded only in main(); imports stay side-effect free for pytest.
from backend.agents import classify_extract, report_generate  # noqa: E402
from backend.core.llm import DEFAULT_CACHE_DIR, hash_input  # noqa: E402
from scripts import seed_llm_cache  # noqa: E402

DEFAULT_SAMPLES_PATH = PROJECT_ROOT / "data" / "samples" / "v0" / "v0.json"
DEFAULT_REPORT_PATH = PROJECT_ROOT / "docs" / "Day13-cache-quality-audit.md"
SEED_PARAMS = {"temperature": 0}

HEURISTIC_KEYWORD_RULES = {
    "tool_trade": ["专用 App", "外挂", "脚本", "破解版", "自动化工具", "辅助器"],
    "account_trade": ["收号", "出号", "实名号", "白号", "买号", "卖号"],
    "fraud_traffic": ["资料费", "导师", "助理", "群入口", "引流", "推广"],
    "cheating": ["代写", "代考", "答案", "包过"],
    "job_scam": ["日结", "兼职", "刷单", "返佣"],
}


@dataclass(frozen=True)
class SuspiciousCacheEntry:
    cache_id: str
    content_preview: str
    matched_keyword: str
    predicted: str
    expected: str
    severity: str = "high"


@dataclass(frozen=True)
class CacheQualitySummary:
    cache_dir: str
    scanned: int
    parse_errors: list[str]
    suspicious: list[SuspiciousCacheEntry]


@dataclass(frozen=True)
class MissingCacheKey:
    intel_id: str
    stage: str
    cache_key: str


@dataclass(frozen=True)
class CacheCoverageSummary:
    cache_dir: str
    samples_path: str
    total: int
    classify_hits: int
    report_hits: int
    missing_classify: list[MissingCacheKey]
    missing_report: list[MissingCacheKey]


@dataclass(frozen=True)
class AuditSummary:
    quality: CacheQualitySummary
    coverage: CacheCoverageSummary


def _load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _load_samples(samples_path: Path) -> list[dict[str, Any]]:
    payload = _load_json(samples_path)
    if not isinstance(payload, list):
        raise ValueError(f"samples file must contain a JSON array: {samples_path}")
    return [item for item in payload if isinstance(item, dict)]


def _json_strings(value: Any) -> list[str]:
    strings: list[str] = []
    if isinstance(value, str):
        strings.append(value)
        try:
            nested = json.loads(value)
        except json.JSONDecodeError:
            return strings
        strings.extend(_json_strings(nested))
    elif isinstance(value, dict):
        for child in value.values():
            strings.extend(_json_strings(child))
    elif isinstance(value, list):
        for child in value:
            strings.extend(_json_strings(child))
    return strings


def _risk_types(value: Any) -> list[str]:
    found: list[str] = []
    if isinstance(value, dict):
        for key, child in value.items():
            if key in {"riskType", "risk_type"} and isinstance(child, str):
                found.append(child)
            found.extend(_risk_types(child))
    elif isinstance(value, list):
        for child in value:
            found.extend(_risk_types(child))
    elif isinstance(value, str):
        try:
            nested = json.loads(value)
        except json.JSONDecodeError:
            return found
        found.extend(_risk_types(nested))
    return found


def _cache_result_text(payload: Any) -> str:
    if not isinstance(payload, dict):
        return ""
    result = payload.get("result")
    if not isinstance(result, dict):
        return ""
    text = result.get("text")
    return text if isinstance(text, str) else ""


def _content_preview(text: str, limit: int = 80) -> str:
    normalized = " ".join(text.split())
    return normalized[:limit]


def _first_predicted_risk_type(payload: Any) -> str:
    risk_types = _risk_types(payload)
    return risk_types[0] if risk_types else "unknown"


def _first_matching_keyword(text: str) -> tuple[str, str] | None:
    for expected, keywords in HEURISTIC_KEYWORD_RULES.items():
        for keyword in keywords:
            if keyword in text:
                return keyword, expected
    return None


def _suspicious_entry(path: Path, payload: Any) -> SuspiciousCacheEntry | None:
    predicted = _first_predicted_risk_type(payload)
    if predicted == "unknown":
        return None
    text = _cache_result_text(payload) or "\n".join(_json_strings(payload))
    match = _first_matching_keyword(text)
    if match is None:
        return None
    keyword, expected = match
    if predicted == expected:
        return None
    return SuspiciousCacheEntry(
        cache_id=path.stem,
        content_preview=_content_preview(text),
        matched_keyword=keyword,
        predicted=predicted,
        expected=expected,
    )


def audit_cache_quality(cache_dir: str | Path = DEFAULT_CACHE_DIR) -> CacheQualitySummary:
    cache_path = Path(cache_dir)
    files = sorted(cache_path.glob("*.json")) if cache_path.exists() else []
    suspicious: list[SuspiciousCacheEntry] = []
    parse_errors: list[str] = []
    for path in files:
        try:
            payload = _load_json(path)
        except (OSError, json.JSONDecodeError) as exc:
            parse_errors.append(f"{path.name}: {exc}")
            continue
        entry = _suspicious_entry(path, payload)
        if entry is not None:
            suspicious.append(entry)
    return CacheQualitySummary(
        cache_dir=str(cache_path),
        scanned=len(files),
        parse_errors=parse_errors,
        suspicious=suspicious,
    )


def _classify_key(clean_intel: Any) -> str:
    return seed_llm_cache._cache_key_for_clean_intel(clean_intel)


def _report_key(
    entities: list[Any],
    risk_findings: list[Any],
    evidence_items: list[Any],
) -> str:
    return seed_llm_cache._cache_key_for_report(
        entities,
        risk_findings,
        evidence_items,
    )


def audit_v0_cache_coverage(
    *,
    samples_path: str | Path = DEFAULT_SAMPLES_PATH,
    cache_dir: str | Path = DEFAULT_CACHE_DIR,
) -> CacheCoverageSummary:
    samples_file = Path(samples_path)
    cache_path = Path(cache_dir)
    samples = _load_samples(samples_file)
    classify_hits = 0
    report_hits = 0
    missing_classify: list[MissingCacheKey] = []
    missing_report: list[MissingCacheKey] = []

    for index, sample in enumerate(samples):
        intel_id = str(sample.get("id") or f"sample-{index + 1:03d}")
        clean_intel = seed_llm_cache._clean_intel_from_sample(sample, index)
        classify_key = _classify_key(clean_intel)
        if (cache_path / f"{classify_key}.json").exists():
            classify_hits += 1
        else:
            missing_classify.append(
                MissingCacheKey(
                    intel_id=intel_id,
                    stage="classify_extract",
                    cache_key=classify_key,
                )
            )

        entities, risk_findings, evidence_items = classify_extract.run(
            [clean_intel],
            llm_enabled=True,
            llm_allow_network=False,
            llm_model=classify_extract.resolve_llm_model(),
            llm_cache_dir=cache_path,
        )
        report_key = _report_key(entities, risk_findings, evidence_items)
        if (cache_path / f"{report_key}.json").exists():
            report_hits += 1
        else:
            missing_report.append(
                MissingCacheKey(
                    intel_id=intel_id,
                    stage="report_generate",
                    cache_key=report_key,
                )
            )

    return CacheCoverageSummary(
        cache_dir=str(cache_path),
        samples_path=str(samples_file),
        total=len(samples),
        classify_hits=classify_hits,
        report_hits=report_hits,
        missing_classify=missing_classify,
        missing_report=missing_report,
    )


def run_audit(
    *,
    cache_dir: str | Path = DEFAULT_CACHE_DIR,
    samples_path: str | Path = DEFAULT_SAMPLES_PATH,
) -> AuditSummary:
    return AuditSummary(
        quality=audit_cache_quality(cache_dir),
        coverage=audit_v0_cache_coverage(
            samples_path=samples_path,
            cache_dir=cache_dir,
        ),
    )


def _entry_to_dict(entry: SuspiciousCacheEntry) -> dict[str, str]:
    return {
        "cache_id": entry.cache_id,
        "contentPreview": entry.content_preview,
        "matchedKeyword": entry.matched_keyword,
        "predicted": entry.predicted,
        "expected": entry.expected,
        "severity": entry.severity,
    }


def _missing_to_dict(entry: MissingCacheKey) -> dict[str, str]:
    return {
        "intelId": entry.intel_id,
        "stage": entry.stage,
        "cacheKey": entry.cache_key,
    }


def _summary_to_dict(summary: AuditSummary) -> dict[str, Any]:
    return {
        "cacheQuality": {
            "cacheDir": summary.quality.cache_dir,
            "scanned": summary.quality.scanned,
            "parseErrors": summary.quality.parse_errors,
            "suspiciousCount": len(summary.quality.suspicious),
            "suspicious": [_entry_to_dict(item) for item in summary.quality.suspicious],
        },
        "v0CacheCoverage": {
            "cacheDir": summary.coverage.cache_dir,
            "samplesPath": summary.coverage.samples_path,
            "total": summary.coverage.total,
            "classifyHits": summary.coverage.classify_hits,
            "reportHits": summary.coverage.report_hits,
            "missingClassify": [
                _missing_to_dict(item) for item in summary.coverage.missing_classify
            ],
            "missingReport": [
                _missing_to_dict(item) for item in summary.coverage.missing_report
            ],
        },
    }


def _markdown_table_row(values: list[str]) -> str:
    return "| " + " | ".join(value.replace("\n", " ") for value in values) + " |"


def render_markdown(summary: AuditSummary, top_n: int = 20) -> str:
    lines = [
        "# Day 13 LLM Cache Quality Audit",
        "",
        f"总计扫描：{summary.quality.scanned} 条",
        f"可疑条目：{len(summary.quality.suspicious)} 条",
        f"解析错误：{len(summary.quality.parse_errors)} 条",
        "",
        "## Top-N 可疑条目",
        "",
        _markdown_table_row(
            ["cache_id", "content 前 80 字", "matched keyword", "predicted", "expected", "严重度"]
        ),
        "|---|---|---|---|---|---|",
    ]
    for entry in summary.quality.suspicious[:top_n]:
        lines.append(
            _markdown_table_row(
                [
                    entry.cache_id,
                    entry.content_preview,
                    f'"{entry.matched_keyword}"',
                    entry.predicted,
                    entry.expected,
                    entry.severity,
                ]
            )
        )
    if not summary.quality.suspicious:
        lines.append(_markdown_table_row(["-", "无", "-", "-", "-", "-"]))

    coverage = summary.coverage
    lines.extend(
        [
            "",
            "## v0 LLM Cache 覆盖",
            "",
            f"v0 样本总数：{coverage.total} 条",
            f"classify_extract 命中：{coverage.classify_hits}/{coverage.total}",
            f"report_generate 命中：{coverage.report_hits}/{coverage.total}",
            "",
            "## Day 14 待 reseed",
            "",
            _markdown_table_row(["intel_id", "stage", "cache_key"]),
            "|---|---|---|",
        ]
    )
    missing_items = [*coverage.missing_classify, *coverage.missing_report]
    if missing_items:
        for item in missing_items:
            lines.append(
                _markdown_table_row([item.intel_id, item.stage, item.cache_key])
            )
    else:
        lines.append(_markdown_table_row(["-", "无", "-"]))

    if summary.quality.parse_errors:
        lines.extend(["", "## Parse Errors", ""])
        for error in summary.quality.parse_errors:
            lines.append(f"- `{error}`")

    lines.append("")
    return "\n".join(lines)


def _parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Audit offline LLM cache quality and v0 cache-key coverage.",
    )
    parser.add_argument("--cache-dir", type=Path, default=Path(DEFAULT_CACHE_DIR))
    parser.add_argument("--samples", type=Path, default=DEFAULT_SAMPLES_PATH)
    parser.add_argument("--report", type=Path, default=DEFAULT_REPORT_PATH)
    parser.add_argument("--top-n", type=int, default=20)
    parser.add_argument(
        "--json",
        action="store_true",
        help="Print JSON instead of the markdown summary.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    load_dotenv(PROJECT_ROOT / ".env")
    args = _parse_args(argv)
    summary = run_audit(cache_dir=args.cache_dir, samples_path=args.samples)
    markdown = render_markdown(summary, top_n=args.top_n)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(markdown, encoding="utf-8")

    if args.json:
        print(json.dumps(_summary_to_dict(summary), ensure_ascii=False, indent=2))
    else:
        print(markdown)

    return 1 if summary.quality.parse_errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
