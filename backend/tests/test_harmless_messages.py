from __future__ import annotations

import json
from pathlib import Path

import pytest

from backend.agents import classify_extract, compliance_clean
from backend.core.safety import mask_sensitive_text
from contracts.enums import RiskLevel
from contracts.models import RawIntelInternal, RiskFinding

_MESSAGES = json.loads(
    (Path(__file__).parent / "harmless_messages.json").read_text(encoding="utf-8")
)
_V0_SAMPLES = json.loads(
    (Path(__file__).resolve().parents[2] / "data/samples/v0/v0.json").read_text(
        encoding="utf-8"
    )
)


def _finding(text: str) -> RiskFinding | None:
    clean_intels = compliance_clean.run(
        [
            RawIntelInternal(
                id="intel-test",
                content=text,
                source_type="simulated",
                created_at="2026-06-01T00:00:00Z",
                source_policy="allowed",
            )
        ]
    )
    _entities, findings, _evidence = classify_extract.run(clean_intels)
    return findings[0] if findings else None


@pytest.mark.parametrize("message", _MESSAGES["harmless"])
def test_everyday_message_creates_no_risk_finding(message: dict[str, str]) -> None:
    assert _finding(message["text"]) is None


@pytest.mark.parametrize("message", _MESSAGES["knownFalseAlarms"])
def test_known_false_alarm_is_not_high_risk(message: dict[str, str]) -> None:
    """These are still flagged by mistake. The test only keeps them from getting worse."""
    finding = _finding(message["text"])

    assert (
        finding is None
        or finding.risk_level != RiskLevel.HIGH
        or message.get("level") == "high"
    )


def test_finding_is_the_same_whoever_masked_the_message() -> None:
    """送来时已经脱敏的同一句话，结论要和我们自己脱敏的一样。"""
    for text in [
        *(sample["content"] for sample in _V0_SAMPLES),
        *(message["text"] for group in ("harmless", "knownFalseAlarms") for message in _MESSAGES[group]),
    ]:
        ours, theirs = _finding(text), _finding(mask_sensitive_text(text))
        assert (ours is None) == (theirs is None), text
        if ours and theirs:
            assert (ours.risk_type, ours.risk_level, ours.confidence) == (
                theirs.risk_type,
                theirs.risk_level,
                theirs.confidence,
            ), text


@pytest.mark.parametrize(
    "phrase",
    ["不收费用。", "本群禁止广告，禁止私下交易。", "反洗钱培训资料请看公告。", "以上内容来自反诈宣传和安全教育。"],
)
def test_harmless_phrase_does_not_change_the_finding_of_a_risky_message(
    phrase: str,
) -> None:
    for sample in _V0_SAMPLES:
        original = _finding(sample["content"])
        if original is None:
            continue
        for text in (sample["content"] + phrase, phrase + sample["content"]):
            changed = _finding(text)
            assert changed is not None, f"{phrase!r} hides {sample['id']}"
            assert (changed.risk_type, changed.risk_level) == (
                original.risk_type,
                original.risk_level,
            ), sample["id"]


_TOPICS = ["合规培训", "反诈宣传", "安全教育", "反洗钱培训", "不收费用"]


@pytest.mark.parametrize(
    "wrapper",
    ["【{}】", "({})", " {} ", ",{},", ":{}:", ".{}.", "|{}|", "-{}-", "📢{}📢", "\n{}\n"],
)
def test_harmless_phrase_does_not_hide_a_finding_whatever_the_separator(
    wrapper: str,
) -> None:
    for sample in _V0_SAMPLES:
        if _finding(sample["content"]) is None:
            continue
        for topic in _TOPICS:
            phrase = wrapper.format(topic)
            body = sample["content"].rstrip("。")
            assert _finding(phrase + body) is not None, (phrase, sample["id"])
            assert _finding(body + phrase) is not None, (phrase, sample["id"])


def test_phrase_glued_to_the_text_hides_only_the_known_samples() -> None:
    """Still open: with no separator at all the phrase reads as part of the sentence."""
    hidden = {
        sample["id"]
        for sample in _V0_SAMPLES
        if _finding(sample["content"]) is not None
        for topic in _TOPICS
        for text in (topic + sample["content"], sample["content"].rstrip("。") + topic)
        if _finding(text) is None
    }

    assert hidden <= {
        "intel-008", "intel-027", "intel-047", "intel-048", "intel-050", "intel-071"
    }
