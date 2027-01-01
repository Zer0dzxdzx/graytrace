from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from backend.core.llm import (
    InvalidLLMCacheKeyError,
    LLMCacheMissError,
    UnsafeLLMCachePayloadError,
    call_llm,
    create_openai_client,
    hash_input,
    load_cache,
    save_cache,
)


class FakeOpenAIClient:
    def __init__(self, text: str = "在线兼容响应") -> None:
        self.calls: list[dict[str, Any]] = []
        self.chat = _FakeChat(self, text)


class _FakeChat:
    def __init__(self, parent: FakeOpenAIClient, text: str) -> None:
        self.completions = _FakeCompletions(parent, text)


class _FakeCompletions:
    def __init__(self, parent: FakeOpenAIClient, text: str) -> None:
        self._parent = parent
        self._text = text

    def create(self, **kwargs: Any) -> Any:
        self._parent.calls.append(kwargs)
        return _FakeResponse(self._text)


class _FakeResponse:
    model = "fake-model"

    def __init__(self, text: str) -> None:
        self.choices = [_FakeChoice(text)]
        self.usage = {"total_tokens": 3}


class _FakeChoice:
    def __init__(self, text: str) -> None:
        self.message = _FakeMessage(text)


class _FakeMessage:
    def __init__(self, content: str) -> None:
        self.content = content


def test_hash_input_is_stable_for_equivalent_params() -> None:
    key_a = hash_input(
        prompt="脱敏后的情报摘要",
        model="offline-demo-model",
        params={"temperature": 0, "tags": ["risk", "fraud"]},
    )
    key_b = hash_input(
        prompt="脱敏后的情报摘要",
        model="offline-demo-model",
        params={"tags": ["risk", "fraud"], "temperature": 0},
    )

    assert key_a == key_b
    assert len(key_a) == 64


def test_hash_input_changes_when_request_changes() -> None:
    base = hash_input("脱敏后的情报摘要", "offline-demo-model", {"temperature": 0})

    assert hash_input("另一段脱敏摘要", "offline-demo-model", {"temperature": 0}) != base
    assert hash_input("脱敏后的情报摘要", "another-model", {"temperature": 0}) != base
    assert hash_input("脱敏后的情报摘要", "offline-demo-model", {"temperature": 1}) != base


def test_cache_round_trips_json_payload(tmp_path: Path) -> None:
    key = hash_input("脱敏后的情报摘要", "offline-demo-model", {"temperature": 0})
    payload = {
        "result": {"text": "风险等级：高"},
        "evidence_ids": ["evidence-001"],
    }

    save_cache(key, payload, tmp_path)
    loaded = load_cache(key, tmp_path)

    assert loaded == payload
    assert json.loads((tmp_path / f"{key}.json").read_text(encoding="utf-8")) == payload


def test_save_cache_rejects_raw_prompt_fields(tmp_path: Path) -> None:
    with pytest.raises(UnsafeLLMCachePayloadError, match="raw_prompt"):
        save_cache(
            hash_input("脱敏后的情报摘要", "offline-demo-model", {"temperature": 0}),
            {"raw_prompt": "未脱敏原始情报"},
            tmp_path,
        )


def test_load_cache_rejects_unsafe_cached_payload(tmp_path: Path) -> None:
    key = hash_input("脱敏后的情报摘要", "offline-demo-model", {"temperature": 0})
    (tmp_path / f"{key}.json").write_text(
        json.dumps({"raw_prompt": "未脱敏原始情报"}, ensure_ascii=False),
        encoding="utf-8",
    )

    with pytest.raises(UnsafeLLMCachePayloadError, match="raw_prompt"):
        load_cache(key, tmp_path)


def test_cache_rejects_raw_prompt_inside_result(tmp_path: Path) -> None:
    key = hash_input("脱敏后的情报摘要", "offline-demo-model", {"temperature": 0})

    with pytest.raises(UnsafeLLMCachePayloadError, match="raw_prompt"):
        save_cache(key, {"result": {"raw_prompt": "未脱敏原始情报"}}, tmp_path)


