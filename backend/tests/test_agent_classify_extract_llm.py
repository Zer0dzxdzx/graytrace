from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from contracts.enums import EntityType, RedactionStatus, RiskLevel, RiskType
from contracts.models import CleanIntel

from backend.agents import classify_extract
from backend.agents.classify_extract import run
from backend.core.llm import LLMCacheMissError
from backend.lexicon import candidates


@pytest.fixture(autouse=True)
def _isolate_pending_lexicon(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """假模型给的黑话写到临时目录，不写进 data/lexicon/_pending.json。"""
    monkeypatch.setattr(candidates, "PENDING_PATH", tmp_path / "_pending.json")


def _clean(
    text: str,
    *,
    raw_intel_id: str = "raw-secret-001",
    pii_flags: list[str] | None = None,
) -> CleanIntel:
    return CleanIntel(
        id="clean-001",
        raw_intel_id=raw_intel_id,
        clean_text_masked=text,
        redaction_status=RedactionStatus.REDACTED,
        pii_flags=pii_flags or [],
    )


def test_llm_fallback_is_opt_in(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    calls: list[dict[str, Any]] = []

    def fake_call_llm(*args: Any, **kwargs: Any) -> dict[str, Any]:
        calls.append({"args": args, "kwargs": kwargs})
        return {"result": {"text": "{}"}}

    monkeypatch.setattr(classify_extract, "call_llm", fake_call_llm)

    entities, findings, _ = run(
        [_clean("今天天气很好")],
        llm_cache_dir=tmp_path,
        llm_model="test-model",
    )

    assert calls == []
    assert entities == []
    assert findings == []


def test_llm_fallback_sends_only_clean_text_and_exposes_cache_params(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    calls: list[dict[str, Any]] = []
    client = object()

    def fake_call_llm(prompt: str, model: str, **kwargs: Any) -> dict[str, Any]:
        calls.append({"prompt": prompt, "model": model, "kwargs": kwargs})
        return {
            "result": {
                "text": json.dumps(
                    {
                        "entities": [
                            {
                                "type": "slang",
                                "valueMasked": "轻松兼职",
                                "confidence": 0.81,
                            }
                        ],
                        "riskFinding": {
                            "riskType": "fraud_traffic",
                            "riskLevel": "high",
                            "confidence": 0.88,
                        },
                    }
                )
            }
        }

    monkeypatch.setattr(classify_extract, "call_llm", fake_call_llm)

    entities, findings, evidence = run(
        [_clean("加微信 **** 了解轻松兼职", raw_intel_id="raw-do-not-send")],
        llm_enabled=True,
        llm_allow_network=True,
        llm_model="cache-fill-model",
        llm_cache_dir=tmp_path,
        llm_client=client,
        llm_params={"temperature": 0.2, "top_p": 0.9},
    )

    assert len(calls) == 1
    assert "加微信 **** 了解轻松兼职" in calls[0]["prompt"]
    assert "raw-do-not-send" not in calls[0]["prompt"]
    assert calls[0]["model"] == "cache-fill-model"
    assert calls[0]["kwargs"]["allow_network"] is True
    assert calls[0]["kwargs"]["cache_dir"] == tmp_path
    assert calls[0]["kwargs"]["client"] is client
    assert calls[0]["kwargs"]["temperature"] == 0.2
    assert calls[0]["kwargs"]["top_p"] == 0.9

    typed_values = {(entity.type, entity.value_masked) for entity in entities}
    assert (EntityType.SLANG, "轻松兼职") in typed_values
    assert findings[0].risk_type == RiskType.JOB_SCAM
    assert findings[0].risk_level == RiskLevel.HIGH
    evidence_ids = {item.id for item in evidence}
    assert set(findings[0].evidence_ids) <= evidence_ids


def test_llm_prompt_names_transaction_inducement_medium_signals() -> None:
    prompt = classify_extract._llm_prompt(
        "先不用付费，群内说明观察两天，再按流程做首单体验。"
    )

    assert "交易诱导信号" in prompt
    assert "首单" in prompt
    assert "体验" in prompt
    assert "按流程做" in prompt
    assert "medium" in prompt


def test_llm_fallback_keeps_rule_entities_before_llm_entities(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    def fake_call_llm(*args: Any, **kwargs: Any) -> dict[str, Any]:
        return {
            "result": {
                "text": json.dumps(
                    {
                        "entities": [
                            {
                                "type": "slang",
                                "valueMasked": "完整步骤",
                                "confidence": 0.8,
                            }
                        ],
                    }
                )
            }
        }

    monkeypatch.setattr(classify_extract, "call_llm", fake_call_llm)

    entities, _, _ = run(
        [_clean("联系 wx_****abc 看完整步骤")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert [(entity.type, entity.value_masked) for entity in entities] == [
        (EntityType.ACCOUNT, "wx_****abc"),
        (EntityType.SLANG, "完整步骤"),
    ]


def test_llm_fallback_does_not_create_risk_without_rule_finding(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    calls: list[dict[str, Any]] = []

    def fake_call_llm(*args: Any, **kwargs: Any) -> dict[str, Any]:
        calls.append({"args": args, "kwargs": kwargs})
        return {
            "result": {
                "text": json.dumps(
                    {
                        "riskFinding": {
                            "riskType": "fraud_traffic",
                            "riskLevel": "high",
                            "confidence": 0.95,
                        }
                    }
                )
            }
        }

    monkeypatch.setattr(classify_extract, "call_llm", fake_call_llm)

    entities, findings, _ = run(
        [_clean("加微信 **** 看会议资料", pii_flags=["phone"])],
        llm_enabled=True,
        llm_allow_network=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert calls == []
    assert [(entity.type, entity.value_masked) for entity in entities] == [
        (EntityType.CONTACT, "****")
    ]
    assert findings == []


def test_only_used_llm_answers_are_reported(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    replies = iter(["不是 JSON", LLMCacheMissError("没有存过")])

    def fake_call_llm(*args: Any, **kwargs: Any) -> dict[str, Any]:
        reply = next(replies)
        if isinstance(reply, Exception):
            raise reply
        return {"result": {"text": reply}}

    monkeypatch.setattr(classify_extract, "call_llm", fake_call_llm)
    answered: list[str] = []
    for _ in range(2):
        run(
            [_clean("加微信 **** 了解轻松兼职")],
            llm_enabled=True,
            llm_cache_dir=tmp_path,
            on_llm_answer=answered.append,
        )

    assert answered == []


def test_llm_cache_miss_falls_back_to_rule_result(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    def fake_call_llm(*args: Any, **kwargs: Any) -> dict[str, Any]:
        raise LLMCacheMissError("cache miss")

    monkeypatch.setattr(classify_extract, "call_llm", fake_call_llm)

    entities, findings, _ = run(
        [_clean("联系 wx_****abc 进体验群")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert [(entity.type, entity.value_masked) for entity in entities] == [
        (EntityType.ACCOUNT, "wx_****abc"),
        (EntityType.GROUP, "体验群"),
    ]
    assert findings[0].risk_level == RiskLevel.MEDIUM


def test_llm_runtime_error_falls_back_to_rule_result(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    def fake_call_llm(*args: Any, **kwargs: Any) -> dict[str, Any]:
        raise RuntimeError("provider timeout")

    monkeypatch.setattr(classify_extract, "call_llm", fake_call_llm)

    entities, findings, _ = run(
        [_clean("联系 wx_****abc 进体验群")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert [(entity.type, entity.value_masked) for entity in entities] == [
        (EntityType.ACCOUNT, "wx_****abc"),
        (EntityType.GROUP, "体验群"),
    ]
    assert findings[0].risk_type == RiskType.FRAUD_TRAFFIC
    assert findings[0].risk_level == RiskLevel.MEDIUM


def test_llm_invalid_json_falls_back_to_rule_result(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        classify_extract,
        "call_llm",
        lambda *args, **kwargs: {"result": {"text": "not-json"}},
    )

    entities, findings, _ = run(
        [_clean("联系 wx_****abc 进体验群")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert [(entity.type, entity.value_masked) for entity in entities] == [
        (EntityType.ACCOUNT, "wx_****abc"),
        (EntityType.GROUP, "体验群"),
    ]
    assert findings[0].risk_level == RiskLevel.MEDIUM


def test_llm_missing_result_text_falls_back_to_rule_result(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        classify_extract,
        "call_llm",
        lambda *args, **kwargs: {"result": {}},
    )

    entities, findings, _ = run(
        [_clean("联系 wx_****abc 进体验群")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert [(entity.type, entity.value_masked) for entity in entities] == [
        (EntityType.ACCOUNT, "wx_****abc"),
        (EntityType.GROUP, "体验群"),
    ]
    assert findings[0].risk_level == RiskLevel.MEDIUM


def test_llm_invalid_enum_falls_back_to_rule_result(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        classify_extract,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "entities": [
                            {
                                "type": "unknown_entity",
                                "valueMasked": "轻松兼职",
                                "confidence": 0.8,
                            }
                        ]
                    }
                )
            }
        },
    )

    entities, findings, _ = run(
        [_clean("联系 wx_****abc 进体验群")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert [(entity.type, entity.value_masked) for entity in entities] == [
        (EntityType.ACCOUNT, "wx_****abc"),
        (EntityType.GROUP, "体验群"),
    ]
    assert findings[0].risk_level == RiskLevel.MEDIUM


def test_llm_same_level_other_risk_does_not_override_rule_fraud_type(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        classify_extract,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "riskFinding": {
                            "riskType": "other",
                            "riskLevel": "medium",
                            "confidence": 0.99,
                        }
                    }
                )
            }
        },
    )

    _, findings, _ = run(
        [_clean("今晚八点老师带着做首单体验")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert findings[0].risk_type == RiskType.FRAUD_TRAFFIC
    assert findings[0].risk_level == RiskLevel.MEDIUM


def test_llm_raises_the_level_but_the_rule_risk_type_stays(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """模型说是另一类、判高危且置信度≥0.7：等级听它的，类型还是规则的。"""
    monkeypatch.setattr(
        classify_extract,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "riskFinding": {
                            "riskType": "account_trade",
                            "riskLevel": "high",
                            "confidence": 0.85,
                        }
                    }
                )
            }
        },
    )

    _, findings, _ = run(
        [_clean("今晚八点老师带着做首单体验")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert findings[0].risk_type == RiskType.FRAUD_TRAFFIC
    assert findings[0].risk_level == RiskLevel.HIGH
    assert findings[0].confidence == 0.85


def test_llm_cannot_lower_confidence_or_change_type_of_a_low_finding(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    text = "群里老师每天讲机会，你进来看看。"
    _, rule_findings, _ = run([_clean(text)])
    monkeypatch.setattr(
        classify_extract,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "riskFinding": {
                            "riskType": "other",
                            "riskLevel": "medium",
                            "confidence": 0.1,
                        }
                    }
                )
            }
        },
    )

    _, findings, _ = run(
        [_clean(text)],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert rule_findings[0].risk_level == RiskLevel.LOW
    assert findings[0].risk_level == RiskLevel.MEDIUM
    assert findings[0].risk_type == rule_findings[0].risk_type
    assert findings[0].confidence == rule_findings[0].confidence


def test_llm_entities_count_as_evidence_and_known_accounts_are_not_repeated(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        classify_extract,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "entities": [
                            {"type": "contact", "valueMasked": "wx_****abc"},
                            {"type": "contact", "valueMasked": "****"},
                            {"type": "slang", "valueMasked": "看样子"},
                        ]
                    }
                )
            }
        },
    )

    entities, findings, evidence = run(
        [_clean("加 wx_****abc 或微信 **** 进体验群，看样子")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert [(entity.type, entity.value_masked) for entity in entities] == [
        (EntityType.ACCOUNT, "wx_****abc"),
        (EntityType.GROUP, "体验群"),
        (EntityType.ACCOUNT, "微信 ****"),
        (EntityType.SLANG, "看样子"),
    ]
    assert findings[0].evidence_ids == [item.id for item in evidence]
    assert len(evidence) == len(entities)


def test_unusable_llm_reply_is_not_cached_and_is_asked_again(tmp_path: Path) -> None:
    replies = ["not json at all", json.dumps({"entities": [{"type": "slang", "valueMasked": "看样子"}]})]

    class Client:
        def __init__(self) -> None:
            self.chat = self
            self.completions = self

        def create(self, **kwargs: Any) -> Any:
            message = SimpleNamespace(content=replies.pop(0))
            return SimpleNamespace(choices=[SimpleNamespace(message=message)], model="m", usage=None)

    def slang() -> list[str]:
        entities, _, _ = run(
            [_clean("联系 wx_****abc 进体验群，看样子")],
            llm_enabled=True,
            llm_allow_network=True,
            llm_model="test-model",
            llm_cache_dir=tmp_path,
            llm_client=Client(),
        )
        return [entity.value_masked for entity in entities if entity.type == EntityType.SLANG]

    assert slang() == []
    assert list(tmp_path.glob("*.json")) == []
    assert slang() == ["看样子"]
    assert slang() == ["看样子"]
    assert replies == []


def test_llm_high_other_does_not_override_rule_specific_risk_type(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """LLM HIGH other + confidence=0.99 不应把已识别的具体类型打回兜底桶。

    防御 P2：跨类型 gate 必须排除 RiskType.OTHER，否则 LLM 的「我看出风险
    但归不进 5 类」会抹掉规则已识别的 fraud_traffic / account_trade 等。
    """
    monkeypatch.setattr(
        classify_extract,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "riskFinding": {
                            "riskType": "other",
                            "riskLevel": "high",
                            "confidence": 0.99,
                        }
                    }
                )
            }
        },
    )

    _, findings, _ = run(
        [_clean("今晚八点老师带着做首单体验")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert findings[0].risk_type == RiskType.FRAUD_TRAFFIC
    assert findings[0].risk_level == RiskLevel.MEDIUM


def test_llm_low_confidence_cross_type_does_not_override_rule_medium(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """跨类型纠正 gate 要求 confidence≥0.7；低置信度 LLM 不能翻盘规则。"""
    monkeypatch.setattr(
        classify_extract,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "riskFinding": {
                            "riskType": "account_trade",
                            "riskLevel": "high",
                            "confidence": 0.55,
                        }
                    }
                )
            }
        },
    )

    _, findings, _ = run(
        [_clean("今晚八点老师带着做首单体验")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert findings[0].risk_type == RiskType.FRAUD_TRAFFIC
    assert findings[0].risk_level == RiskLevel.MEDIUM


def test_llm_entity_evidence_uses_matched_masked_value_quote(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    text = "联系 wx_****seed 进体验群，" + "普通内容" * 10 + "暗语甲乙丙" + "普通内容" * 10
    monkeypatch.setattr(
        classify_extract,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "entities": [
                            {
                                "type": "slang",
                                "valueMasked": "暗语甲乙丙",
                                "confidence": 0.8,
                            }
                        ]
                    }
                )
            }
        },
    )

    entities, _, evidence = run(
        [_clean(text)],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    slang_entity = next(entity for entity in entities if entity.type == EntityType.SLANG)
    evidence_by_id = {item.id: item for item in evidence}
    quote = evidence_by_id[slang_entity.evidence_ids[0]].quote_masked

    assert "暗语甲乙丙" in quote
    assert quote != text


def test_llm_entities_with_unmasked_sensitive_values_are_ignored(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        classify_extract,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "entities": [
                            {
                                "type": "contact",
                                "valueMasked": "13812341234",
                                "confidence": 0.99,
                            },
                            {
                                "type": "link",
                                "valueMasked": "https://evil.example/path",
                                "confidence": 0.99,
                            },
                            {
                                "type": "slang",
                                "valueMasked": "高返活动",
                                "confidence": 0.8,
                            },
                        ],
                    }
                )
            }
        },
    )

    entities, _, _ = run(
        [_clean("联系 wx_****seed 进体验群，这里是已脱敏文本 **** 和高返活动")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert (EntityType.SLANG, "高返活动") in [
        (entity.type, entity.value_masked) for entity in entities
    ]
    assert all("13812341234" not in entity.value_masked for entity in entities)
    assert all("evil.example" not in entity.value_masked for entity in entities)


@pytest.mark.parametrize(
    "sensitive_value",
    [
        "www.evil.example/path",
        "evil.example/path",
        "t.me/frauddesk",
        "telegram.me/frauddesk",
        "微信: rawabc",
        "QQ:12345678",
        "138-1234-1234",
        "+86 138 1234 1234",
        "群号:123456789",
    ],
)
def test_llm_entities_with_unmasked_sensitive_variants_are_ignored(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    sensitive_value: str,
) -> None:
    monkeypatch.setattr(
        classify_extract,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "entities": [
                            {
                                "type": "contact",
                                "valueMasked": sensitive_value,
                                "confidence": 0.99,
                            },
                            {
                                "type": "slang",
                                "valueMasked": "安全暗语",
                                "confidence": 0.8,
                            },
                        ],
                    },
                    ensure_ascii=False,
                )
            }
        },
    )

    entities, _, _ = run(
        [_clean("联系 wx_****seed 进体验群，这里是已脱敏文本 **** 和安全暗语")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert (EntityType.SLANG, "安全暗语") in [
        (entity.type, entity.value_masked) for entity in entities
    ]
    assert all(entity.value_masked != sensitive_value for entity in entities)


def test_llm_fallback_runs_multiple_intels_in_parallel_preserving_order(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """Online multi-intel path parallelizes LLM calls but keeps output ordered.

    Each finding-intel triggers exactly one call_llm; the returned slang entities
    must appear in input-intel order regardless of thread completion order.
    """
    calls: list[str] = []

    def fake_call_llm(prompt: str, model: str, **kwargs: Any) -> dict[str, Any]:
        calls.append(prompt)
        marker = "甲" if "来自甲群" in prompt else "乙"
        return {
            "result": {
                "text": json.dumps(
                    {
                        "entities": [
                            {"type": "slang", "valueMasked": marker, "confidence": 0.8}
                        ],
                        "riskFinding": {
                            "riskType": "fraud_traffic",
                            "riskLevel": "high",
                            "confidence": 0.88,
                        },
                    }
                )
            }
        }

    monkeypatch.setattr(classify_extract, "call_llm", fake_call_llm)

    intel_a = CleanIntel(
        id="clean-a",
        raw_intel_id="raw-a",
        clean_text_masked="加微信 **** 了解轻松兼职 来自甲群",
        redaction_status=RedactionStatus.REDACTED,
        pii_flags=[],
    )
    intel_b = CleanIntel(
        id="clean-b",
        raw_intel_id="raw-b",
        clean_text_masked="加微信 **** 了解轻松兼职 来自乙群",
        redaction_status=RedactionStatus.REDACTED,
        pii_flags=[],
    )

    answered: list[str] = []
    entities, findings, _ = run(
        [intel_a, intel_b],
        llm_enabled=True,
        llm_allow_network=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
        on_llm_answer=answered.append,
    )

    # Both finding-intels each fire exactly one LLM call.
    assert len(calls) == 2
    assert len(findings) == 2
    # Output preserves input-intel order even though calls run concurrently.
    injected_slang = [
        entity.value_masked
        for entity in entities
        if entity.type == EntityType.SLANG and entity.value_masked in {"甲", "乙"}
    ]
    assert injected_slang == ["甲", "乙"]
    assert sorted(answered) == ["clean-a", "clean-b"]


def test_llm_entities_absent_from_the_message_are_dropped(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    registered: list[str] = []
    monkeypatch.setattr(
        classify_extract,
        "register_candidate",
        lambda **kwargs: registered.append(kwargs["slang"]),
    )
    monkeypatch.setattr(
        classify_extract,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "entities": [
                            {"type": "amount", "valueMasked": "50000元"},
                            {"type": "slang", "valueMasked": "海外套利"},
                            {"type": "group", "valueMasked": "   "},
                            {"type": "contact", "valueMasked": "138****0000"},
                            {"type": "slang", "valueMasked": "暗语甲乙"},
                            {"type": "platform", "valueMasked": "某某APP"},
                        ]
                    }
                )
            }
        },
    )

    entities, _, evidence = run(
        [_clean("联系 wx_****seed 进体验群，暗语甲乙，去某某 App 看")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert [(entity.type, entity.value_masked) for entity in entities] == [
        (EntityType.ACCOUNT, "wx_****seed"),
        (EntityType.GROUP, "体验群"),
        (EntityType.SLANG, "暗语甲乙"),
        # 只差空格和大小写：保留，并改用原文里的写法
        (EntityType.PLATFORM, "某某 App"),
    ]
    assert registered == ["暗语甲乙"]
    assert len(evidence) == len(entities)


def test_llm_value_cut_from_a_longer_number_or_account_is_dropped(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        classify_extract,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "entities": [
                            {"type": "amount", "valueMasked": "500 元"},
                            {"type": "amount", "valueMasked": "80元"},
                            {"type": "amount", "valueMasked": "5 元"},
                            {"type": "account", "valueMasked": "wx_****a"},
                            {"type": "account", "valueMasked": "****ab"},
                            # 完整的值要留下；和规则抽到的只差空格时不重复
                            {"type": "amount", "valueMasked": "1500元"},
                            {"type": "amount", "valueMasked": "300"},
                        ]
                    }
                )
            }
        },
    )

    entities, _, _ = run(
        [_clean("加 wx_****abc 进体验群，首单 1500元，另付 2380 元和 7.5 元，凑够 300")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert [
        entity.value_masked
        for entity in entities
        if entity.type in {EntityType.AMOUNT, EntityType.ACCOUNT}
    ] == ["wx_****abc", "1500 元", "2380 元", "7.5 元", "300"]


def test_llm_never_sees_codes_and_its_masks_are_matched_by_kind(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """发给模型的是没有代号的文字；模型说有个链接 ****，要对到链接那一处，不是前面的账号。"""
    prompts: list[str] = []

    def fake_call_llm(prompt: str, model: str, **kwargs: Any) -> dict[str, Any]:
        prompts.append(prompt)
        found = [
            {"type": "link", "valueMasked": "****", "confidence": 0.9},
            {"type": "slang", "valueMasked": "星河代跑", "confidence": 0.9},
        ]
        return {"result": {"text": json.dumps({"entities": found})}}

    monkeypatch.setattr(classify_extract, "call_llm", fake_call_llm)
    entities, _findings, evidence = run(
        [_clean("联系 ****mfmt 了解轻松兼职和星河代跑，打开 ****tvwx 注册")],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert "联系 **** 了解轻松兼职和星河代跑，打开 **** 注册" in prompts[0]
    values = {(item.type, item.value_masked) for item in entities}
    assert (EntityType.LINK, "****tvwx") in values
    assert (EntityType.CONTACT, "****mfmt") in values
    assert (EntityType.LINK, "****mfmt") not in values
    assert all("****mfmt" in item.quote_masked or "****tvwx" in item.quote_masked for item in evidence)
    pending = candidates.PENDING_PATH.read_text(encoding="utf-8")
    assert "星河代跑" in pending and "mfmt" not in pending


def test_one_broken_message_does_not_stop_the_ones_asked_at_the_same_time(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setattr(classify_extract, "call_llm", lambda *args, **kwargs: {"result": {"text": "{}"}})
    real = classify_extract.judge

    def judge(text: str, *args: Any) -> Any:
        if "会出错" in text:
            raise IndexError(text)
        return real(text, *args)

    monkeypatch.setattr(classify_extract, "judge", judge)
    texts = ["高价收银行卡，一张五百", "这条会出错", "高价收四件套，当面结清"]
    intels = [
        _clean(text, raw_intel_id=f"raw-{n}").model_copy(update={"id": f"clean-{n}"})
        for n, text in enumerate(texts)
    ]
    options: dict[str, Any] = {
        "llm_enabled": True, "llm_allow_network": True, "llm_model": "m", "llm_cache_dir": tmp_path,
    }  # fmt: skip
    failed: list[str] = []

    _, findings, evidence = run(intels, on_failure=failed.append, **options)

    assert failed == ["clean-1"]
    assert len(findings) == 2
    assert list(dict.fromkeys(item.source_intel_id for item in evidence)) == ["clean-0", "clean-2"]
    with pytest.raises(IndexError):
        run(intels, **options)
