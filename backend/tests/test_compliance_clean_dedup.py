from __future__ import annotations

import logging

from backend.agents import compliance_clean
from contracts.enums import SourcePolicy, SourceType
from contracts.models import RawIntelInternal


def test_compliance_clean_logs_near_duplicate_groups(caplog, monkeypatch) -> None:
    caplog.set_level(logging.INFO, logger="backend.agents.compliance_clean")
    raw_intels = [
        RawIntelInternal(
            id="intel-001",
            content="加我暗号abc 进群体验首单 99 元",
            source_type=SourceType.SIMULATED,
            source_policy=SourcePolicy.ALLOWED,
            created_at="2026-06-06T10:00:00Z",
        ),
        RawIntelInternal(
            id="intel-002",
            content="加我暗号abd 进群体验首单 99 元",
            source_type=SourceType.SIMULATED,
            source_policy=SourcePolicy.ALLOWED,
            created_at="2026-06-06T10:01:00Z",
        ),
        RawIntelInternal(
            id="intel-003",
            content="请关注 ABC 公司财报披露公告与说明会",
            source_type=SourceType.SIMULATED,
            source_policy=SourcePolicy.ALLOWED,
            created_at="2026-06-06T10:02:00Z",
        ),
        RawIntelInternal(
            id="intel-004",
            content="本季度业绩说明会将延期发布详细安排",
            source_type=SourceType.SIMULATED,
            source_policy=SourcePolicy.ALLOWED,
            created_at="2026-06-06T10:03:00Z",
        ),
    ]

    clean_intels = compliance_clean.run(raw_intels)

    assert len(clean_intels) == 4
    matches = [r for r in caplog.records if "near-duplicate groups" in r.message]
    assert matches, "missing dedup log"
    assert "found 1 near-duplicate groups" in matches[-1].message

    def fail_dedup(_texts: list[str]) -> list[list[int]]:
        raise RuntimeError("simhash unavailable")

    caplog.clear()
    monkeypatch.setattr(compliance_clean, "near_duplicate_groups", fail_dedup)

    clean_intels = compliance_clean.run(raw_intels)

    assert len(clean_intels) == 4
    warnings = [r for r in caplog.records if "dedup failed" in r.message]
    assert warnings, "missing dedup warning"
    # exc_info=True 让 traceback 走 LogRecord.exc_info，不再嵌入 message
    record = warnings[-1]
    assert record.exc_info is not None
    assert isinstance(record.exc_info[1], RuntimeError)
    assert "simhash unavailable" in str(record.exc_info[1])
