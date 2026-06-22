from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from backend.agents import classify_extract
from backend.core import llm
from contracts.enums import RedactionStatus
from contracts.models import CleanIntel


class RecordingOpenAIClient:
    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.chat = _RecordingChat(self)


class _RecordingChat:
    def __init__(self, parent: RecordingOpenAIClient) -> None:
        self.completions = _RecordingCompletions(parent)


class _RecordingCompletions:
    def __init__(self, parent: RecordingOpenAIClient) -> None:
        self._parent = parent

    def create(self, **kwargs: Any) -> Any:
        self._parent.calls.append(kwargs)
        return _RecordingResponse()


class _RecordingMessage:
    content = "安全摘要"


class _RecordingChoice:
    message = _RecordingMessage()


class _RecordingResponse:
    model = "fake-model"
    choices = [_RecordingChoice()]
    usage = {"total_tokens": 3}


def test_classify_extract_llm_prompt_uses_clean_text_masked_only(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    raw_content = "加微信 13812341234 进体验群看内部资料"
    clean_intel = CleanIntel(
        id="clean-001",
        raw_intel_id="intel-001",
        clean_text_masked="加微信 **** 进体验群看内部资料",
        redaction_status=RedactionStatus.REDACTED,
        pii_flags=["phone"],
    )

    calls: list[dict[str, Any]] = []

    def fake_call_llm(prompt: str, model: str, **kwargs: Any) -> dict[str, Any]:
        calls.append({"prompt": prompt, "model": model, "kwargs": kwargs})
        return {"result": {"text": '{"entities": []}'}}

    monkeypatch.setattr(classify_extract, "call_llm", fake_call_llm)

    classify_extract.run(
        [clean_intel],
        llm_enabled=True,
        llm_allow_network=True,
        llm_model="compatible-model",
        llm_cache_dir=tmp_path,
    )

    assert len(calls) == 1
    sent_prompt = calls[0]["prompt"]
    assert clean_intel.clean_text_masked in sent_prompt
    assert raw_content not in sent_prompt
    assert clean_intel.raw_intel_id not in sent_prompt
    assert "13812341234" not in sent_prompt
    assert calls[0]["kwargs"]["allow_network"] is True
    assert calls[0]["kwargs"]["cache_dir"] == tmp_path


def test_llm_network_is_disabled_by_default_even_with_client(
    tmp_path: Path,
) -> None:
    client = RecordingOpenAIClient()

    with pytest.raises(llm.LLMCacheMissError, match="allow_network=True"):
        llm.call_llm(
            "脱敏后的情报摘要",
            "compatible-model",
            cache_dir=tmp_path,
            client=client,
            temperature=0,
        )

    assert client.calls == []


def test_llm_network_requires_explicit_allow_network_true(tmp_path: Path) -> None:
    client = RecordingOpenAIClient()

    llm.call_llm(
        "脱敏后的情报摘要",
        "compatible-model",
        cache_dir=tmp_path,
        client=client,
        allow_network=True,
        temperature=0,
    )

    assert len(client.calls) == 1


def test_llm_default_offline_path_does_not_create_provider_client(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fail_create_client(**_kwargs: Any) -> None:
        raise AssertionError("default offline path must not create a provider client")

    monkeypatch.setattr(llm, "create_openai_client", fail_create_client)

    with pytest.raises(llm.LLMCacheMissError):
        llm.call_llm(
            "脱敏后的情报摘要",
            "compatible-model",
            cache_dir=tmp_path,
            temperature=0,
        )
