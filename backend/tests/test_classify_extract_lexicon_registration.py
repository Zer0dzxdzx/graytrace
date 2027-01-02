from __future__ import annotations

import json
import logging
from pathlib import Path
from unittest.mock import patch

import pytest

from backend.agents import classify_extract
from backend.lexicon import candidates
from contracts.enums import EntityType, RedactionStatus, RiskLevel, RiskType
from contracts.models import CleanIntel, RiskFinding


@pytest.fixture
def lexicon_paths(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> dict[str, Path]:
    pending = tmp_path / "_pending.json"
    version = tmp_path / "_version.json"
    main = tmp_path / "jargon_v0.json"
    main.write_text(
        json.dumps(
            [
                {"word": "进群", "aliases": ["拉群", "入群"]},
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    # 大家共用一份案件时才存前后文，这里要看截得对不对
    monkeypatch.setenv("P2I_SHARED_CASES", "1")
    monkeypatch.setattr(candidates, "PENDING_PATH", pending)
    monkeypatch.setattr(candidates, "VERSION_PATH", version)
    monkeypatch.setattr(candidates, "MAIN_LEXICON_PATH", main)
    return {"pending": pending, "version": version, "main": main}


def _make_clean_intel(text: str = "...找专人带做单，首单 99 体验...") -> CleanIntel:
    return CleanIntel(
        id="intel-test",
        raw_intel_id="raw-intel-test",
        clean_text_masked=text,
        redaction_status=RedactionStatus.REDACTED,
        pii_flags=[],
    )


def _make_placeholder_finding() -> RiskFinding:
    return RiskFinding(
        risk_type=RiskType.FRAUD_TRAFFIC,
        risk_level=RiskLevel.LOW,
        confidence=0.1,
        evidence_ids=[],
    )


def _make_llm_candidate(slang: str) -> classify_extract._LLMExtractionCandidate:
    return classify_extract._LLMExtractionCandidate(
        entities=[
            classify_extract._LLMEntityCandidate(
                type=EntityType.SLANG,
                value_masked=slang,
                confidence=0.8,
            )
        ],
        risk_finding=None,
        risk_findings=[],
    )


def test_llm_slang_not_in_lexicon_registered(
    lexicon_paths: dict[str, Path],
) -> None:
    clean_intel = _make_clean_intel("...找专人带做单，首单 99 体验...")
    candidate = _make_llm_candidate("专人带")

    classify_extract._apply_llm_candidate(
        clean_intel=clean_intel,
        candidate=candidate,
        entities=[],
        findings=[_make_placeholder_finding()],
        evidence_items=[],
        seen=set(),
        finding_index=0,
    )

    pending = candidates.list_pending()
    assert len(pending) == 1
    assert pending[0]["slang"] == "专人带"
    # source_intels 用 raw_intel_id (人读得懂的格式)，不是 clean_intel.id (UUID)
    assert pending[0]["source_intels"] == [clean_intel.raw_intel_id]
    # context window: 文本只有 21 chars，比 -30/+30 窗口窄 → 全文回写，含 slang
    assert pending[0]["contexts"] == ["...找专人带做单，首单 99 体验..."]


def test_llm_slang_context_window_truncates_long_text(
    lexicon_paths: dict[str, Path],
) -> None:
    """Slang 前后各取 30 字符，超出部分截断。"""
    prefix = "A" * 100
    suffix = "B" * 100
    text = f"{prefix}专人带{suffix}"
    clean_intel = _make_clean_intel(text)
    candidate = _make_llm_candidate("专人带")

    classify_extract._apply_llm_candidate(
        clean_intel=clean_intel,
        candidate=candidate,
        entities=[],
        findings=[_make_placeholder_finding()],
        evidence_items=[],
        seen=set(),
        finding_index=0,
    )

    pending = candidates.list_pending()
    assert len(pending) == 1
    assert pending[0]["contexts"] == [f"{'A' * 30}专人带{'B' * 30}"]


def test_llm_slang_already_in_lexicon_not_registered(
    lexicon_paths: dict[str, Path],
) -> None:
    clean_intel = _make_clean_intel("...来拉群...")
    candidate = _make_llm_candidate("拉群")

    classify_extract._apply_llm_candidate(
        clean_intel=clean_intel,
        candidate=candidate,
        entities=[],
        findings=[_make_placeholder_finding()],
        evidence_items=[],
        seen=set(),
        finding_index=0,
    )

    assert candidates.list_pending() == []


def test_register_candidate_failure_does_not_break_pipeline(
    lexicon_paths: dict[str, Path],
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.WARNING)
    clean_intel = _make_clean_intel("...找专人带做单...")
    candidate = _make_llm_candidate("专人带")
    entities = []
    evidence_items = []

    with patch.object(
        classify_extract,
        "register_candidate",
        side_effect=OSError("disk full"),
    ):
        classify_extract._apply_llm_candidate(
            clean_intel=clean_intel,
            candidate=candidate,
            entities=entities,
            findings=[_make_placeholder_finding()],
            evidence_items=evidence_items,
            seen=set(),
            finding_index=0,
        )

    assert [(entity.type, entity.value_masked) for entity in entities] == [
        (EntityType.SLANG, "专人带")
    ]
    assert len(evidence_items) == 1
    assert any("register_candidate failed" in record.message for record in caplog.records)
