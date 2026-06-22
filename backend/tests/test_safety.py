from __future__ import annotations

from time import perf_counter

import pytest

from backend.core.safety import (
    contains_unmasked_sensitive_value,
    mask_sensitive_text,
)


@pytest.mark.parametrize(
    "value",
    [
        "https://evil.example/path",
        "www.evil.example/path",
        "evil.example/path",
        "t.me/frauddesk",
        "telegram.me/frauddesk",
        "foo+tag@example.com",
        "+86 138 1234 1234",
        "+1 415 555 0199",
        "138-1234-1234",
        "010-12345678",
        "微信号：abc123",
        "VX: abc123",
        "QQ号: 12345678",
        "TG号: frauddesk",
        "telegram frauddesk",
        "账号 seller_live076",
        "@nb3344bot",
        "/qd@nb3344bot",
        "请您先添加我 Qnb3344bot",
        "请您先添加 alice12345",
        "添加 alice12345",
        "wx_rawabc",
        "群号:123456789",
        "加群123456789",
        {"result": {"text": '{"entities":[{"valueMasked":"13812341234"}]}'}},
    ],
)
def test_contains_unmasked_sensitive_value_rejects_contact_variants(value: object) -> None:
    assert contains_unmasked_sensitive_value(value)


@pytest.mark.parametrize(
    "value",
    [
        "https://****",
        "www.****",
        "138****1234",
        "+86 ****",
        "微信号：****",
        "VX: ****",
        "QQ号: ****",
        "TG号: ****",
        "wx_****abc",
        "tg_****014",
        "群号:****",
        {"result": {"text": '{"entities":[{"valueMasked":"wx_****abc"}]}'}},
    ],
)
def test_contains_unmasked_sensitive_value_allows_masked_values(value: object) -> None:
    assert not contains_unmasked_sensitive_value(value)


def test_contains_unmasked_sensitive_value_allows_runtime_evidence_ids() -> None:
    payload = {
        "result": {"text": "风险等级：高"},
        "evidence_ids": ["evidence-001"],
    }

    assert not contains_unmasked_sensitive_value(payload)


@pytest.mark.parametrize(
    ("raw_value", "forbidden_values"),
    [
        ("访问 https://evil.example/path", ["https://evil.example", "evil.example"]),
        ("访问 www.evil.example/path", ["www.evil.example", "evil.example"]),
        ("访问 evil.example/path", ["evil.example", "/path"]),
        ("联系 t.me/frauddesk", ["t.me", "frauddesk"]),
        ("邮箱 foo+tag@example.com", ["foo+tag", "example.com"]),
        ("电话 +86 138 1234 1234", ["138 1234 1234"]),
        ("微信号：abc123", ["abc123"]),
        ("账号 seller_live076", ["seller_live076"]),
        ("用户名 seller-live-076", ["seller-live-076"]),
        ("请您先添加我 @nb3344bot", ["@nb3344bot", "nb3344bot"]),
        ("请您先添加我 frauddesk", ["frauddesk"]),
        ("请您先添加 alice12345", ["alice12345"]),
        ("添加 alice12345", ["alice12345"]),
        ("联系 frauddesk", ["frauddesk"]),
        ("私信 frauddesk", ["frauddesk"]),
        ("对我发送 /qd@nb3344bot", ["/qd@nb3344bot", "nb3344bot"]),
        ("请您先添加我 Qnb3344bot", ["Qnb3344bot", "nb3344bot"]),
        ("请您先添加我 @foo-bar", ["@foo-bar", "foo-bar", "-bar"]),
        ("请您先添加我 @foo.bar", ["@foo.bar", "foo.bar", ".bar"]),
        ("请您先添加我 Qnb3344bot-extra", ["Qnb3344bot-extra", "nb3344bot", "-extra"]),
        (
            "请您先添加我 Qnb3344bot.extra-more",
            ["Qnb3344bot.extra-more", "nb3344bot", ".extra", "-more"],
        ),
        (
            "对我发送 /qd@nb3344bot.extra-more",
            ["/qd@nb3344bot.extra-more", "nb3344bot", ".extra", "-more"],
        ),
        (
            "OCR 账号 Qnb3344bot.extra-more",
            ["Qnb3344bot.extra-more", "nb3344bot", ".extra", "-more"],
        ),
        ("群号:123456789", ["123456789"]),
    ],
)
def test_mask_sensitive_text_removes_raw_contact_fragments(
    raw_value: str,
    forbidden_values: list[str],
) -> None:
    masked = mask_sensitive_text(raw_value)

    for forbidden_value in forbidden_values:
        assert forbidden_value not in masked


@pytest.mark.parametrize(
    ("masked_value", "expected_value"),
    [
        ("https://example.com/****", "https://****"),
        ("www.example.com/****", "****"),
        ("t.me/****", "****"),
        ("telegram.me/****", "****"),
        ("mail_****@example.com", "****"),
    ],
)
def test_mask_sensitive_text_removes_domain_from_partially_masked_values(
    masked_value: str,
    expected_value: str,
) -> None:
    assert mask_sensitive_text(masked_value) == expected_value


def test_mask_sensitive_text_removes_ocr_spaced_phone_fragments() -> None:
    masked = mask_sensitive_text("图片 OCR：联系 1 3 8 1 2 3 4 5 6 7 8")

    assert "1 3 8 1 2 3 4 5 6 7 8" not in masked
    assert masked == "图片 OCR：联系 ****"


def test_mask_sensitive_text_keeps_non_phone_spaced_number_sequence() -> None:
    value = "订单号 1 2 3 4 5 6 7 8 9 0 1"

    assert mask_sensitive_text(value) == value


def test_mask_sensitive_text_handles_long_mention_like_tokens_without_seconds_of_backtracking() -> None:
    token = "@" + ("a-" * 8000) + "a"

    started_at = perf_counter()
    masked = mask_sensitive_text(token)
    elapsed = perf_counter() - started_at

    assert elapsed < 0.5
    assert len(masked) < 256
