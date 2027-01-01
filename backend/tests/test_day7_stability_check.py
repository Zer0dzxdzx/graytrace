from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

from backend.agents import report_generate
from backend.lexicon import candidates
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


def test_signature_ignores_the_message_id_in_detail_headings() -> None:
    def signature(heading: str) -> dict[str, object]:
        section = {"heading": heading, "body": "没有判出风险。", "evidenceIds": []}
        return day7_stability_check.result_signature({"report": {"sections": [section]}})

    assert signature("情报 a1 明细") == signature("情报 b2 明细")
    assert signature("风险摘要 1") != signature("风险摘要 2")


def _rule_body() -> str:
    return report_generate.run([], [], []).sections[0].body


def test_rule_report_is_told_apart_from_model_report() -> None:
    rule_report = report_generate.run([], [], []).model_dump(by_alias=True)

    assert report_generate.is_rule_report(rule_report)
    assert not report_generate.is_rule_report(
        {
            "title": "疑似诈骗引流风险分析报告",
            "sections": [{"heading": "风险摘要", "body": "发现风险。"}],
        }
    )


def test_merged_report_with_one_rule_section_counts_as_rule_report() -> None:
    assert report_generate.is_rule_report(
        {
            "title": report_generate.BATCH_REPORT_TITLE,
            "sections": [
                {"heading": "风险摘要 1", "body": "发现风险。"},
                {"heading": "风险摘要 2", "body": _rule_body()},
            ],
        }
    )


def test_rule_written_details_do_not_make_a_model_report_a_rule_report() -> None:
    assert not report_generate.is_rule_report(
        {
            "title": "批量风险研判",
            "sections": [
                {"heading": "风险摘要", "body": "发现风险。"},
                {"heading": "情报 intel-001 明细", "body": _rule_body()},
            ],
        }
    )


def test_stability_run_lists_samples_without_a_model_report(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.delenv("LLM_CACHE_DIR", raising=False)
    monkeypatch.delenv("LLM_ALLOW_NETWORK", raising=False)
    samples_path = tmp_path / "samples.json"
    samples_path.write_text(
        json.dumps([{"id": "sample-a", "content": "老师带单，先加 wx_****abc 进群"}]),
        encoding="utf-8",
    )

    summary = day7_stability_check.stability_summary(
        samples_path=samples_path, cache_dir=tmp_path, runs=1
    )

    assert summary["failures"] == []
    assert summary["ruleReports"] == ["sample-a", "batch"]
    assert summary["ruleReportCount"] == 2


def test_script_keeps_sample_words_out_of_the_review_queue(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    real_path = candidates.PENDING_PATH
    used: list[Path] = []

    def fake_summary(**kwargs: object) -> dict[str, object]:
        used.append(candidates.PENDING_PATH)
        # 有规则写的报告不算检查失败
        return {"failures": [], "ruleReports": ["sample-a"], "stable": True, "batchStable": True}

    monkeypatch.setattr(day7_stability_check, "load_dotenv", lambda *args: None)
    monkeypatch.setattr(day7_stability_check, "stability_summary", fake_summary)
    monkeypatch.setattr(sys, "argv", ["day7_stability_check.py"])

    assert day7_stability_check.main() == 0
    assert used != [real_path]
    assert candidates.PENDING_PATH == real_path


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
