from __future__ import annotations

import pytest

from contracts.enums import RedactionStatus, SourcePolicy, SourceType
from contracts.models import RawIntelInternal

from backend.agents import compliance_clean
from backend.agents.compliance_clean import run, run_with_stats
from backend.core.pseudonym import codes_for_visitor


def _raw(
    content: str,
    *,
    id: str = "intel-001",
    source_policy: SourcePolicy = SourcePolicy.ALLOWED,
) -> RawIntelInternal:
    return RawIntelInternal(
        id=id,
        content=content,
        source_type=SourceType.SIMULATED,
        source_policy=source_policy,
        created_at="2026-05-21T10:00:00Z",
    )


def test_masks_phone_number() -> None:
    clean = run([_raw("加微信 13812341234 看纯C源")])

    assert len(clean) == 1
    assert clean[0].clean_text_masked == "加微信 **** 看纯C源"
    assert clean[0].redaction_status == RedactionStatus.REDACTED
    assert clean[0].pii_flags == ["phone"]


def test_masks_phone_number_without_spaces() -> None:
    clean = run([_raw("加微信13812341234看纯C源，备用wx13956785678")])

    assert clean[0].clean_text_masked == "加微信****看纯C源，备用wx****"
    assert clean[0].pii_flags == ["phone"]


def test_masks_partially_masked_phone_number() -> None:
    clean = run([_raw("加微信 138****1234 看纯C源")])

    assert clean[0].clean_text_masked == "加微信 **** 看纯C源"
    assert clean[0].pii_flags == ["phone"]


def test_preserves_labeled_already_masked_account() -> None:
    clean = run([_raw("微信 wx_****abc 看资料")])

    assert clean[0].clean_text_masked == "微信 wx_****abc 看资料"
    assert clean[0].redaction_status == RedactionStatus.NOT_REQUIRED
    assert clean[0].pii_flags == []


@pytest.mark.parametrize(
    ("content", "forbidden_values", "expected_flag"),
    [
        ("访问 www.evil.example/path 看资料", ["www.evil.example", "evil.example"], "url"),
        ("访问 evil.example/path 看资料", ["evil.example", "/path"], "url"),
        ("联系 t.me/frauddesk 看资料", ["t.me", "frauddesk"], "url"),
        ("联系 foo+tag@example.com 看资料", ["foo+tag", "example.com"], "email"),
        ("电话 +86 138 1234 1234 看资料", ["138 1234 1234"], "phone"),
        ("电话 138-1234-1234 看资料", ["138-1234-1234"], "phone"),
        ("微信号：abc123 看资料", ["abc123"], "account"),
        ("加微信 wx_test_2026 看资料", ["wx_test_2026"], "account"),
    ],
)
def test_masks_contact_variants(
    content: str,
    forbidden_values: list[str],
    expected_flag: str,
) -> None:
    clean = run([_raw(content)])

    assert clean[0].redaction_status == RedactionStatus.REDACTED
    assert expected_flag in clean[0].pii_flags
    for forbidden_value in forbidden_values:
        assert forbidden_value not in clean[0].clean_text_masked


def test_skips_rejected_source_policy() -> None:
    clean = run(
        [
            _raw(
                "拒绝来源不进下游",
                source_policy=SourcePolicy.REJECTED,
            )
        ]
    )

    assert clean == []


def test_filters_items_with_exactly_the_same_original_text() -> None:
    clean, stats = run_with_stats(
        [
            _raw("加微信 13812341234 看纯C源", id="intel-001"),
            _raw("  加微信 13812341234 看纯C源\n", id="intel-002"),
        ]
    )

    assert len(clean) == 1
    assert clean[0].clean_text_masked == "加微信 **** 看纯C源"
    assert clean[0].pii_flags == ["phone"]
    assert stats.duplicate_ids == ("intel-002",)
    assert stats.material_numbers == [1, 1]
    assert stats.exact_duplicates == 1


def test_same_wording_with_different_numbers_is_two_pieces_of_evidence() -> None:
    with codes_for_visitor("visitor-a"):
        clean, stats = run_with_stats(
            [
                _raw("加微信 13812341234 看纯C源", id="intel-001"),
                _raw("加微信 13956785678 看纯C源", id="intel-002"),
                _raw("加微信 138-1234-1234 看纯C源", id="intel-003"),
            ]
        )

    first, second, third = (item.clean_text_masked for item in clean)
    assert first != second
    assert first == third
    assert stats.duplicate_ids == ()
    assert stats.near_duplicates == 2


def test_every_item_knows_which_message_it_became() -> None:
    _, stats = run_with_stats(
        [
            _raw("加微信 wx_demoaa01 进群", id="intel-001"),
            _raw("加微信 wx_demoaa01 进群", id="intel-002"),
            # 打码以后和前两条一个样子，号却是另一个
            _raw("加微信 wx_demobb02 进群", id="intel-003"),
            _raw("不收的来源", id="intel-004", source_policy=SourcePolicy.REJECTED),
            _raw(" 加微信 wx_demoaa01 进群 ", id="intel-005"),
        ]
    )

    assert stats.material_numbers == [1, 1, 2, None, 1]