@pytest.mark.parametrize(
    ("field_name", "payload"),
    [
        ("content", {"content": "未脱敏原始情报"}),
        ("content", {"result": {"content": "未脱敏原始情报"}}),
        ("content", {"metadata": {"items": [{"content": "未脱敏原始情报"}]}}),
        ("text", {"metadata": {"text": "未脱敏原始情报"}}),
        ("text", {"metadata": {"nested": {"text": "未脱敏原始情报"}}}),
        ("prompt", {"metadata": {"prompt": "未脱敏原始情报"}}),
        ("prompt", {"usage": {"items": [{"prompt": "未脱敏原始情报"}]}}),
        ("raw_content", {"result": {"raw_content": "未脱敏原始情报"}}),
        ("raw_intel", {"metadata": {"raw_intel": "未脱敏原始情报"}}),
        ("raw_prompt", {"result": {"raw_prompt": "未脱敏原始情报"}}),
        ("raw_prompt", {"metadata": {"nested": [{"raw_prompt": "未脱敏原始情报"}]}}),
        ("raw_text", {"usage": {"raw_text": "未脱敏原始情报"}}),
    ],
)
def test_cache_rejects_raw_text_payload_fields(
    tmp_path: Path,
    field_name: str,
    payload: dict[str, Any],
) -> None:
    key = hash_input("脱敏后的情报摘要", "offline-demo-model", {"temperature": 0})

    with pytest.raises(UnsafeLLMCachePayloadError, match=field_name):
        save_cache(key, payload, tmp_path)


def test_cache_rejects_path_traversal_key(tmp_path: Path) -> None:
    payload = {"result": {"text": "风险等级：高"}}

    with pytest.raises(InvalidLLMCacheKeyError):
        save_cache("../outside", payload, tmp_path)

    with pytest.raises(InvalidLLMCacheKeyError):
        load_cache("../outside", tmp_path)

    assert not (tmp_path.parent / "outside.json").exists()


def test_call_llm_reads_existing_demo_cache(tmp_path: Path) -> None:
    prompt = "脱敏后的情报摘要"
    model = "offline-demo-model"
    params = {"temperature": 0}
    payload = {"result": {"text": "命中离线缓存"}}
    key = hash_input(prompt, model, params)
    save_cache(key, payload, tmp_path)

    assert call_llm(prompt, model, cache_dir=tmp_path, **params) == payload


def test_call_llm_cache_hit_does_not_call_openai_client(tmp_path: Path) -> None:
    prompt = "脱敏后的情报摘要"
    model = "offline-demo-model"
    params = {"temperature": 0}
    payload = {"result": {"text": "命中离线缓存"}}
    key = hash_input(prompt, model, params)
    save_cache(key, payload, tmp_path)
    client = FakeOpenAIClient()

    result = call_llm(
        prompt,
        model,
        cache_dir=tmp_path,
        client=client,
        allow_network=True,
        **params,
    )

    assert result == payload
    assert client.calls == []


def test_call_llm_raises_clear_error_when_cache_missing(tmp_path: Path) -> None:
    client = FakeOpenAIClient()

    with pytest.raises(LLMCacheMissError, match="LLM cache miss"):
        call_llm(
            "脱敏后的情报摘要",
            "offline-demo-model",
            cache_dir=tmp_path,
            client=client,
            temperature=0,
        )

    assert client.calls == []


def test_call_llm_can_use_openai_compatible_client_on_explicit_network_opt_in(
    tmp_path: Path,
) -> None:
    prompt = "脱敏后的情报摘要"
    model = "compatible-model"
    params = {"temperature": 0}
    client = FakeOpenAIClient(text="风险等级：高")

    result = call_llm(
        prompt,
        model,
        cache_dir=tmp_path,
        client=client,
        allow_network=True,
        **params,
    )

    assert result["result"]["text"] == "风险等级：高"
    assert result["metadata"]["model"] == "fake-model"
    assert client.calls == [
        {
            "model": model,
            "messages": [{"role": "user", "content": prompt}],
            "temperature": 0,
        }
    ]
    key = hash_input(prompt, model, params)
    assert load_cache(key, tmp_path) == result


