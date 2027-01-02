import json
from concurrent.futures import ThreadPoolExecutor

import pytest

from backend.agents import classify_extract
from backend.lexicon import candidates, review
from contracts.enums import RedactionStatus
from contracts.models import CleanIntel


@pytest.fixture
def lexicon_paths(tmp_path, monkeypatch):
    """重定向 lexicon 模块的 3 个路径到 tmp_path，大家共用一份案件。"""
    pending = tmp_path / "_pending.json"
    version = tmp_path / "_version.json"
    main = tmp_path / "jargon_v0.json"
    # 主词库 mock：含「纯C源」+ aliases 「C源」+「纯c源」
    main.write_text(json.dumps([
        {"word": "纯C源", "aliases": ["C源", "纯c源"]},
        {"word": "进群", "aliases": ["拉群", "入群"]},
    ], ensure_ascii=False), encoding="utf-8")
    monkeypatch.setenv("P2I_SHARED_CASES", "1")
    monkeypatch.setattr(candidates, "PENDING_PATH", pending)
    monkeypatch.setattr(candidates, "VERSION_PATH", version)
    monkeypatch.setattr(candidates, "MAIN_LEXICON_PATH", main)
    return {"pending": pending, "version": version, "main": main}


def test_register_new_candidate(lexicon_paths):
    candidates.register_candidate("专人带", "...找专人带做单...", "intel-007")
    pending = candidates.list_pending()
    assert len(pending) == 1
    assert pending[0]["slang"] == "专人带"
    assert pending[0]["frequency"] == 1
    assert pending[0]["source_intels"] == ["intel-007"]
    assert pending[0]["contexts"] == ["...找专人带做单..."]
    assert "first_seen" in pending[0]
    assert "last_seen" in pending[0]


def test_register_duplicate_in_pending(lexicon_paths):
    candidates.register_candidate("专人带", "...找专人带做单...", "intel-007")
    candidates.register_candidate("专人带", "...老师专人带...", "intel-012")
    # 第三次：相同 source_intel，验证 source_intels 去重
    candidates.register_candidate("专人带", "...再次专人带...", "intel-007")

    pending = candidates.list_pending()
    assert len(pending) == 1
    assert pending[0]["frequency"] == 3
    # source_intels 去重：intel-007 只出现 1 次
    assert sorted(pending[0]["source_intels"]) == ["intel-007", "intel-012"]
    # contexts 保留最近 3 条（这里共 3 条，全留）
    assert len(pending[0]["contexts"]) == 3


def test_register_existing_in_main_lexicon(lexicon_paths):
    # 「纯C源」在 mock 主词库里
    candidates.register_candidate("纯C源", "...纯C源开车...", "intel-007")
    # 「纯c源」是 alias
    candidates.register_candidate("纯c源", "...同样的词...", "intel-008")
    pending = candidates.list_pending()
    assert pending == []


def test_register_with_corrupted_pending(lexicon_paths, caplog):
    # 写入坏 JSON
    lexicon_paths["pending"].write_text("{ not valid json", encoding="utf-8")
    # 注册应该不抛异常，pending 文件被覆盖为合法 list
    candidates.register_candidate("新词", "...上下文...", "intel-001")
    pending = candidates.list_pending()
    assert len(pending) == 1
    assert pending[0]["slang"] == "新词"
    # 验证有 warning 日志
    assert any("corrupted" in r.message for r in caplog.records)


def test_current_version_missing_file(lexicon_paths):
    # _version.json 不存在 → "v0"
    assert not lexicon_paths["version"].exists()
    assert candidates.current_version() == "v0"


def test_current_version_reads_value(lexicon_paths):
    lexicon_paths["version"].write_text(
        json.dumps({"version": "v3"}), encoding="utf-8"
    )
    assert candidates.current_version() == "v3"


def test_current_version_corrupted_file(lexicon_paths, caplog):
    lexicon_paths["version"].write_text("{ not json", encoding="utf-8")
    assert candidates.current_version() == "v0"
    assert any("current_version failed" in r.message for r in caplog.records)


def test_main_lexicon_size_counts_words(lexicon_paths):
    # mock 主词库有 2 条 word（aliases 不计）
    assert candidates.main_lexicon_size() == 2


def test_main_lexicon_size_missing_file(lexicon_paths):
    lexicon_paths["main"].unlink()
    assert candidates.main_lexicon_size() == 0


