from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from backend.core.llm import hash_input, load_cache
from scripts import seed_llm_cache

DEFAULT_REPORT_TEXT = json.dumps(
    {
        "title": "灰黑产引流链路研判",
        "sections": [
            {
                "heading": "风险摘要",
                "body": "发现可疑引流链路，需结合证据继续核查。",
                "evidenceIds": [],
            }
        ],
        "evidenceIds": [],
    },
    ensure_ascii=False,
)


class FakeOpenAIClient:
    def __init__(self, text: str | list[str]) -> None:
        self.calls: list[dict[str, Any]] = []
        texts = [text, DEFAULT_REPORT_TEXT] if isinstance(text, str) else text
        self.chat = _FakeChat(self, texts)


class _FakeChat:
    def __init__(self, parent: FakeOpenAIClient, texts: list[str]) -> None:
        self.completions = _FakeCompletions(parent, texts)


class _FakeCompletions:
    def __init__(self, parent: FakeOpenAIClient, texts: list[str]) -> None:
        self._parent = parent
        self._texts = texts

    def create(self, **kwargs: Any) -> Any:
        self._parent.calls.append(kwargs)
        index = min(len(self._parent.calls) - 1, len(self._texts) - 1)
        return _FakeResponse(self._texts[index])


class _FakeResponse:
    model = "fake-model"
    usage = {"total_tokens": 3}

    def __init__(self, text: str) -> None:
        self.choices = [_FakeChoice(text)]


class _FakeChoice:
    def __init__(self, text: str) -> None:
        self.message = _FakeMessage(text)


class _FakeMessage:
    def __init__(self, content: str) -> None:
        self.content = content


class FailingOpenAIClient:
    def __init__(self) -> None:
        self.chat = _FailingChat()


class _FailingChat:
    def __init__(self) -> None:
        self.completions = _FailingCompletions()


class _FailingCompletions:
    def create(self, **kwargs: Any) -> Any:
        raise RuntimeError("provider unavailable")


class ReportFailingOpenAIClient:
    def __init__(self, classify_text: str) -> None:
        self.calls: list[dict[str, Any]] = []
        self.chat = _ReportFailingChat(self, classify_text)


class _ReportFailingChat:
    def __init__(self, parent: ReportFailingOpenAIClient, classify_text: str) -> None:
        self.completions = _ReportFailingCompletions(parent, classify_text)


class _ReportFailingCompletions:
    def __init__(self, parent: ReportFailingOpenAIClient, classify_text: str) -> None:
        self._parent = parent
        self._classify_text = classify_text

    def create(self, **kwargs: Any) -> Any:
        self._parent.calls.append(kwargs)
        if len(self._parent.calls) == 1:
            return _FakeResponse(self._classify_text)
        raise RuntimeError("report provider unavailable")


