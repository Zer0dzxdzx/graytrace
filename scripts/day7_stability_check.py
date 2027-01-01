from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path
from typing import Any
from unittest.mock import patch

from dotenv import load_dotenv
from fastapi.testclient import TestClient

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

# 注意：.env 在 main() 里加载，不在模块导入期——避免 import 本模块即污染 os.environ。
# backend.* 在导入期不读 os.environ（resolve_llm_model 是运行期函数），故此处导入无需先加载。

from backend.main import app
from backend.agents import classify_extract, report_generate
from backend.agents.report_generate import DETAIL_HEADING_SUFFIX, is_rule_report
from backend.lexicon import candidates

DEFAULT_SAMPLES_PATH = PROJECT_ROOT / "data" / "samples" / "v0" / "v0.json"
DEFAULT_CACHE_DIR = PROJECT_ROOT / "data" / "demo" / "llm_cache"


def load_samples(samples_path: Path) -> list[dict[str, Any]]:
    payload = json.loads(samples_path.read_text(encoding="utf-8"))
    if not isinstance(payload, list):
        raise ValueError(f"samples file must contain a JSON array: {samples_path}")
    return [item for item in payload if isinstance(item, dict)]


def request_payload(sample: dict[str, Any]) -> dict[str, Any]:
    return {
        "content": sample["content"],
        "sourceType": sample.get("sourceType", "simulated"),
        "createdAt": sample.get("createdAt", "2026-05-26T10:00:00Z"),
    }


def _sorted_values(items: list[dict[str, Any]], field: str) -> list[str]:
    return sorted({str(item[field]) for item in items if item.get(field) is not None})


def _evidence_key_map(data: dict[str, Any]) -> dict[str, str]:
    evidence_items = data.get("evidenceItems") or []
    return {
        str(item["id"]): (
            f"{item.get('evidenceType', 'unknown')}:"
            f"{item.get('quoteMasked', '')}"
        )
        for item in evidence_items
        if isinstance(item, dict) and item.get("id") is not None
    }


def _evidence_keys(
    evidence_ids: list[Any],
    evidence_by_id: dict[str, str],
) -> list[str]:
    return sorted(
        evidence_by_id.get(str(evidence_id), str(evidence_id))
        for evidence_id in evidence_ids
    )


def _stable_heading(heading: str) -> str:
    """「情报 <id> 明细」里的 id 每次运行都是新的，比较时去掉。"""
    return DETAIL_HEADING_SUFFIX.strip() if heading.endswith(DETAIL_HEADING_SUFFIX) else heading


def result_signature(data: dict[str, Any]) -> dict[str, Any]:
    entities = data.get("entities") or []
    relations = data.get("relations") or []
    risks = data.get("riskFindings") or []
    clusters = data.get("clusters") or []
    report = data.get("report") or {}
    sections = report.get("sections") or []
    evidence_by_id = _evidence_key_map(data)
    return {
        "entityCount": len(entities),
        "entityTypes": _sorted_values(entities, "type"),
        "relationCount": len(relations),
        "relationTypes": _sorted_values(relations, "relationType"),
        "riskCount": len(risks),
        "riskLevels": _sorted_values(risks, "riskLevel"),
        "riskTypes": _sorted_values(risks, "riskType"),
        "clusters": sorted(
            [
                {
                    "clusterType": str(cluster.get("clusterType")),
                    "memberCount": len(cluster.get("memberIds", [])),
                }
                for cluster in clusters
                if isinstance(cluster, dict)
            ],
            key=lambda item: (item["clusterType"], item["memberCount"]),
        ),
        "reportTitle": report.get("title"),
        "reportEvidenceKeys": _evidence_keys(
            report.get("evidenceIds", []),
            evidence_by_id,
        ),
        "sectionSummaries": [
            {
                "heading": _stable_heading(str(section.get("heading"))),
                "body": str(section.get("body")),
                "evidenceKeys": _evidence_keys(
                    section.get("evidenceIds", []),
                    evidence_by_id,
                ),
            }
            for section in sections
            if isinstance(section, dict) and section.get("heading") is not None
        ],
    }


def cache_file_count(cache_dir: Path) -> int:
    return len(list(cache_dir.glob("*.json"))) if cache_dir.exists() else 0


def llm_models_summary() -> dict[str, str]:
    return {
        "classifyExtract": classify_extract.resolve_llm_model(),
        "reportGenerate": report_generate.resolve_llm_model(),
    }


