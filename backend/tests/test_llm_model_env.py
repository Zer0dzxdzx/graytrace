"""Tests for classify_extract.resolve_llm_model env-var resolution.

Regression for the Day 4 bug where ``DEFAULT_LLM_MODEL`` (the offline-demo
placeholder) was sent to real providers, causing DeepSeek to reject calls with
``invalid_request_error``.
"""
from __future__ import annotations

import pytest

from backend.agents import classify_extract


def test_resolve_llm_model_returns_default_when_env_missing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv(classify_extract.LLM_MODEL_ENV_VAR, raising=False)

    assert classify_extract.resolve_llm_model() == classify_extract.DEFAULT_LLM_MODEL


def test_resolve_llm_model_reads_env_var(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv(classify_extract.LLM_MODEL_ENV_VAR, "deepseek-v4-flash")

    assert classify_extract.resolve_llm_model() == "deepseek-v4-flash"


def test_resolve_llm_model_treats_blank_env_as_unset(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv(classify_extract.LLM_MODEL_ENV_VAR, "   ")

    assert classify_extract.resolve_llm_model() == classify_extract.DEFAULT_LLM_MODEL


def test_seed_llm_cache_uses_resolved_model(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The seeder script must respect LLM_MODEL too (it was the original bug)."""
    monkeypatch.setenv(classify_extract.LLM_MODEL_ENV_VAR, "deepseek-v4-flash")

    from scripts import seed_llm_cache

    assert seed_llm_cache._llm_model() == "deepseek-v4-flash"
