from __future__ import annotations

import os
import pytest


@pytest.fixture(autouse=True)
def _fixed_code_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    """不设的话会在 data/cases/ 里真的生成一个密钥文件。"""
    monkeypatch.setenv("P2I_CODE_SECRET", "only-for-tests-0123456789abcdef-0123456789")


@pytest.fixture(autouse=True)
def _reset_llm_allow_network_env():
    """
    每个 test 之前清掉 LLM_ALLOW_NETWORK，防止 parametrize / 跨 test 泄漏导致
    真 LLM 调用 + cache 文件污染。
    """
    saved = os.environ.pop("LLM_ALLOW_NETWORK", None)
    try:
        yield
    finally:
        # test 内部如果用 monkeypatch.setenv 设过，monkeypatch teardown 已经清。
        # 这里只需还原 fixture 之前的状态。
        if saved is not None:
            os.environ["LLM_ALLOW_NETWORK"] = saved
        else:
            os.environ.pop("LLM_ALLOW_NETWORK", None)