def _write_samples(path: Path) -> None:
    path.write_text(
        json.dumps(
            [
                {
                    "id": "intel-001",
                    "content": (
                        "联系 13812341234 访问 https://evil.example/a 加 wx_rawabc "
                        "或 a@evil.example 群号:123456"
                    ),
                    "sourceType": "simulated",
                    "createdAt": "2026-05-21T09:00:00Z",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )


def test_filter_samples_by_intel_ids() -> None:
    samples = [
        {"id": "intel-030", "content": "旧样例"},
        {"id": "intel-031", "content": "新样例 31"},
        {"id": "intel-050", "content": "新样例 50"},
    ]

    selected = seed_llm_cache.filter_samples_by_intel_ids(
        samples,
        ["intel-031", "intel-050"],
    )

    assert [item["id"] for item in selected] == ["intel-031", "intel-050"]


def test_seed_cache_writes_real_llm_cache_key_and_sanitized_payload(
    tmp_path: Path,
    monkeypatch: Any,
) -> None:
    # 显式清掉 LLM_MODEL：把测试拉回"无 env 时退回 DEFAULT_LLM_MODEL"的语义，
    # 不受运行环境 .env / 跨 test 残留影响。
    monkeypatch.delenv("LLM_MODEL", raising=False)
    samples_path = tmp_path / "samples.json"
    cache_dir = tmp_path / "cache"
    _write_samples(samples_path)
    classify_text = json.dumps(
        {
            "entities": [
                {
                    "type": "contact",
                    "valueMasked": "13812341234",
                    "confidence": 0.9,
                },
                {
                    "type": "link",
                    "valueMasked": "https://evil.example/a",
                    "confidence": 0.9,
                },
                {
                    "type": "account",
                    "valueMasked": "wx_rawabc",
                    "confidence": 0.9,
                },
                {
                    "type": "group",
                    "valueMasked": "群号:123456",
                    "confidence": 0.9,
                },
            ],
            "riskFinding": {
                "riskType": "fraud_traffic",
                "riskLevel": "high",
                "confidence": 0.9,
            },
        },
        ensure_ascii=False,
    )
    client = FakeOpenAIClient(
        [
            classify_text,
            json.dumps(
                {
                    "title": "灰黑产引流链路研判",
                    "sections": [
                        {
                            "heading": "风险摘要",
                            "body": "发现账号和群组引流行为，风险等级较高。",
                            "evidenceIds": [],
                        }
                    ],
                    "evidenceIds": [],
                },
                ensure_ascii=False,
            ),
        ]
    )
    monkeypatch.setattr(seed_llm_cache, "create_openai_client", lambda: client)

    summary = seed_llm_cache.seed_cache(
        samples_path=samples_path,
        cache_dir=cache_dir,
    )

    assert summary.written == 1
    assert len(client.calls) == 2
    assert client.calls[0]["temperature"] == 0
    assert client.calls[0]["model"] == seed_llm_cache.classify_extract.DEFAULT_LLM_MODEL
    assert client.calls[1]["temperature"] == 0
    assert client.calls[1]["model"] == seed_llm_cache.report_generate.DEFAULT_LLM_MODEL

    classify_prompt = client.calls[0]["messages"][0]["content"]
    report_prompt = client.calls[1]["messages"][0]["content"]
    classify_key = hash_input(
        classify_prompt,
        seed_llm_cache.classify_extract.DEFAULT_LLM_MODEL,
        {"temperature": 0},
    )
    report_key = hash_input(
        report_prompt,
        seed_llm_cache.report_generate.DEFAULT_LLM_MODEL,
        {"temperature": 0},
    )
    files = list(cache_dir.glob("*.json"))
    assert {file.name for file in files} == {f"{classify_key}.json", f"{report_key}.json"}
    assert load_cache(classify_key, cache_dir) is not None
    assert load_cache(report_key, cache_dir) is not None

    payload_text = "\n".join(file.read_text(encoding="utf-8") for file in files)
    sent_prompt = "\n".join([classify_prompt, report_prompt])
    assert "结构化分析报告" in report_prompt
    assert "13812341234" not in payload_text
    assert "https://evil.example" not in payload_text
    assert "wx_rawabc" not in payload_text
    assert "a@evil.example" not in payload_text
    assert "123456" not in payload_text
    assert "13812341234" not in sent_prompt
    assert "https://evil.example" not in sent_prompt


def test_clean_intel_from_sample_preserves_pii_flags() -> None:
    clean_intel = seed_llm_cache._clean_intel_from_sample(
        {
            "id": "intel-phone",
            "content": "联系 13812341234 看资料",
        },
        0,
    )

    assert clean_intel.clean_text_masked == "联系 **** 看资料"
    assert clean_intel.pii_flags == ["phone"]


@pytest.mark.parametrize(
    ("sensitive_value", "forbidden_values"),
    [
        ("微信号：abc123", ["abc123"]),
        ("VX: abc123", ["abc123"]),
        ("QQ号: 12345678", ["12345678"]),
        ("TG号: frauddesk", ["frauddesk"]),
        ("微信 abc123", ["abc123"]),
        ("telegram frauddesk", ["frauddesk"]),
        ("+86 138 1234 1234", ["138 1234 1234"]),
        ("+1 415 555 0199", ["415 555 0199"]),
        ("138-1234-1234", ["138-1234-1234"]),
        ("010-12345678", ["010-12345678"]),
        ("www.evil.example/path", ["www.evil.example", "evil.example", "/path"]),
        ("evil.example/path", ["evil.example", "/path"]),
        ("t.me/frauddesk", ["t.me", "frauddesk"]),
        ("foo+tag@example.com", ["foo+tag", "example.com"]),
        ("mail_****@example.com", ["mail_****@example.com", "example.com"]),
        ("加群123456789", ["123456789"]),
        ("群 123456789", ["123456789"]),
        ("进群 123456789", ["123456789"]),
        ("群ID: 123456789", ["123456789"]),
        ("群号码-123456789", ["123456789"]),
    ],
)
def test_seed_cache_masks_contact_variants_in_prompt_and_payload(
    tmp_path: Path,
    monkeypatch: Any,
    sensitive_value: str,
    forbidden_values: list[str],
) -> None:
    samples_path = tmp_path / "samples.json"
    cache_dir = tmp_path / "cache"
    samples_path.write_text(
        json.dumps(
            [
                {
                    "id": "intel-variant",
                    "content": f"联系 {sensitive_value} 看资料",
                    "sourceType": "simulated",
                    "createdAt": "2026-05-21T09:00:00Z",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    client = FakeOpenAIClient(
        json.dumps({"riskFinding": {"riskType": "fraud_traffic", "riskLevel": "low"}})
    )
    monkeypatch.setattr(seed_llm_cache, "create_openai_client", lambda: client)

    seed_llm_cache.seed_cache(samples_path=samples_path, cache_dir=cache_dir)

    sent_prompt = "\n".join(call["messages"][0]["content"] for call in client.calls)
    cache_payload = "\n".join(
        path.read_text(encoding="utf-8") for path in cache_dir.glob("*.json")
    )
    for forbidden_value in forbidden_values:
        assert forbidden_value not in sent_prompt
        assert forbidden_value not in cache_payload


def test_seed_cache_dry_run_does_not_call_or_write(
    tmp_path: Path,
    monkeypatch: Any,
) -> None:
    samples_path = tmp_path / "samples.json"
    cache_dir = tmp_path / "cache"
    _write_samples(samples_path)
    client = FakeOpenAIClient("{}")
    monkeypatch.setattr(seed_llm_cache, "create_openai_client", lambda: client)

    summary = seed_llm_cache.seed_cache(
        samples_path=samples_path,
        cache_dir=cache_dir,
        dry_run=True,
    )

    assert summary.planned == 1
    assert summary.written == 0
    assert client.calls == []
    assert not cache_dir.exists()


def test_seed_cache_rejects_unparseable_llm_payload(
    tmp_path: Path,
    monkeypatch: Any,
) -> None:
    samples_path = tmp_path / "samples.json"
    cache_dir = tmp_path / "cache"
    _write_samples(samples_path)
    client = FakeOpenAIClient("not-json")
    monkeypatch.setattr(seed_llm_cache, "create_openai_client", lambda: client)

    with pytest.raises(RuntimeError, match="unparseable LLM cache payload"):
        seed_llm_cache.seed_cache(samples_path=samples_path, cache_dir=cache_dir)
    assert list(cache_dir.glob("*.json")) == []


def test_seed_cache_exposes_provider_errors(
    tmp_path: Path,
    monkeypatch: Any,
) -> None:
    samples_path = tmp_path / "samples.json"
    cache_dir = tmp_path / "cache"
    _write_samples(samples_path)
    monkeypatch.setattr(seed_llm_cache, "create_openai_client", FailingOpenAIClient)

    with pytest.raises(RuntimeError, match="provider unavailable"):
        seed_llm_cache.seed_cache(samples_path=samples_path, cache_dir=cache_dir)
    assert list(cache_dir.glob("*.json")) == []


def test_seed_cache_exposes_report_provider_errors(
    tmp_path: Path,
    monkeypatch: Any,
) -> None:
    samples_path = tmp_path / "samples.json"
    cache_dir = tmp_path / "cache"
    _write_samples(samples_path)
    client = ReportFailingOpenAIClient(
        json.dumps(
            {
                "riskFinding": {
                    "riskType": "fraud_traffic",
                    "riskLevel": "low",
                    "confidence": 0.8,
                }
            },
            ensure_ascii=False,
        )
    )
    monkeypatch.setattr(seed_llm_cache, "create_openai_client", lambda: client)

    with pytest.raises(RuntimeError, match="report provider unavailable"):
        seed_llm_cache.seed_cache(samples_path=samples_path, cache_dir=cache_dir)


def test_seed_cache_rejects_non_object_samples(tmp_path: Path) -> None:
    samples_path = tmp_path / "samples.json"
    samples_path.write_text(json.dumps(["bad"]), encoding="utf-8")

    try:
        seed_llm_cache.seed_cache(samples_path=samples_path, cache_dir=tmp_path / "cache")
    except ValueError as error:
        assert "JSON objects only" in str(error)
    else:
        raise AssertionError("expected ValueError")


def test_seed_cache_rejects_missing_or_non_string_content(tmp_path: Path) -> None:
    samples_path = tmp_path / "samples.json"
    samples_path.write_text(
        json.dumps(
            [
                {
                    "id": "intel-bad",
                    "content": {"nested": "not-text"},
                    "sourceType": "simulated",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    try:
        seed_llm_cache.seed_cache(samples_path=samples_path, cache_dir=tmp_path / "cache")
    except ValueError as error:
        assert "content" in str(error)
    else:
        raise AssertionError("expected ValueError")
