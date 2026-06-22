from __future__ import annotations

import json
from pathlib import Path

from scripts import audit_llm_cache_quality


def _write_cache(path: Path, cache_id: str, result_text: str) -> None:
    path.mkdir(parents=True, exist_ok=True)
    (path / f"{cache_id}.json").write_text(
        json.dumps(
            {
                "result": {"text": result_text},
                "metadata": {"model": "test-model"},
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )


def test_audit_cache_flags_keyword_risk_type_mismatch(tmp_path: Path) -> None:
    cache_dir = tmp_path / "llm_cache"
    _write_cache(
        cache_dir,
        "misclassified-tool",
        json.dumps(
            {
                "entities": [{"type": "tool", "valueMasked": "专用 App"}],
                "riskFinding": {
                    "riskType": "fraud_traffic",
                    "riskLevel": "high",
                    "confidence": 0.9,
                },
            },
            ensure_ascii=False,
        ),
    )

    summary = audit_llm_cache_quality.audit_cache_quality(cache_dir)

    assert summary.scanned == 1
    assert [item.cache_id for item in summary.suspicious] == ["misclassified-tool"]
    assert summary.suspicious[0].matched_keyword == "专用 App"
    assert summary.suspicious[0].predicted == "fraud_traffic"
    assert summary.suspicious[0].expected == "tool_trade"


def test_audit_cache_reports_zero_for_clean_cache(tmp_path: Path) -> None:
    cache_dir = tmp_path / "llm_cache"
    _write_cache(
        cache_dir,
        "clean-fraud",
        json.dumps(
            {
                "entities": [{"type": "group", "valueMasked": "群入口"}],
                "riskFinding": {
                    "riskType": "fraud_traffic",
                    "riskLevel": "high",
                    "confidence": 0.9,
                },
            },
            ensure_ascii=False,
        ),
    )

    summary = audit_llm_cache_quality.audit_cache_quality(cache_dir)

    assert summary.scanned == 1
    assert summary.suspicious == []


def test_v0_cache_coverage_lists_missing_classify_and_report_keys(
    tmp_path: Path,
    monkeypatch,
) -> None:
    samples_path = tmp_path / "v0.json"
    samples_path.write_text(
        json.dumps(
            [
                {
                    "id": "intel-test",
                    "content": "资料费先转 6228****9012，助理核到账后再把正式群入口发你。",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(
        audit_llm_cache_quality.classify_extract,
        "resolve_llm_model",
        lambda: "test-model",
    )
    monkeypatch.setattr(
        audit_llm_cache_quality.report_generate,
        "resolve_llm_model",
        lambda: "test-model",
    )

    coverage = audit_llm_cache_quality.audit_v0_cache_coverage(
        samples_path=samples_path,
        cache_dir=tmp_path / "llm_cache",
    )

    assert coverage.total == 1
    assert coverage.classify_hits == 0
    assert coverage.report_hits == 0
    assert coverage.missing_classify[0].intel_id == "intel-test"
    assert coverage.missing_report[0].intel_id == "intel-test"
    assert len(coverage.missing_classify[0].cache_key) == 64
    assert len(coverage.missing_report[0].cache_key) == 64
