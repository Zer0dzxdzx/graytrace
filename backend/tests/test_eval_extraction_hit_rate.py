from __future__ import annotations

import builtins
import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType

import pytest

from contracts.enums import EntityType, EvidenceType, RedactionStatus
from contracts.models import Entity, EvidenceItem

from scripts.eval_extraction_hit_rate import (
    EvaluationDataError,
    HitRateResult,
    build_clean_intels,
    compute_hit_rate,
    load_default_runner,
    load_samples,
    main,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPT_PATH = REPO_ROOT / "scripts" / "eval_extraction_hit_rate.py"


def _write_samples(path: Path) -> None:
    path.write_text(
        json.dumps(
            [
                {
                    "id": "intel-001",
                    "content": "加 wx_****abc 进体验群",
                    "sourceType": "simulated",
                    "createdAt": "2026-05-21T09:00:00Z",
                    "_goldenLabels": {
                        "expectedEntities": [
                            {"type": "account", "value": "wx_****abc"},
                            {"type": "group", "value": "体验群"},
                        ]
                    },
                },
                {
                    "id": "intel-002",
                    "content": "今天天气很好",
                    "sourceType": "public_sample",
                    "createdAt": "2026-05-21T09:05:00Z",
                    "_goldenLabels": {"expectedEntities": []},
                },
            ]
        ),
        encoding="utf-8",
    )


def test_load_samples_and_build_clean_intels(tmp_path: Path) -> None:
    sample_path = tmp_path / "samples.json"
    _write_samples(sample_path)

    samples = load_samples(sample_path)
    clean_intels = build_clean_intels(samples)

    assert [sample.id for sample in samples] == ["intel-001", "intel-002"]
    assert [entity.value for entity in samples[0].expected_entities] == [
        "wx_****abc",
        "体验群",
    ]
    assert clean_intels[0].id == "intel-001"
    assert clean_intels[0].raw_intel_id == "intel-001"
    assert clean_intels[0].clean_text_masked == "加 wx_****abc 进体验群"
    assert clean_intels[0].redaction_status == RedactionStatus.REDACTED
    assert clean_intels[1].redaction_status == RedactionStatus.NOT_REQUIRED


def test_module_import_does_not_mutate_sys_path(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    module_name = "isolated_eval_extraction_hit_rate"
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(
        sys,
        "path",
        [path for path in sys.path if path != str(REPO_ROOT)],
    )
    original_path = list(sys.path)
    spec = importlib.util.spec_from_file_location(module_name, SCRIPT_PATH)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module

    try:
        spec.loader.exec_module(module)
    finally:
        sys.modules.pop(module_name, None)

    assert sys.path == original_path


def test_compute_hit_rate_matches_expected_entities_by_same_source() -> None:
    samples = load_samples(Path("data/samples/v0/v0.json"))[:2]
    account_evidence = EvidenceItem(
        id="ev-1",
        source_intel_id=samples[0].id,
        quote_masked="加 wx_****abc 进体验群",
        evidence_type=EvidenceType.SOURCE_QUOTE,
    )
    group_evidence = EvidenceItem(
        id="ev-2",
        source_intel_id=samples[1].id,
        quote_masked="交流群",
        evidence_type=EvidenceType.SOURCE_QUOTE,
    )
    entities = [
        Entity(
            type=EntityType.ACCOUNT,
            value_masked="wx_****abc",
            confidence=0.9,
            evidence_ids=[account_evidence.id],
        ),
        Entity(
            type=EntityType.GROUP,
            value_masked="交流群",
            confidence=0.9,
            evidence_ids=[group_evidence.id],
        ),
    ]

    result = compute_hit_rate(
        samples,
        entities,
        [account_evidence, group_evidence],
        threshold=0.6,
    )

    assert isinstance(result, HitRateResult)
    assert result.hit_count == 2
    assert result.expected_count == 3
    assert result.hit_rate == pytest.approx(2 / 3)
    assert result.passed is True


def test_compute_hit_rate_does_not_credit_entity_from_other_source() -> None:
    samples = load_samples(Path("data/samples/v0/v0.json"))[:2]
    evidence = EvidenceItem(
        id="ev-other",
        source_intel_id=samples[1].id,
        quote_masked="wx_****abc",
        evidence_type=EvidenceType.SOURCE_QUOTE,
    )
    entities = [
        Entity(
            type=EntityType.ACCOUNT,
            value_masked="wx_****abc",
            confidence=0.9,
            evidence_ids=[evidence.id],
        )
    ]

    result = compute_hit_rate(samples, entities, [evidence], threshold=0.6)

    assert result.hit_count == 0
    assert result.expected_count == 3
    assert result.passed is False
    assert result.misses[0].sample_id == samples[0].id


def test_compute_hit_rate_does_not_credit_generic_substring_entity() -> None:
    samples = load_samples(Path("data/samples/v0/v0.json"))[:2]
    evidence = EvidenceItem(
        id="ev-1",
        source_intel_id=samples[1].id,
        quote_masked="群",
        evidence_type=EvidenceType.SOURCE_QUOTE,
    )
    entities = [
        Entity(
            type=EntityType.GROUP,
            value_masked="群",
            confidence=0.9,
            evidence_ids=[evidence.id],
        )
    ]

    result = compute_hit_rate(samples, entities, [evidence], threshold=0.6)

    assert result.hit_count == 0
    assert result.expected_count == 3
    assert result.passed is False
    assert ("intel-002", "group", "交流群") in {
        (
            miss.sample_id,
            miss.entity_type,
            samples[1].expected_entities[0].value,
        )
        for miss in result.misses
    }


def test_main_prints_hit_rate_and_returns_zero_when_threshold_met(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    sample_path = tmp_path / "samples.json"
    _write_samples(sample_path)

    def fake_run(clean_intels: object) -> tuple[list[Entity], list[object], list[EvidenceItem]]:
        evidence = EvidenceItem(
            id="ev-1",
            source_intel_id="intel-001",
            quote_masked="加 wx_****abc 进体验群",
            evidence_type=EvidenceType.SOURCE_QUOTE,
        )
        return (
            [
                Entity(
                    type=EntityType.ACCOUNT,
                    value_masked="wx_****abc",
                    confidence=0.9,
                    evidence_ids=[evidence.id],
                ),
                Entity(
                    type=EntityType.GROUP,
                    value_masked="体验群",
                    confidence=0.9,
                    evidence_ids=[evidence.id],
                ),
            ],
            [],
            [evidence],
        )

    exit_code = main([str(sample_path), "--min-hit-rate", "0.60"], runner=fake_run)

    assert exit_code == 0
    assert "hit_rate=1.0000" in capsys.readouterr().out


def test_main_returns_one_when_hit_rate_is_below_threshold(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    sample_path = tmp_path / "samples.json"
    _write_samples(sample_path)

    def fake_run(clean_intels: object) -> tuple[list[Entity], list[object], list[EvidenceItem]]:
        return [], [], []

    exit_code = main([str(sample_path), "--min-hit-rate", "0.60"], runner=fake_run)

    assert exit_code == 1
    output = capsys.readouterr().out
    assert "hit_rate=0.0000" in output
    assert "misses:" in output
    assert "- intel-001 account" in output
    assert "wx_****abc" not in output
    assert "体验群" not in output


def test_compute_hit_rate_rejects_samples_without_expected_entities(
    tmp_path: Path,
) -> None:
    sample_path = tmp_path / "empty-labels.json"
    sample_path.write_text(
        json.dumps(
            [
                {
                    "id": "intel-001",
                    "content": "今天天气很好",
                    "sourceType": "public_sample",
                    "createdAt": "2026-05-21T09:05:00Z",
                    "_goldenLabels": {"expectedEntities": []},
                }
            ]
        ),
        encoding="utf-8",
    )
    samples = load_samples(sample_path)

    with pytest.raises(EvaluationDataError, match="cannot compute hit_rate"):
        compute_hit_rate(samples, [], [])


def test_load_default_runner_reports_missing_classify_extract(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    original_import = builtins.__import__

    def fake_import(
        name: str,
        globals: object | None = None,
        locals: object | None = None,
        fromlist: tuple[str, ...] = (),
        level: int = 0,
    ) -> object:
        if name == "backend.agents.classify_extract":
            raise ModuleNotFoundError(
                "No module named 'backend.agents.classify_extract'",
                name="backend.agents.classify_extract",
            )
        return original_import(name, globals, locals, fromlist, level)

    monkeypatch.setattr(builtins, "__import__", fake_import)

    with pytest.raises(RuntimeError, match="classify_extract.run is not available"):
        load_default_runner()


def test_load_default_runner_loads_classify_extract_run_from_module(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_module = ModuleType("backend.agents.classify_extract")

    def fake_run(clean_intels: object) -> tuple[list[Entity], list[object], list[EvidenceItem]]:
        return [], [], []

    fake_module.run = fake_run
    monkeypatch.setitem(sys.modules, "backend.agents.classify_extract", fake_module)

    assert load_default_runner() is fake_run