def test_register_similarity_threshold_boundary(lexicon_paths):
    # 「专人带」入 pending
    candidates.register_candidate("专人带", "ctx-1", "intel-001")
    # 「专业带」：与「专人带」相似度低于 0.85，应作为新词
    candidates.register_candidate("专业带", "ctx-2", "intel-002")
    pending = candidates.list_pending()
    assert len(pending) == 2

    # 「纯C源版」与主词库「纯C源」相似度高于 0.85，应被识别已存在
    candidates.register_candidate("纯C源版", "ctx-3", "intel-003")
    pending_after = candidates.list_pending()
    # 仍是 2 条（未追加）
    assert len(pending_after) == 2


def test_register_with_pending_non_list_payload(lexicon_paths, caplog):
    """_pending.json 是 dict / null / 字符串时不应 TypeError，应回退到 []。"""
    lexicon_paths["pending"].write_text('{"oops": "not a list"}', encoding="utf-8")
    candidates.register_candidate("新词", "ctx", "intel-001")
    pending = candidates.list_pending()
    assert len(pending) == 1
    assert pending[0]["slang"] == "新词"
    assert any(
        "must be a JSON list" in r.message for r in caplog.records
    )


def test_register_with_main_lexicon_non_list_payload(lexicon_paths, caplog):
    """jargon_v0.json 是 dict 时不应 AttributeError，应回退到无主词库 dedup。"""
    lexicon_paths["main"].write_text('{"oops": "not a list"}', encoding="utf-8")
    # 主词库回退到 [] → 不阻塞，新词正常进 pending
    candidates.register_candidate("专人带", "ctx", "intel-001")
    pending = candidates.list_pending()
    assert len(pending) == 1
    assert pending[0]["slang"] == "专人带"
    assert any(
        "jargon_v0.json must be a JSON list" in r.message for r in caplog.records
    )


def test_register_skips_pending_entries_missing_slang(lexicon_paths):
    """损坏的 pending 条目（缺 slang 键）应被跳过，不中断扫描。"""
    lexicon_paths["pending"].write_text(
        '[{"frequency": 99}, {"slang": "已有词", "frequency": 2,'
        ' "source_intels": ["intel-old"], "contexts": ["..."],'
        ' "first_seen": "2026-06-01T00:00:00+08:00",'
        ' "last_seen": "2026-06-01T00:00:00+08:00"}]',
        encoding="utf-8",
    )
    # 「已有词」命中后应正常 +1，损坏条目不阻塞
    candidates.register_candidate("已有词", "新 ctx", "intel-new")
    pending = candidates.list_pending()
    # 损坏条目 + 匹配命中后的 1 条 = 2 条
    assert len(pending) == 2
    matched = next(item for item in pending if item.get("slang") == "已有词")
    assert matched["frequency"] == 3  # 2 + 1
    assert "intel-new" in matched["source_intels"]


def test_register_frequency_default_zero_for_corrupted_entry(lexicon_paths):
    """命中缺 frequency 键的条目时，第一次应为 1（不是 2）。"""
    lexicon_paths["pending"].write_text(
        '[{"slang": "怪词", "source_intels": ["intel-old"], "contexts": ["..."],'
        ' "first_seen": "2026-06-01T00:00:00+08:00",'
        ' "last_seen": "2026-06-01T00:00:00+08:00"}]',
        encoding="utf-8",
    )
    candidates.register_candidate("怪词", "ctx", "intel-new")
    pending = candidates.list_pending()
    assert len(pending) == 1
    # 缺 frequency 键 = 视为 0，第一次命中后应为 1
    assert pending[0]["frequency"] == 1


def test_register_candidate_concurrent_calls_do_not_lose_updates(lexicon_paths):
    """并发注册同一候选词不丢更新(_REGISTER_LOCK 回归保护)。

    classify_extract 在线多条 intel 会并行调用 register_candidate;无锁时两线程
    各读同一份 pending、各自写回 → 后写覆盖前写,表现为重复条目或 frequency < N。
    加锁后:恒为单条、frequency == N、source_intels 去重后为 N。
    """
    from concurrent.futures import ThreadPoolExecutor

    n = 24

    def _register(i: int) -> None:
        candidates.register_candidate("并发候选词", f"ctx-{i}", f"intel-{i:03d}")

    with ThreadPoolExecutor(max_workers=8) as executor:
        list(executor.map(_register, range(n)))

    pending = candidates.list_pending()
    assert len(pending) == 1
    assert pending[0]["frequency"] == n
    assert len(pending[0]["source_intels"]) == n