def test_call_llm_does_not_cache_a_reply_that_fails_validation(tmp_path: Path) -> None:
    client = FakeOpenAIClient()

    def reject(payload: dict[str, object]) -> None:
        raise ValueError("bad reply")

    with pytest.raises(ValueError, match="bad reply"):
        call_llm(
            "safe prompt", "m", cache_dir=tmp_path, client=client, allow_network=True, validate=reject
        )
    assert list(tmp_path.iterdir()) == []

    payload = call_llm(
        "safe prompt", "m", cache_dir=tmp_path, client=client, allow_network=True, validate=dict
    )
    # validate 不进缓存键，也不发给模型
    assert load_cache(hash_input("safe prompt", "m"), tmp_path) == payload
    assert all("validate" not in call for call in client.calls)


def test_call_llm_rejects_unmasked_sensitive_response_text(tmp_path: Path) -> None:
    prompt = "脱敏后的情报摘要"
    model = "compatible-model"
    params = {"temperature": 0}
    client = FakeOpenAIClient(
        text='{"entities":[{"type":"contact","valueMasked":"13812341234"}]}'
    )

    with pytest.raises(UnsafeLLMCachePayloadError, match="unmasked sensitive"):
        call_llm(
            prompt,
            model,
            cache_dir=tmp_path,
            client=client,
            allow_network=True,
            **params,
        )

    key = hash_input(prompt, model, params)
    assert not (tmp_path / f"{key}.json").exists()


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
def test_call_llm_rejects_unmasked_sensitive_variants(
    tmp_path: Path,
    sensitive_value: str,
) -> None:
    prompt = "脱敏后的情报摘要"
    model = "compatible-model"
    params = {"temperature": 0}
    client = FakeOpenAIClient(
        text=json.dumps(
            {
                "entities": [
                    {
                        "type": "contact",
                        "valueMasked": sensitive_value,
                    }
                ]
            },
            ensure_ascii=False,
        )
    )

    with pytest.raises(UnsafeLLMCachePayloadError, match="unmasked sensitive"):
        call_llm(
            prompt,
            model,
            cache_dir=tmp_path,
            client=client,
            allow_network=True,
            **params,
        )


def test_create_openai_client_uses_configurable_base_url(monkeypatch: pytest.MonkeyPatch) -> None:
    created: dict[str, Any] = {}

    class FakeOpenAI:
        def __init__(self, **kwargs: Any) -> None:
            created.update(kwargs)

    monkeypatch.setattr("backend.core.llm.OpenAI", FakeOpenAI)
    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.setenv("OPENAI_BASE_URL", "https://llm.example/v1")

    create_openai_client()

    assert created["api_key"] == "test-key"
    assert created["base_url"] == "https://llm.example/v1"


def test_save_cache_concurrent_same_key_writes_do_not_race(tmp_path: Path) -> None:
    """并发写同一 cache key 不抛异常、无临时文件残骸(唯一临时文件回归)。

    在线多条相同清洗文本命中同一 key,classify_extract 并行路径会并发 save_cache。
    旧实现用固定 key.json.tmp:先 replace 的线程把临时文件搬走,后到线程 replace
    同一路径抛 FileNotFoundError → 被 _try_apply_llm_fallback 吞掉 → 该 intel 静默
    丢失 LLM 补充。改唯一临时文件后并发安全。
    """
    from concurrent.futures import ThreadPoolExecutor

    key = hash_input("相同的脱敏文本", "offline-demo-model", {"temperature": 0})
    payload = {"result": {"text": "风险等级：高"}, "evidence_ids": ["evidence-001"]}

    errors: list[BaseException] = []

    def _save(_: int) -> None:
        try:
            save_cache(key, payload, tmp_path)
        except BaseException as exc:  # noqa: BLE001 — 捕获以断言并发下零异常
            errors.append(exc)

    with ThreadPoolExecutor(max_workers=8) as executor:
        list(executor.map(_save, range(32)))

    def _load(_: int) -> None:
        try:
            assert load_cache(key, tmp_path) == payload
        except BaseException as exc:  # noqa: BLE001
            errors.append(exc)

    # 边读边写：Windows 上读的一方也可能被拒绝
    with ThreadPoolExecutor(max_workers=8) as executor:
        list(executor.map(lambda i: (_save if i % 2 else _load)(i), range(200)))

    assert errors == []
    assert load_cache(key, tmp_path) == payload
    # 写入完成后不应残留任何 key.json.<random> 临时文件
    assert list(tmp_path.glob(f"{key}.json.*")) == []
