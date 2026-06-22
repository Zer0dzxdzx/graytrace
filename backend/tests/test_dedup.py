from __future__ import annotations

from backend.agents.dedup import hamming_distance, near_duplicate_groups, simhash


def test_identical_strings() -> None:
    texts = ["加我V信abc 进群体验", "加我V信abc 进群体验"]
    groups = near_duplicate_groups(texts)
    assert groups == [[0, 1]]


def test_one_char_diff() -> None:
    """只差一个字符（abc vs abd）应被视为近似。"""
    texts = ["加我V信abc 进群体验", "加我V信abd 进群体验"]
    groups = near_duplicate_groups(texts)
    assert groups == [[0, 1]]


def test_completely_different() -> None:
    """完全不同的两条话术不在同组。"""
    texts = [
        "首单 99 元体验专人带做单",
        "请关注 ABC 公司财报披露公告",
    ]
    groups = near_duplicate_groups(texts)
    assert groups == []


def test_semantic_variant_not_caught() -> None:
    """已知局限：字符级 simhash 抓不到语义变体（加我V信 vs 加薇）。"""
    texts = ["加我V信", "加薇"]
    groups = near_duplicate_groups(texts)
    assert groups == []


def test_empty_list() -> None:
    assert near_duplicate_groups([]) == []


def test_simhash_returns_none_for_empty_token_text() -> None:
    """纯标点 / 空白 / 不在 token 范围的文本应返回 None。"""
    assert simhash("") is None
    assert simhash("...") is None
    assert simhash("！！！") is None
    assert simhash("   ") is None


def test_all_empty_token_texts_do_not_cluster() -> None:
    """全部纯标点输入不应被错误聚类（fingerprint 0 假阳性）。"""
    texts = ["...", "！！！", "   "]
    assert near_duplicate_groups(texts) == []


def test_mix_empty_and_real_texts_groups_only_real() -> None:
    """空文本不参与分组，真文本之间正常配对。"""
    texts = [
        "...",  # 空 → 不参与
        "加我V信abc 进群体验",
        "加我V信abd 进群体验",  # 与上条近似
        "！！！",  # 空 → 不参与
    ]
    groups = near_duplicate_groups(texts)
    # 只剩真文本配对的一组（索引 1 和 2）
    assert groups == [[1, 2]]


def test_hamming_distance_basic() -> None:
    assert hamming_distance(0b1010, 0b1010) == 0
    assert hamming_distance(0b1010, 0b0101) == 4


def test_simhash_deterministic() -> None:
    """同输入同输出。"""
    text = "加我V信abc 进群"
    assert simhash(text) == simhash(text)
