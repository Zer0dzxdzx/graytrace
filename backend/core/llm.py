from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
import threading
from collections.abc import Callable
from pathlib import Path
from typing import Any, Protocol

from openai import OpenAI

from backend.core.safety import contains_unmasked_sensitive_value

DEFAULT_CACHE_DIR = Path(__file__).resolve().parents[2] / "data" / "demo" / "llm_cache"
_CACHE_KEY_PATTERN = re.compile(r"^[a-f0-9]{64}$")
# Windows 上，文件只要被别的线程打开着就不能替换，resolve() 和 exists() 也会打开它。
# 所以凡是碰缓存文件的步骤都排队。
_CACHE_FILE_LOCK = threading.Lock()


class LLMCacheMissError(RuntimeError):
    """Raised when offline demo mode has no cached LLM payload."""


class InvalidLLMCacheKeyError(ValueError):
    """Raised when a cache key is not a hash_input() SHA-256 key."""


class UnsafeLLMCachePayloadError(ValueError):
    """Raised when a cache payload attempts to store raw intelligence text."""


class OpenAICompatibleClient(Protocol):
    chat: Any


ALLOWED_PAYLOAD_FIELDS = frozenset({"evidence_ids", "metadata", "result", "usage"})
RAW_TEXT_FIELD_NAMES = frozenset(
    {
        "content",
        "input",
        "inputs",
        "message",
        "original",
        "prompt",
        "raw_content",
        "raw_intel",
        "raw_prompt",
        "raw_text",
        "source",
        "text",
    }
)


def _validate_cache_key(key: str) -> None:
    if _CACHE_KEY_PATTERN.fullmatch(key) is None:
        raise InvalidLLMCacheKeyError(
            "LLM cache key must be a 64-character lowercase SHA-256 hex digest"
        )


def _cache_path(key: str, cache_dir: str | Path) -> Path:
    _validate_cache_key(key)
    base_dir = Path(cache_dir).resolve()
    cache_path = (base_dir / f"{key}.json").resolve()
    if cache_path.parent != base_dir:
        raise InvalidLLMCacheKeyError("LLM cache key resolves outside cache_dir")
    return cache_path


def _find_raw_text_field(payload: Any, path: tuple[str, ...] = ()) -> str | None:
    if isinstance(payload, dict):
        for key, value in payload.items():
            next_path = (*path, key)
            if key in RAW_TEXT_FIELD_NAMES and next_path != ("result", "text"):
                return key
            nested = _find_raw_text_field(value, next_path)
            if nested is not None:
                return nested
    if isinstance(payload, list):
        for item in payload:
            nested = _find_raw_text_field(item, path)
            if nested is not None:
                return nested
    return None


def _validate_payload(payload: dict[str, Any]) -> None:
    unsupported_fields = set(payload) - ALLOWED_PAYLOAD_FIELDS
    if unsupported_fields:
        field = sorted(unsupported_fields)[0]
        raise UnsafeLLMCachePayloadError(
            f"LLM cache payload field is not allowed: {field}"
        )

    unsafe_field = _find_raw_text_field(payload)
    if unsafe_field is not None:
        raise UnsafeLLMCachePayloadError(
            f"LLM cache payload must not include raw text field: {unsafe_field}"
        )

    if contains_unmasked_sensitive_value(payload):
        raise UnsafeLLMCachePayloadError(
            "LLM cache payload must not include unmasked sensitive values"
        )


