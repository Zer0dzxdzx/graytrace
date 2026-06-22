from __future__ import annotations

import json
from pathlib import Path

import pytest

from backend.agents.classify_extract import run
from backend.evaluation.slang_recognition import (
    SlangRecognitionMetrics,
    build_clean_intels,
    compute_slang_metrics,
    load_lexicon_canonical_map,
    load_slang_cases,
    run_slang_recognition_evaluation,
)
from contracts.enums import EntityType, EvidenceType, SourceType
from contracts.models import Entity, EvidenceItem
from scripts.evaluate_slang_recognition import main as slang_eval_main


EVAL_PATH = Path("data/eval/slang_recognition_cases.jsonl")


def _write_cases(path: Path) -> None:
    rows = [
        {
            "id": "case-001",
            "content": "老师带你看纯 C 源，首单体验后进群。",
            "sourceType": "simulated",
            "createdAt": "2026-06-09T08:00:00Z",
            "expectedSlang": ["老师带", "纯C源", "首单"],
            "allowedSlang": [],
        },
        {
            "id": "case-002",
            "content": "群众讨论普通学习机会和资料整理。",
            "sourceType": "public_sample",
            "createdAt": "2026-06-09T08:01:00Z",
            "expectedSlang": [],
            "allowedSlang": [],
        },
    ]
    path.write_text(
        "\n".join(json.dumps(row, ensure_ascii=False) for row in rows) + "\n",
        encoding="utf-8",
    )


def test_load_slang_cases_from_jsonl(tmp_path: Path) -> None:
    path = tmp_path / "cases.jsonl"
    _write_cases(path)

    cases = load_slang_cases(path)

    assert [case.id for case in cases] == ["case-001", "case-002"]
    assert cases[0].source_type == SourceType.SIMULATED
    assert cases[0].expected_slang == ["老师带", "纯C源", "首单"]
    assert cases[1].expected_slang == []


def test_build_clean_intels_preserves_case_identity(tmp_path: Path) -> None:
    path = tmp_path / "cases.jsonl"
    _write_cases(path)

    clean_intels = build_clean_intels(load_slang_cases(path))

    assert [clean.id for clean in clean_intels] == ["case-001", "case-002"]
    assert [clean.raw_intel_id for clean in clean_intels] == ["case-001", "case-002"]
    assert clean_intels[0].clean_text_masked == "老师带你看纯 C 源，首单体验后进群。"


def test_compute_slang_metrics_counts_hits_misses_and_false_positives(
    tmp_path: Path,
) -> None:
    path = tmp_path / "cases.jsonl"
    _write_cases(path)
    cases = load_slang_cases(path)
    evidence_1 = EvidenceItem(
        id="ev-1",
        source_intel_id="case-001",
        quote_masked="老师带你看纯 C 源",
        evidence_type=EvidenceType.SOURCE_QUOTE,
    )
    evidence_2 = EvidenceItem(
        id="ev-2",
        source_intel_id="case-002",
        quote_masked="学习机会",
        evidence_type=EvidenceType.SOURCE_QUOTE,
    )
    entities = [
        Entity(
            type=EntityType.SLANG,
            value_masked="老师带",
            confidence=0.84,
            evidence_ids=[evidence_1.id],
        ),
        Entity(
            type=EntityType.SLANG,
            value_masked="学习机会",
            confidence=0.84,
            evidence_ids=[evidence_2.id],
        ),
    ]

    metrics = compute_slang_metrics(
        cases=cases,
        clean_intels=build_clean_intels(cases),
        entities=entities,
        evidence_items=[evidence_1, evidence_2],
    )

    assert isinstance(metrics, SlangRecognitionMetrics)
    assert metrics.hit_count == 1
    assert metrics.expected_count == 3
    assert {(miss.case_id, miss.expected_slang) for miss in metrics.misses} == {
        ("case-001", "纯C源"),
        ("case-001", "首单"),
    }
    assert [(fp.case_id, fp.actual_slang) for fp in metrics.false_positives] == [
        ("case-002", "学习机会")
    ]
    assert metrics.precision == pytest.approx(0.5)
    assert metrics.recall == pytest.approx(1 / 3)


