from __future__ import annotations

import subprocess
import sys
from pathlib import Path

from scripts import day7_stability_check

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def test_signature_ignores_volatile_ids_and_keeps_counts() -> None:
    data = {
        "entities": [
            {
                "id": "entity-random",
                "type": "account",
                "valueMasked": "wx_****",
                "confidence": 0.9,
            }
        ],
        "relations": [
            {
                "id": "relation-random",
                "relationType": "lures_to",
                "confidence": 0.8,
            }
        ],
        "riskFindings": [
            {
                "id": "risk-random",
                "riskType": "fraud_traffic",
                "riskLevel": "high",
            }
        ],
        "clusters": [
            {
                "id": "cluster-random",
                "clusterType": "same_account",
                "memberIds": ["entity-random", "entity-other"],
                "summary": "同账号链族",
                "confidence": 0.8,
            }
        ],
        "evidenceItems": [
            {
                "id": "evidence-random",
                "quoteMasked": "联系 wx_****",
                "evidenceType": "source_quote",
            }
        ],
        "report": {
            "id": "report-random",
            "title": "疑似诈骗引流风险分析报告",
            "sections": [
                {
                    "heading": "风险摘要",
                    "body": "发现风险。",
                    "evidenceIds": ["evidence-random"],
                }
            ],
            "evidenceIds": ["evidence-random"],
        },
    }

    signature = day7_stability_check.result_signature(data)

    assert signature == {
        "entityCount": 1,
        "entityTypes": ["account"],
        "relationCount": 1,
        "relationTypes": ["lures_to"],
        "riskCount": 1,
        "riskLevels": ["high"],
        "riskTypes": ["fraud_traffic"],
        "clusters": [
            {
                "clusterType": "same_account",
                "memberCount": 2,
            }
        ],
        "reportTitle": "疑似诈骗引流风险分析报告",
        "reportEvidenceKeys": ["source_quote:联系 wx_****"],
        "sectionSummaries": [
            {
                "heading": "风险摘要",
                "body": "发现风险。",
                "evidenceKeys": ["source_quote:联系 wx_****"],
            }
        ],
    }


def test_count_stub_reports_detects_day5_title() -> None:
    assert day7_stability_check.is_stub_report({"title": "Day 5 试运行报告"})
    assert not day7_stability_check.is_stub_report(
        {"title": "疑似诈骗引流风险分析报告"}
    )


def test_count_stub_reports_detects_merged_day5_section_body() -> None:
    report = {
        "title": "批量情报风险分析报告",
        "sections": [
            {
                "heading": "风险摘要",
                "body": "共发现 1 个实体、1 个风险点。",
                "evidenceIds": ["evidence-001"],
            }
        ],
    }

    assert day7_stability_check.is_stub_report(report)


def test_llm_models_summary_reports_runtime_models() -> None:
    models = day7_stability_check.llm_models_summary()

    assert set(models) == {"classifyExtract", "reportGenerate"}
    assert all(isinstance(value, str) and value for value in models.values())


def test_script_can_run_directly_from_project_root() -> None:
    result = subprocess.run(
        [sys.executable, "scripts/day7_stability_check.py", "--help"],
        cwd=PROJECT_ROOT,
        check=False,
        capture_output=True,
        text=True,
    )

    assert result.returncode == 0
    assert "Run Day 7 stability checks." in result.stdout


def test_script_rejects_zero_runs() -> None:
    result = subprocess.run(
        [sys.executable, "scripts/day7_stability_check.py", "--runs", "0"],
        cwd=PROJECT_ROOT,
        check=False,
        capture_output=True,
        text=True,
    )

    assert result.returncode != 0
    assert "--runs must be >= 1" in result.stderr
