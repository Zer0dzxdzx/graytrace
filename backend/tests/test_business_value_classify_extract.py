from __future__ import annotations

from backend.agents import classify_extract
from contracts.enums import RedactionStatus, RiskLevel
from contracts.models import CleanIntel


def _clean(text: str, id_: str = "intel-test") -> CleanIntel:
    return CleanIntel(
        id=id_,
        raw_intel_id=id_,
        clean_text_masked=text,
        redaction_status=RedactionStatus.REDACTED if "****" in text else RedactionStatus.NOT_REQUIRED,
        pii_flags=[],
    )


def test_benign_security_training_does_not_create_risk_finding() -> None:
    entities, risk_findings, _evidence = classify_extract.run(
        [_clean("公开安全培训群今晚讨论账号安全，不收费用，不引导转账。", "benign-001")]
    )

    assert risk_findings == []
    assert all(entity.value_masked not in {"安全培训群", "账号安全"} for entity in entities)


def test_trial_group_with_first_order_and_account_creates_risk() -> None:
    _entities, risk_findings, _evidence = classify_extract.run(
        [_clean("加 wx_****abc 进体验群，首单 39 元，群文件有流程。", "risk-001")]
    )

    assert risk_findings
    assert risk_findings[0].risk_level == RiskLevel.MEDIUM