@pytest.mark.parametrize(
    "blank",
    [" \n\u3000", "\x00", "\u200b", "\u200d\u2060\ufeff", "\ufe0f", "\u2800"],
    ids=["只有空白", "空字符", "零宽空格", "几种连在一起", "单独的变体符", "盲文空格"],
)
def test_message_without_a_visible_character_is_left_out(blank: str) -> None:
    """没有东西可以分析，就不算一条材料，写 None。别的照样编号。"""
    clean, stats = run_with_stats(
        [
            _raw("加微信 wx_demoaa01 进群", id="intel-001"),
            _raw(blank, id="intel-002"),
            _raw("加微信 wx_demoaa01 进群", id="intel-003"),
            _raw("？", id="intel-004"),
            _raw("👍", id="intel-005"),
        ]
    )

    assert [item.raw_intel_id for item in clean] == ["intel-001", "intel-004", "intel-005"]
    assert stats.material_numbers == [1, None, 1, 2, 3]
    assert stats.duplicate_ids == ("intel-003",)


def test_a_failure_while_masking_stops_the_whole_batch(monkeypatch: pytest.MonkeyPatch) -> None:
    """打码出了错，就说不准哪条还带着号码，不能接着往下走。"""

    def broken(*_: object) -> object:
        raise RuntimeError("打码坏了")

    monkeypatch.setattr(compliance_clean, "mask_sensitive_text_with_flags", broken)

    with pytest.raises(RuntimeError):
        run_with_stats([_raw("加微信 wx_demoaa01 进群")])


def test_hidden_characters_do_not_make_a_second_message() -> None:
    clean, stats = run_with_stats(
        [
            _raw("加微信 wx_demo7788", id="intel-001"),
            _raw("加微\u200b信 wx_de\u200bmo7788\u202c", id="intel-002"),
        ]
    )

    assert [item.clean_text_masked for item in clean] == ["加微信 ****"]
    assert stats.material_numbers == [1, 1]


def test_run_with_stats_counts_near_duplicates_without_dropping_evidence_sources() -> None:
    clean, stats = run_with_stats(
        [
            _raw("加微信 13812341234 进群体验首单 99 元", id="intel-001"),
            _raw("加微信 13956785678 进群体验首单 99 元", id="intel-002"),
            _raw("加我暗号abc 进群体验首单 99 元", id="intel-003"),
            _raw("群公告：平台安全提示，不要泄露验证码", id="intel-004"),
        ]
    )

    assert [item.raw_intel_id for item in clean] == [
        "intel-001",
        "intel-002",
        "intel-003",
        "intel-004",
    ]
    assert stats.raw_count == 4
    assert stats.clean_count == 4
    assert stats.exact_duplicates == 0
    assert stats.near_duplicates == 2
    assert stats.pii_flags == 2
    assert stats.to_output_summary() == (
        "cleanIntels=4, exactDuplicates=0, nearDuplicates=2, piiFlags=2"
    )


def test_run_with_stats_preserves_near_duplicates_with_distinct_evidence_sources() -> None:
    clean, stats = run_with_stats(
        [
            _raw("原始手机号 13812340001 联系 wx_****001", id="intel-001"),
            _raw("原始手机号 13812340002 联系 wx_****002", id="intel-002"),
            _raw("脱敏样例 0", id="intel-003"),
            _raw("脱敏样例 1", id="intel-004"),
        ]
    )

    assert [item.raw_intel_id for item in clean] == [
        "intel-001",
        "intel-002",
        "intel-003",
        "intel-004",
    ]
    assert stats.near_duplicates >= 1


def test_duplicate_without_pii_is_not_marked_redacted() -> None:
    clean = run(
        [
            _raw("纯C源话术样例", id="intel-001"),
            _raw("纯C源话术样例", id="intel-002"),
        ]
    )

    assert [item.redaction_status for item in clean] == [
        RedactionStatus.NOT_REQUIRED,
    ]
    assert clean[0].pii_flags == []


def test_does_not_mask_amount_order_or_generic_numbers_as_group() -> None:
    clean = run([_raw("金额 100000 元，订单 1234567890 已支付")])

    assert clean[0].clean_text_masked == "金额 100000 元，订单 1234567890 已支付"
    assert clean[0].pii_flags == []
    assert clean[0].redaction_status == RedactionStatus.NOT_REQUIRED


def test_masks_explicit_group_number() -> None:
    clean = run([_raw("进群 群号:123456789 获取资料")])

    assert clean[0].clean_text_masked == "进群 群号:**** 获取资料"
    assert clean[0].pii_flags == ["group"]


def test_url_masking_preserves_following_chinese_punctuation_text() -> None:
    clean = run([_raw("访问 https://example.com/evil，老师带看纯C源")])

    assert clean[0].clean_text_masked == "访问 ****，老师带看纯C源"
    assert clean[0].pii_flags == ["url"]