def test_rejected_word_does_not_come_back(lexicon_paths):
    candidates.register_candidate("压力测试", "...压力测试...", "intel-001")
    review.reject_candidate("压力测试", reason="太通用")

    candidates.register_candidate("压力测试", "...又见压力测试...", "intel-002")

    assert candidates.list_pending() == []


def test_corrupted_rejected_log_does_not_stop_registration(lexicon_paths):
    candidates.rejected_path().write_text("{", encoding="utf-8")

    candidates.register_candidate("专人带", "...专人带...", "intel-001")

    assert [item["slang"] for item in candidates.list_pending()] == ["专人带"]


def test_accepted_two_character_word_is_recognised_in_the_next_message(lexicon_paths, monkeypatch):
    candidates.register_candidate("接码", "...接码平台...", "intel-001")
    review.accept_candidate("接码")
    lexicon = json.loads(lexicon_paths["main"].read_text(encoding="utf-8"))
    monkeypatch.setattr(classify_extract, "_load_lexicon", lambda: lexicon)

    entities, _, _ = classify_extract.run(
        [
            CleanIntel(
                raw_intel_id="intel-002",
                clean_text_masked="接码平台换好了，一个号收一次验证码",
                redaction_status=RedactionStatus.NOT_REQUIRED,
            )
        ]
    )

    assert "接码" in [entity.value_masked for entity in entities]


def test_reviewing_and_registering_at_the_same_time_lose_nothing(lexicon_paths):
    for index in range(20):
        candidates.register_candidate(f"{chr(0x4E00 + index * 7)}旧词{index}", "...", "intel-001")
    old = [item["slang"] for item in candidates.list_pending()]
    new = [f"{chr(0x5E00 + index * 7)}新词{index}" for index in range(20)]

    with ThreadPoolExecutor(8) as pool:
        jobs = [pool.submit(review.reject_candidate, word) for word in old]
        jobs += [pool.submit(candidates.register_candidate, word, "...", "intel-002") for word in new]
        for job in jobs:
            job.result()

    assert sorted(item["slang"] for item in candidates.list_pending()) == sorted(new)


SENTENCE = "老师姓王，专人带你做单，晚上八点见"


@pytest.fixture
def separate_visitors(lexicon_paths, monkeypatch):
    """案件按访客分开，默认就是这样。"""
    monkeypatch.delenv("P2I_SHARED_CASES")
    return lexicon_paths


def test_separate_visitors_leave_only_the_word_the_count_and_the_dates(separate_visitors):
    candidates.register_candidate("专人带", SENTENCE, "intel-001")
    candidates.register_candidate("专人带", SENTENCE, "intel-002")

    [item] = json.loads(separate_visitors["pending"].read_text(encoding="utf-8"))
    dates = (item.pop("first_seen"), item.pop("last_seen"))
    assert all(dates)
    assert item == {"slang": "专人带", "frequency": 2, "source_intels": [], "contexts": []}


def test_sentence_kept_while_cases_were_shared_is_hidden_and_then_dropped(
    separate_visitors, monkeypatch
):
    monkeypatch.setenv("P2I_SHARED_CASES", "1")
    candidates.register_candidate("专人带", SENTENCE, "intel-001")
    assert candidates.list_pending()[0]["contexts"] == [SENTENCE]

    monkeypatch.setenv("P2I_SHARED_CASES", "0")
    assert candidates.list_pending()[0]["contexts"] == []

    candidates.register_candidate("接码", "...接码平台...", "intel-002")
    assert SENTENCE not in separate_visitors["pending"].read_text(encoding="utf-8")


def test_rejecting_a_word_does_not_keep_its_sentence_either(separate_visitors, monkeypatch):
    monkeypatch.setenv("P2I_SHARED_CASES", "1")
    candidates.register_candidate("专人带", SENTENCE, "intel-001")
    monkeypatch.setenv("P2I_SHARED_CASES", "0")

    review.reject_candidate("专人带")

    assert SENTENCE not in candidates.rejected_path().read_text(encoding="utf-8")


def test_whole_sentence_is_not_taken_for_a_word(lexicon_paths):
    candidates.register_candidate(SENTENCE, SENTENCE, "intel-001")

    assert candidates.list_pending() == []