def test_compute_slang_metrics_can_credit_aliases_to_main_terms(tmp_path: Path) -> None:
    path = tmp_path / "cases.jsonl"
    _write_cases(path)
    cases = load_slang_cases(path)
    lexicon_path = tmp_path / "jargon_v0.json"
    lexicon_path.write_text(
        json.dumps(
            [
                {"word": "老师带", "aliases": ["导师带"]},
                {"word": "纯C源", "aliases": ["纯 c 源"]},
                {"word": "首单", "aliases": ["首单体验"]},
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    evidence = EvidenceItem(
        id="ev-1",
        source_intel_id="case-001",
        quote_masked="导师带你看纯 C 源，首单体验后进群。",
        evidence_type=EvidenceType.SOURCE_QUOTE,
    )
    entities = [
        Entity(
            type=EntityType.SLANG,
            value_masked="导师带",
            confidence=0.84,
            evidence_ids=[evidence.id],
        ),
        Entity(
            type=EntityType.SLANG,
            value_masked="纯 C 源",
            confidence=0.84,
            evidence_ids=[evidence.id],
        ),
        Entity(
            type=EntityType.SLANG,
            value_masked="首单体验",
            confidence=0.84,
            evidence_ids=[evidence.id],
        ),
    ]

    metrics = compute_slang_metrics(
        cases=cases,
        clean_intels=build_clean_intels(cases),
        entities=entities,
        evidence_items=[evidence],
        canonical_map=load_lexicon_canonical_map(lexicon_path),
    )

    assert metrics.hit_count == 3
    assert metrics.expected_count == 3
    assert metrics.false_positive_count == 0


def test_compute_slang_metrics_does_not_credit_substring_matches(
    tmp_path: Path,
) -> None:
    case = {
        "id": "case-001",
        "content": "直播讲机会只是课程标题。",
        "sourceType": "simulated",
        "createdAt": "2026-06-09T08:00:00Z",
        "expectedSlang": ["机会"],
        "allowedSlang": [],
    }
    path = tmp_path / "cases.jsonl"
    path.write_text(json.dumps(case, ensure_ascii=False) + "\n", encoding="utf-8")
    cases = load_slang_cases(path)
    evidence = EvidenceItem(
        id="ev-1",
        source_intel_id="case-001",
        quote_masked="直播讲机会",
        evidence_type=EvidenceType.SOURCE_QUOTE,
    )
    entities = [
        Entity(
            type=EntityType.SLANG,
            value_masked="直播讲机会",
            confidence=0.84,
            evidence_ids=[evidence.id],
        )
    ]

    metrics = compute_slang_metrics(
        cases=cases,
        clean_intels=build_clean_intels(cases),
        entities=entities,
        evidence_items=[evidence],
    )

    assert metrics.hit_count == 0
    assert [(miss.case_id, miss.expected_slang) for miss in metrics.misses] == [
        ("case-001", "机会")
    ]
    assert [(fp.case_id, fp.actual_slang) for fp in metrics.false_positives] == [
        ("case-001", "直播讲机会")
    ]


def test_cli_returns_error_without_traceback_for_missing_file(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    exit_code = slang_eval_main([str(tmp_path / "missing.jsonl")])

    captured = capsys.readouterr()
    assert exit_code == 2
    assert captured.out == ""
    assert "error:" in captured.err
    assert "Traceback" not in captured.err


def test_slang_recognition_eval_meets_thresholds_on_current_extractor() -> None:
    cases = load_slang_cases(EVAL_PATH)
    metrics = run_slang_recognition_evaluation(cases, run)

    assert metrics.hit_count == metrics.expected_count
    assert metrics.false_positive_count == 0
    assert metrics.precision >= 0.95
    assert metrics.recall >= 0.95
    assert metrics.f1 >= 0.95