def run_once(client: TestClient, samples: list[dict[str, Any]]) -> dict[str, Any]:
    failures: list[str] = []
    # 没有可用的大模型回答、改由规则写的报告。只报数，不算检查失败
    rule_reports: list[str] = []
    signatures: dict[str, dict[str, Any]] = {}
    for index, sample in enumerate(samples, start=1):
        sample_id = str(sample.get("id") or f"sample-{index:03d}")
        response = client.post("/api/analyze/run", json=[request_payload(sample)])
        if response.status_code != 200:
            failures.append(f"{sample_id}: HTTP {response.status_code}")
            continue
        body = response.json()
        if body.get("ok") is not True:
            failures.append(f"{sample_id}: ok=false")
            continue
        data = body["data"]
        report = data.get("report")
        if not report or not report.get("sections"):
            failures.append(f"{sample_id}: missing report sections")
            continue
        if is_rule_report(report):
            rule_reports.append(sample_id)
        signatures[sample_id] = result_signature(data)
    return {
        "failures": failures,
        "ruleReports": rule_reports,
        "signatures": signatures,
    }


def run_batch_once(client: TestClient, samples: list[dict[str, Any]]) -> dict[str, Any]:
    response = client.post(
        "/api/analyze/run",
        json=[request_payload(sample) for sample in samples],
    )
    if response.status_code != 200:
        return {
            "failures": [f"batch: HTTP {response.status_code}"],
            "ruleReports": [],
            "signature": {},
        }
    body = response.json()
    if body.get("ok") is not True:
        return {"failures": ["batch: ok=false"], "ruleReports": [], "signature": {}}
    data = body["data"]
    report = data.get("report")
    failures = (
        []
        if report and report.get("sections")
        else ["batch: missing report sections"]
    )
    return {
        "failures": failures,
        "ruleReports": ["batch"] if report and is_rule_report(report) else [],
        "signature": result_signature(data),
    }


def stability_summary(
    *,
    samples_path: Path = DEFAULT_SAMPLES_PATH,
    cache_dir: Path = DEFAULT_CACHE_DIR,
    runs: int = 3,
    include_batch: bool = True,
) -> dict[str, Any]:
    if runs < 1:
        raise ValueError("--runs must be >= 1")
    samples = load_samples(samples_path)
    client = TestClient(app)
    cache_before = cache_file_count(cache_dir)
    run_results = [run_once(client, samples) for _ in range(runs)]
    batch_results = (
        [run_batch_once(client, samples) for _ in range(runs)] if include_batch else []
    )
    cache_after = cache_file_count(cache_dir)
    first_signatures = run_results[0]["signatures"] if run_results else {}
    first_batch_signature = batch_results[0]["signature"] if batch_results else {}
    stable = all(result["signatures"] == first_signatures for result in run_results)
    batch_stable = all(
        result["signature"] == first_batch_signature for result in batch_results
    )
    failures = [
        failure
        for result in [*run_results, *batch_results]
        for failure in result["failures"]
    ]
    rule_reports = [
        sample_id
        for result in [*run_results, *batch_results]
        for sample_id in result["ruleReports"]
    ]
    return {
        "samples": len(samples),
        "runs": runs,
        "includeBatch": include_batch,
        "llmModels": llm_models_summary(),
        "cacheFilesBefore": cache_before,
        "cacheFilesAfter": cache_after,
        "cacheFilesAdded": cache_after - cache_before,
        "stable": stable,
        "batchStable": batch_stable,
        "failures": failures,
        "ruleReports": rule_reports,
        "ruleReportCount": len(rule_reports),
        "runResults": run_results,
        "batchResults": batch_results,
    }


def main() -> int:
    # CLI 入口：稳定性跑真 pipeline，cache key 依赖 LLM_MODEL，运行前必须加载 .env。
    load_dotenv(PROJECT_ROOT / ".env")
    parser = argparse.ArgumentParser(description="Run Day 7 stability checks.")
    parser.add_argument("--samples", type=Path, default=DEFAULT_SAMPLES_PATH)
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE_DIR)
    parser.add_argument("--runs", type=int, default=3)
    parser.add_argument("--no-batch", action="store_true")
    args = parser.parse_args()

    # 检查会真跑抽取，新词记到临时文件里，不进待审词库
    with (
        tempfile.TemporaryDirectory() as scratch,
        patch.object(candidates, "PENDING_PATH", Path(scratch) / "_pending.json"),
    ):
        summary = stability_summary(
            samples_path=args.samples,
            cache_dir=args.cache_dir,
            runs=args.runs,
            include_batch=not args.no_batch,
        )
    print(json.dumps(summary, ensure_ascii=False, indent=2, sort_keys=True))
    checks_pass = (
        not summary["failures"]
        and summary["stable"]
        and summary["batchStable"]
    )
    return 0 if checks_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())