def hash_input(prompt: str, model: str, params: dict[str, Any] | None = None) -> str:
    """Return a stable SHA-256 cache key for a sanitized LLM request.

    The prompt passed here must already be compliance-cleaned and redacted.
    Do not call this module with raw intelligence text or unmasked PII.
    """
    normalized = {
        "model": model,
        "params": params or {},
        "prompt": prompt,
    }
    encoded = json.dumps(
        normalized,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def load_cache(key: str, cache_dir: str | Path = DEFAULT_CACHE_DIR) -> dict[str, Any] | None:
    """Load a cached JSON payload by key, returning None when it is absent."""
    with _CACHE_FILE_LOCK:
        cache_path = _cache_path(key, cache_dir)
        if not cache_path.exists():
            return None
        text = cache_path.read_text(encoding="utf-8")
    payload = json.loads(text)
    if not isinstance(payload, dict):
        raise ValueError(f"LLM cache payload must be a JSON object: {cache_path}")
    _validate_payload(payload)
    return payload


def save_cache(
    key: str,
    payload: dict[str, Any],
    cache_dir: str | Path = DEFAULT_CACHE_DIR,
) -> Path:
    """Persist a sanitized LLM payload as JSON.

    Callers must only save payloads derived from compliance-cleaned prompts and
    redacted outputs. This cache must not contain raw intelligence text.
    """
    _validate_payload(payload)
    with _CACHE_FILE_LOCK:
        cache_path = _cache_path(key, cache_dir)
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    # 用唯一临时文件而非固定的 key.json.tmp。在线多条情报清洗后文本相同会命中
    # 同一 cache key,classify_extract 的并行路径会并发 save_cache;若共享同一
    # 临时路径,先 replace 的线程把临时文件搬走,后到线程 replace 同一路径抛
    # FileNotFoundError → 被 _try_apply_llm_fallback 吞掉 → 该 intel 静默丢失 LLM
    # 补充实体/风险升级。每写各自唯一临时文件 + 原子 os.replace(同 key 同 payload,
    # last-wins 内容一致),并发安全。
    fd, tmp_name = tempfile.mkstemp(prefix=cache_path.name + ".", dir=str(cache_path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            json.dump(payload, file, ensure_ascii=False, indent=2, sort_keys=True)
            file.write("\n")
        with _CACHE_FILE_LOCK:
            os.replace(tmp_name, cache_path)
    except BaseException:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise
    return cache_path


def create_openai_client(
    *,
    api_key: str | None = None,
    base_url: str | None = None,
) -> OpenAI:
    """Create an OpenAI-compatible SDK client from explicit args or env vars."""
    return OpenAI(
        api_key=api_key or os.environ.get("OPENAI_API_KEY"),
        base_url=base_url or os.environ.get("OPENAI_BASE_URL"),
    )


def _response_text(response: Any) -> str:
    content = response.choices[0].message.content
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(str(part) for part in content)
    return str(content)


def _response_usage(response: Any) -> Any:
    usage = getattr(response, "usage", None)
    if hasattr(usage, "model_dump"):
        return usage.model_dump()
    return usage


def call_llm(
    prompt: str,
    model: str,
    cache_dir: str | Path = DEFAULT_CACHE_DIR,
    client: OpenAICompatibleClient | None = None,
    allow_network: bool = False,
    api_key: str | None = None,
    base_url: str | None = None,
    *,
    validate: Callable[[dict[str, Any]], Any] | None = None,
    **params: Any,
) -> dict[str, Any]:
    """Return a cached or explicitly requested OpenAI-compatible LLM response.

    The prompt must be compliance-cleaned and redacted before calling, because
    the cache key and payload files must never store unmasked intelligence text.
    Network calls are opt-in so the offline demo path remains deterministic.
    ``validate`` should raise on a reply the caller cannot use. Such a reply is
    not cached, so the model is asked again next time. It is not part of the key.
    """
    key = hash_input(prompt, model, params)
    cached = load_cache(key, cache_dir)
    if cached is not None:
        return cached
    if allow_network:
        llm_client = client or create_openai_client(api_key=api_key, base_url=base_url)
        response = llm_client.chat.completions.create(
            model=model,
            messages=[{"role": "user", "content": prompt}],
            **params,
        )
        payload = {
            "result": {"text": _response_text(response)},
            "metadata": {"model": getattr(response, "model", model)},
            "usage": _response_usage(response),
        }
        if validate is not None:
            validate(payload)
        save_cache(key, payload, cache_dir)
        return payload
    raise LLMCacheMissError(
        f"LLM cache miss for model={model!r}, key={key}. "
        "Offline demo mode does not call real providers unless allow_network=True; "
        "generate and review a sanitized cache payload before running this path."
    )
