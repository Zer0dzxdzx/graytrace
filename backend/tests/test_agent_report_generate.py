from __future__ import annotations

import json
import re
import time
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.agents import report_generate
from backend.cases.snapshot import check_snapshot
from backend.core.llm import LLMCacheMissError
from backend.main import app
from contracts.enums import (
    EntityType,
    EvidenceType,
    QualityIssueType,
    RedactionStatus,
    RiskLevel,
    RiskType,
)
from contracts.models import (
    CleanIntel,
    Entity,
    EvidenceItem,
    QualityIssue,
    Report,
    ReportSection,
    RiskFinding,
)


def _evidence(
    *,
    evidence_id: str = "evidence-001",
    quote: str = "联系 wx_****abc 进入内部学习群",
    source_intel_id: str = "raw-secret-001",
) -> EvidenceItem:
    return EvidenceItem(
        id=evidence_id,
        source_intel_id=source_intel_id,
        quote_masked=quote,
        evidence_type=EvidenceType.SOURCE_QUOTE,
        created_at="2026-05-25T10:00:00Z",
    )


def _entity(evidence_id: str = "evidence-001") -> Entity:
    return Entity(
        id="entity-001",
        type=EntityType.ACCOUNT,
        value_masked="wx_****abc",
        confidence=0.91,
        evidence_ids=[evidence_id],
    )


def _risk(evidence_id: str = "evidence-001") -> RiskFinding:
    return RiskFinding(
        id="risk-001",
        risk_type=RiskType.FRAUD_TRAFFIC,
        risk_level=RiskLevel.HIGH,
        confidence=0.88,
        evidence_ids=[evidence_id],
    )


# _entity() / _risk() / _evidence() 三样合起来，规则应当写出的整段正文
RULE_BODY = (
    "判为诈骗引流，高危，相关原文有「联系 wx_****abc 进入内部学习群」。"
    "留下的账号是 wx_****abc。先查这个账号在其他材料里有没有出现过。"
    f"{report_generate.RULE_NOTE}"
)


def _issue_by_type(report: Report, issue_type: QualityIssueType) -> QualityIssue:
    issues = [issue for issue in report.quality_issues if issue.type == issue_type]
    assert len(issues) == 1
    return issues[0]


def _qa_report_with_sections(sections: list[ReportSection]) -> Report:
    return report_generate._qa_report(
        Report(
            title="风险报告",
            sections=sections,
            evidence_ids=[],
        ),
        [
            _evidence(evidence_id="evidence-001"),
            _evidence(evidence_id="evidence-002"),
        ],
    )


def test_report_qa_no_evidence_issue_points_to_empty_section() -> None:
    report = _qa_report_with_sections(
        [
            ReportSection(
                heading="风险摘要",
                body="发现账号引流迹象，建议继续核查。",
                evidence_ids=["evidence-001"],
            ),
            ReportSection(
                heading="处置建议",
                body="建议关注该链路后续变化。",
                evidence_ids=[],
            ),
        ]
    )

    issue = _issue_by_type(report, QualityIssueType.NO_EVIDENCE)

    assert issue.section_id == "section-002"
    assert issue.evidence_id is None
    assert issue.evidence_ids == []


def test_report_qa_no_evidence_issue_points_to_invalid_section_reference() -> None:
    report = _qa_report_with_sections(
        [
            ReportSection(
                heading="风险摘要",
                body="发现账号引流迹象，建议继续核查。",
                evidence_ids=["13812341234"],
            ),
            ReportSection(
                heading="证据链",
                body="已有证据显示该账号被用于引流。",
                evidence_ids=["evidence-001"],
            ),
        ]
    )

    issue = _issue_by_type(report, QualityIssueType.NO_EVIDENCE)

    assert issue.section_id == "section-001"
    assert issue.evidence_id is None
    assert issue.evidence_ids == []
    assert "13812341234" not in str(report.model_dump(mode="json", by_alias=True))


def test_report_qa_top_level_invalid_evidence_id_is_not_exposed() -> None:
    report = report_generate._qa_report(
        Report(
            title="风险报告",
            sections=[
                ReportSection(
                    heading="风险摘要",
                    body="已有证据显示该账号被用于引流。",
                    evidence_ids=["evidence-001"],
                )
            ],
            evidence_ids=["https://malicious.example/path"],
        ),
        [_evidence(evidence_id="evidence-001")],
    )

    issue = _issue_by_type(report, QualityIssueType.NO_EVIDENCE)

    assert issue.section_id is None
    assert issue.evidence_id is None
    assert "https://malicious.example/path" not in str(
        report.model_dump(mode="json", by_alias=True)
    )


def test_report_qa_over_inference_issue_points_to_second_section_evidence() -> None:
    report = _qa_report_with_sections(
        [
            ReportSection(
                heading="风险摘要",
                body="发现账号引流迹象，建议继续核查。",
                evidence_ids=["evidence-001"],
            ),
            ReportSection(
                heading="研判结论",
                body="该链路百分百属于诈骗团伙。",
                evidence_ids=["evidence-002"],
            ),
        ]
    )

    issue = _issue_by_type(report, QualityIssueType.OVER_INFERENCE)

    assert issue.section_id == "section-002"
    assert issue.evidence_id == "evidence-002"
    assert issue.evidence_ids == ["evidence-002"]


def test_report_qa_over_inference_issue_uses_first_valid_section_evidence() -> None:
    report = _qa_report_with_sections(
        [
            ReportSection(
                heading="风险摘要",
                body="该链路必定会造成资金损失。",
                evidence_ids=["evidence-002", "evidence-001"],
            )
        ]
    )

    issue = _issue_by_type(report, QualityIssueType.OVER_INFERENCE)

    assert issue.section_id == "section-001"
    assert issue.evidence_id == "evidence-002"
    assert issue.evidence_ids == ["evidence-002", "evidence-001"]


def test_report_qa_sensitive_leak_issue_points_to_affected_section() -> None:
    report = _qa_report_with_sections(
        [
            ReportSection(
                heading="风险摘要",
                body="发现账号引流迹象，建议继续核查。",
                evidence_ids=["evidence-001"],
            ),
            ReportSection(
                heading="联系方式",
                body="对方留下手机号 13812341234 用于后续联系。",
                evidence_ids=["evidence-002"],
            ),
        ]
    )

    issue = _issue_by_type(report, QualityIssueType.SENSITIVE_LEAK)

    assert issue.section_id == "section-002"
    assert issue.evidence_id == "evidence-002"
    assert issue.evidence_ids == ["evidence-002"]
    assert "13812341234" not in report.sections[1].body


def test_report_qa_sensitive_leak_issue_does_not_mark_clean_sections() -> None:
    report = _qa_report_with_sections(
        [
            ReportSection(
                heading="外链",
                body="报告误带真实链接 https://malicious.example/path。",
                evidence_ids=["evidence-001"],
            ),
            ReportSection(
                heading="证据链",
                body="该段只有已脱敏账号 wx_****abc。",
                evidence_ids=["evidence-002"],
            ),
        ]
    )

    issue = _issue_by_type(report, QualityIssueType.SENSITIVE_LEAK)

    assert issue.section_id == "section-001"
    assert issue.evidence_id == "evidence-001"
    assert [item.type for item in report.quality_issues] == [
        QualityIssueType.SENSITIVE_LEAK
    ]


def test_report_qa_title_sensitive_leak_stays_report_level() -> None:
    report = report_generate._qa_report(
        Report(
            title="风险报告 13812341234",
            sections=[
                ReportSection(
                    heading="风险摘要",
                    body="已有证据显示该账号被用于引流。",
                    evidence_ids=["evidence-001"],
                )
            ],
            evidence_ids=["evidence-001"],
        ),
        [_evidence(evidence_id="evidence-001")],
    )

    issue = _issue_by_type(report, QualityIssueType.SENSITIVE_LEAK)

    assert issue.section_id is None
    assert issue.evidence_id == "evidence-001"
    assert "13812341234" not in report.title


def test_run_builds_report_from_llm_json_and_passes_cache_options(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    calls: list[dict[str, Any]] = []
    client = object()

    def fake_call_llm(prompt: str, model: str, **kwargs: Any) -> dict[str, Any]:
        calls.append({"prompt": prompt, "model": model, "kwargs": kwargs})
        return {
            "result": {
                "text": json.dumps(
                    {
                        "title": "灰黑产引流链路研判",
                        "sections": [
                            {
                                "heading": "风险摘要",
                                "body": (
                                    "发现账号向内部学习群引流，风险等级较高。"
                                ),
                                "evidenceIds": ["ev_001"],
                            }
                        ],
                        "evidenceIds": ["ev_001"],
                    },
                    ensure_ascii=False,
                )
            }
        }

    monkeypatch.setattr(report_generate, "call_llm", fake_call_llm)

    report = report_generate.run(
        entities=[_entity()],
        risk_findings=[_risk()],
        evidence_items=[_evidence()],
        llm_enabled=True,
        llm_allow_network=True,
        llm_model="cache-fill-model",
        llm_cache_dir=tmp_path,
        llm_client=client,
        llm_params={"temperature": 0.2, "top_p": 0.9},
    )

    assert len(calls) == 1
    prompt = calls[0]["prompt"]
    assert "结构化分析报告" in prompt
    assert "wx_****abc" in prompt
    assert "联系 wx_****abc 进入内部学习群" in prompt
    assert "raw-secret-001" not in prompt
    assert "entity-001" not in prompt
    assert "risk-001" not in prompt
    assert "evidence-001" not in prompt
    assert "ev_001" in prompt
    assert calls[0]["model"] == "cache-fill-model"
    assert calls[0]["kwargs"]["allow_network"] is True
    assert calls[0]["kwargs"]["cache_dir"] == tmp_path
    assert calls[0]["kwargs"]["client"] is client
    assert calls[0]["kwargs"]["temperature"] == 0.2
    assert calls[0]["kwargs"]["top_p"] == 0.9

    assert report.title == "灰黑产引流链路研判"
    assert report.sections[0].heading == "风险摘要"
    assert report.sections[0].evidence_ids == ["evidence-001"]
    assert report.evidence_ids == ["evidence-001"]
    assert report.quality_issues == []


def test_prompt_masks_unmasked_entity_and_evidence_values_before_llm_call(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    calls: list[str] = []

    def fake_call_llm(prompt: str, model: str, **kwargs: Any) -> dict[str, Any]:
        calls.append(prompt)
        return {
            "result": {
                "text": json.dumps(
                    {
                        "title": "脱敏报告",
                        "sections": [
                            {
                                "heading": "风险摘要",
                                "body": "发现联系信息引流。",
                                "evidenceIds": ["ev_001"],
                            }
                        ],
                        "evidenceIds": ["ev_001"],
                    },
                    ensure_ascii=False,
                )
            }
        }

    monkeypatch.setattr(report_generate, "call_llm", fake_call_llm)

    report_generate.run(
        entities=[
            Entity(
                id="entity-unsafe",
                type=EntityType.CONTACT,
                value_masked="13812341234",
                confidence=0.9,
                evidence_ids=["evidence-001"],
            )
        ],
        risk_findings=[_risk()],
        evidence_items=[
            _evidence(quote="联系 13812341234 进入内部学习群")
        ],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert len(calls) == 1
    assert "13812341234" not in calls[0]
    assert "****" in calls[0]


def test_prompt_cache_key_is_stable_across_runtime_ids() -> None:
    first_prompt = report_generate._llm_prompt(
        entities=[_entity(evidence_id="runtime-evidence-a")],
        risk_findings=[_risk(evidence_id="runtime-evidence-a")],
        evidence_items=[
            _evidence(
                evidence_id="runtime-evidence-a",
                source_intel_id="runtime-source-a",
            )
        ],
    )
    second_prompt = report_generate._llm_prompt(
        entities=[_entity(evidence_id="runtime-evidence-b")],
        risk_findings=[_risk(evidence_id="runtime-evidence-b")],
        evidence_items=[
            _evidence(
                evidence_id="runtime-evidence-b",
                source_intel_id="runtime-source-b",
            )
        ],
    )

    assert first_prompt == second_prompt
    assert "runtime-evidence" not in first_prompt
    assert "runtime-source" not in first_prompt
    assert "ev_001" in first_prompt


def test_llm_cache_miss_falls_back_to_rule_report(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        report_generate,
        "call_llm",
        lambda *args, **kwargs: (_ for _ in ()).throw(LLMCacheMissError("miss")),
    )

    report = report_generate.run(
        entities=[_entity()],
        risk_findings=[_risk()],
        evidence_items=[_evidence()],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert report.title == report_generate.FALLBACK_REPORT_TITLE
    assert report.sections[0].body == RULE_BODY
    assert report.sections[0].heading == "风险摘要"
    assert report.sections[0].evidence_ids == ["evidence-001"]
    assert report.evidence_ids == ["evidence-001"]
    assert report.quality_issues == []


def test_provider_exception_falls_back_to_rule_report(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        report_generate,
        "call_llm",
        lambda *args, **kwargs: (_ for _ in ()).throw(ConnectionError("dns failed")),
    )

    report = report_generate.run(
        entities=[_entity()],
        risk_findings=[_risk()],
        evidence_items=[_evidence()],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert report.title == report_generate.FALLBACK_REPORT_TITLE
    assert report.sections[0].body == RULE_BODY
    assert report.sections[0].evidence_ids == ["evidence-001"]


def test_invalid_llm_json_falls_back_to_rule_report(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        report_generate,
        "call_llm",
        lambda *args, **kwargs: {"result": {"text": "not-json"}},
    )

    report = report_generate.run(
        entities=[_entity()],
        risk_findings=[_risk()],
        evidence_items=[_evidence()],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    assert report.title == report_generate.FALLBACK_REPORT_TITLE
    assert report.sections[0].body == RULE_BODY
    assert len(report.sections) == 1
    assert report.evidence_ids == ["evidence-001"]


def test_unreadable_model_reply_is_not_cached(tmp_path: Path) -> None:
    good = {
        "title": "风险报告",
        "sections": [{"heading": "风险摘要", "body": "疑似引流。", "evidenceIds": ["ev_001"]}],
        "evidenceIds": ["ev_001"],
    }
    replies = iter(["抱歉，没有结果", json.dumps(good, ensure_ascii=False)])

    class Client:
        """每问一次给下一个回答。"""

        def __init__(self) -> None:
            self.chat = SimpleNamespace(completions=self)

        def create(self, **_: Any) -> Any:
            message = SimpleNamespace(content=next(replies))
            return SimpleNamespace(choices=[SimpleNamespace(message=message)], model="m", usage=None)

    def title() -> str:
        return report_generate.run(
            entities=[_entity()],
            risk_findings=[_risk()],
            evidence_items=[_evidence()],
            llm_enabled=True,
            llm_allow_network=True,
            llm_cache_dir=tmp_path,
            llm_client=Client(),
        ).title

    assert title() == report_generate.FALLBACK_REPORT_TITLE
    assert list(tmp_path.iterdir()) == []
    assert title() == "风险报告"
    assert len(list(tmp_path.iterdir())) == 1


def test_report_qa_flags_no_evidence_over_inference_and_sensitive_leak(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        report_generate,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "title": "风险报告",
                        "sections": [
                            {
                                "heading": "风险摘要",
                                "body": "确认是诈骗，请联系 13812341234 取证。",
                                "evidenceIds": ["missing-evidence"],
                            }
                        ],
                        "evidenceIds": ["missing-evidence"],
                    },
                    ensure_ascii=False,
                )
            }
        },
    )

    report = report_generate.run(
        entities=[_entity()],
        risk_findings=[_risk()],
        evidence_items=[_evidence()],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    issue_types = {issue.type for issue in report.quality_issues}

    assert report.sections[0].evidence_ids == []
    assert report.evidence_ids == []
    assert QualityIssueType.NO_EVIDENCE in issue_types
    assert QualityIssueType.OVER_INFERENCE in issue_types
    assert QualityIssueType.SENSITIVE_LEAK in issue_types
    assert "13812341234" not in report.sections[0].body


def test_report_qa_detects_html_split_over_inference_and_top_level_bad_evidence(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    monkeypatch.setattr(
        report_generate,
        "call_llm",
        lambda *args, **kwargs: {
            "result": {
                "text": json.dumps(
                    {
                        "title": "风险报告",
                        "sections": [
                            {
                                "heading": "风险摘要",
                                "body": "确<b>认是诈骗</b>，建议继续核查。",
                                "evidenceIds": ["ev_001"],
                            }
                        ],
                        "evidenceIds": ["missing-evidence"],
                    },
                    ensure_ascii=False,
                )
            }
        },
    )

    report = report_generate.run(
        entities=[_entity()],
        risk_findings=[_risk()],
        evidence_items=[_evidence()],
        llm_enabled=True,
        llm_model="test-model",
        llm_cache_dir=tmp_path,
    )

    issues = [issue.type for issue in report.quality_issues]

    assert report.sections[0].body == "确认是诈骗，建议继续核查。"
    assert QualityIssueType.OVER_INFERENCE in issues
    assert QualityIssueType.NO_EVIDENCE in issues


def test_run_skips_llm_when_disabled() -> None:
    report = report_generate.run(
        entities=[_entity()],
        risk_findings=[_risk()],
        evidence_items=[_evidence()],
        llm_enabled=False,
    )

    assert report.title == report_generate.FALLBACK_REPORT_TITLE
    assert report.sections[0].body == RULE_BODY
    assert report.sections[0].evidence_ids == ["evidence-001"]


def _rule_body(
    quote: str,
    entities: list[tuple[EntityType, str]],
    findings: list[tuple[RiskType, RiskLevel]],
    clean_intel: CleanIntel | None = None,
) -> str:
    report = report_generate.run(
        entities=[
            Entity(
                id=f"entity-{index}",
                type=entity_type,
                value_masked=value,
                confidence=0.9,
                evidence_ids=["evidence-001"],
            )
            for index, (entity_type, value) in enumerate(entities)
        ],
        risk_findings=[
            RiskFinding(
                id=f"risk-{index}",
                risk_type=risk_type,
                risk_level=level,
                confidence=0.8,
                evidence_ids=["evidence-001"],
            )
            for index, (risk_type, level) in enumerate(findings)
        ],
        evidence_items=[_evidence(quote=quote)],
        clean_intels=[clean_intel] if clean_intel else [],
    )
    assert report.quality_issues == []
    return report.sections[0].body.removesuffix(report_generate.RULE_NOTE)


def test_rule_report_changes_with_the_message() -> None:
    assert _rule_body(
        "先做一个 39 元任务单，完成后进核心群",
        [
            (EntityType.AMOUNT, "39 元"),
            (EntityType.SLANG, "任务单"),
            (EntityType.GROUP, "核心群"),
        ],
        [(RiskType.JOB_SCAM, RiskLevel.MEDIUM)],
    ) == (
        "判为兼职刷单，中危，相关原文有「先做一个 39 元任务单」和「完成后进核心群」。"
        "提到的群是核心群，提到的金额是 39 元。先查这个群的群号，再核实这笔钱对应哪笔交易。"
    )
    assert _rule_body(
        "先下载安装包，入口是 https://****/path/q7",
        [(EntityType.TOOL, "安装包"), (EntityType.LINK, "https://****/path/q7")],
        [(RiskType.TOOL_TRADE, RiskLevel.LOW)],
    ) == (
        "判为工具贩卖，低危，相关原文有「先下载安装包」和「入口是 https://****/path/q7」。"
        "链接只剩路径 /path/q7，提到的工具是安装包。"
        "先核对链接的真实域名，不要直接打开，再弄清这个工具从哪里来。"
    )


def test_rule_report_does_not_repeat_a_quote_for_a_second_finding() -> None:
    body = _rule_body(
        "老师带单，账号低价转让",
        [(EntityType.SLANG, "老师带单"), (EntityType.SLANG, "账号低价转让")],
        [
            (RiskType.FRAUD_TRAFFIC, RiskLevel.HIGH),
            (RiskType.ACCOUNT_TRADE, RiskLevel.MEDIUM),
        ],
    )

    assert "判为诈骗引流，高危" in body
    assert "另判为账号交易，中危" in body
    assert body.count("「老师带单」") == 1
    assert body.count("「账号低价转让」") == 1


def test_rule_report_leaves_out_an_entity_missing_from_its_evidence() -> None:
    body = _rule_body(
        "老师带单，想跟的先进群",
        [(EntityType.SLANG, "老师带单"), (EntityType.ACCOUNT, "wx_****zz9")],
        [(RiskType.FRAUD_TRAFFIC, RiskLevel.MEDIUM)],
    )

    assert "wx_****zz9" not in body


def test_rule_report_does_not_treat_words_about_a_link_as_an_address() -> None:
    body = _rule_body(
        "想看的点下方链接，里面有安装包",
        [(EntityType.LINK, "下方链接"), (EntityType.TOOL, "安装包")],
        [(RiskType.TOOL_TRADE, RiskLevel.MEDIUM)],
    )

    assert "提到了链接，但没有写出地址，提到的工具是安装包。先弄清这个工具从哪里来。" in body
    assert "域名" not in body


@pytest.mark.parametrize("extracted", [True, False])
def test_rule_report_does_not_ask_to_look_up_a_fully_masked_account(extracted: bool) -> None:
    """wx_**** 认不出是谁：不让人拿它去查，也不说没有账号，哪怕它没被抽成实体。"""
    body = _rule_body(
        "老师带单稳赚，加 wx_**** 排队",
        [(EntityType.SLANG, "老师带单")] + [(EntityType.CONTACT, "wx_****")] * extracted,
        [(RiskType.FRAUD_TRAFFIC, RiskLevel.MEDIUM)],
    )

    assert body.endswith("联系方式已整段脱敏。先回原始材料核对联系方式。")


def test_rule_report_does_not_ask_to_look_up_a_fully_masked_group_number() -> None:
    body = _rule_body(
        "首单 50 元，群号 **** 里结算",
        [(EntityType.AMOUNT, "50 元"), (EntityType.GROUP, "群号 ****")],
        [(RiskType.JOB_SCAM, RiskLevel.MEDIUM)],
    )

    assert body.endswith(
        "群号已整段脱敏，提到的金额是 50 元。先回原始材料核对群号，再核实这笔钱对应哪笔交易。"
    )


def test_rule_report_mentions_both_readable_and_fully_masked_accounts() -> None:
    body = _rule_body(
        "老师带单，加 wx_****k27，满了换 tg_**** 也行",
        [(EntityType.ACCOUNT, "wx_****k27")],
        [(RiskType.FRAUD_TRAFFIC, RiskLevel.MEDIUM)],
    )

    assert "留下的账号是 wx_****k27，另有联系方式已整段脱敏。" in body


def test_rule_report_does_not_deny_what_the_quote_shows() -> None:
    """群和链接没被抽成线索，但引文里看得见，就不能说没有。"""
    body = _rule_body(
        "老师带单稳赚，学习群里发链接",
        [(EntityType.SLANG, "老师带单")],
        [(RiskType.FRAUD_TRAFFIC, RiskLevel.MEDIUM)],
    )

    assert "没有提取到账号，" in body


@pytest.mark.parametrize(
    ("message", "missing"),
    [
        ("您的会员明天会自动续费，每月扣八百", "账号、链接或群"),
        ("先拍一套资料卡1980，明天开工", "账号、链接或群"),
        # 别字也是说到了群
        ("进裙领红包，裙号看主页", "账号或链接"),
    ],
)
def test_rule_report_never_denies_an_amount_or_a_group_it_quotes(message: str, missing: str) -> None:
    """金额写法太多，没抽到不等于没写，所以不说没有。"""
    body = _rule_body(message, [], FRAUD)

    assert f"。没有提取到{missing}，先" in body
    assert "金额" not in body


def test_rule_report_adds_the_clause_next_to_a_lone_quote() -> None:
    """只有一处实体时补上挨着的一句，按原文顺序排；可能被截断的半句不补。"""
    finding = [(RiskType.FRAUD_TRAFFIC, RiskLevel.MEDIUM)]

    assert "相关原文有「这边有个交流群」和「老师每天讲行情」。" in _rule_body(
        "这边有个交流群，老师每天讲行情，你来看", [(EntityType.GROUP, "交流群")], finding
    )
    assert "相关原文有「老师每天讲行情」和「都在交流群里」。" in _rule_body(
        "你来看，老师每天讲行情，都在交流群里", [(EntityType.GROUP, "交流群")], finding
    )
    assert "相关原文有「都在交流群里」。" in _rule_body(
        "每天讲行情，都在交流群里", [(EntityType.GROUP, "交流群")], finding
    )


def test_rule_report_quotes_the_longest_copy_of_a_clause() -> None:
    """结论引用的那份证据把分句切短了，就用同一条材料里完整的那份。"""
    quotes = ["体验完直接打到 6228****", "体验完直接打到 6228****5678，晚点回访"]
    report = report_generate.run(
        entities=[
            Entity(
                type=entity_type,
                value_masked=value,
                confidence=0.9,
                evidence_ids=[f"evidence-{index}"],
            )
            for index, (entity_type, value) in enumerate(
                [(EntityType.SLANG, "体验"), (EntityType.ACCOUNT, "6228****5678")]
            )
        ],
        risk_findings=[_risk("evidence-0")],
        evidence_items=[
            _evidence(evidence_id=f"evidence-{index}", quote=quote)
            for index, quote in enumerate(quotes)
        ],
    )

    assert "「体验完直接打到 6228****5678」" in report.sections[0].body


def _clean(text: str, *pii_flags: str) -> CleanIntel:
    return CleanIntel(
        raw_intel_id="intel-001",
        clean_text_masked=text,
        redaction_status=RedactionStatus.REDACTED if pii_flags else RedactionStatus.NOT_REQUIRED,
        pii_flags=list(pii_flags),
    )


FRAUD = [(RiskType.FRAUD_TRAFFIC, RiskLevel.MEDIUM)]


def test_rule_report_keeps_the_spelling_of_the_message() -> None:
    """抽取时「199元」记成「199 元」，报告要认得出来，并且照原文写。"""
    body = _rule_body(
        "首单199元，返99 元，专用APP下载，押金¥50",
        [
            (EntityType.AMOUNT, "199 元"),
            (EntityType.AMOUNT, "99 元"),
            (EntityType.TOOL, "专用 App"),
            (EntityType.AMOUNT, "¥ 50"),
        ],
        FRAUD,
    )

    assert "相关原文有「首单199元」和「返99 元」。" in body
    assert "提到的金额是 199元、99 元和 ¥50，提到的工具是专用APP。" in body


def test_rule_report_does_not_take_the_end_of_a_number_for_an_amount() -> None:
    """「1,999元」会被抽成「999 元」，那不是原文里的金额。"""
    body = _rule_body(
        "首单体验，押金1,999元，今晚有效",
        [(EntityType.SLANG, "首单体验"), (EntityType.AMOUNT, "999 元")],
        FRAUD,
    )

    assert "相关原文有「首单体验」和「押金1,999元」。" in body
    assert "提到的金额" not in body


@pytest.mark.parametrize(
    ("clean_text", "flags", "expected"),
    [
        (
            "首单体验，不用垫付，返佣当天到账，加微信 ****",
            ["account"],
            "联系方式已整段脱敏。先回原始材料核对联系方式。",
        ),
        (
            "首单体验，不用垫付，返佣当天到账，打 **** 问",
            ["phone"],
            "联系方式已整段脱敏。先回原始材料核对联系方式。",
        ),
        (
            "首单体验，不用垫付，返佣当天到账，打开 **** 注册",
            ["url"],
            "链接地址已脱敏。先回原始材料核对链接的真实域名，不要直接打开。",
        ),
        (
            "首单体验，不用垫付，返佣当天到账，打开 **** 注册，微信 ****",
            ["url", "account"],
            "联系方式已整段脱敏，链接地址已脱敏。"
            "先回原始材料核对联系方式，再核对链接的真实域名，不要直接打开。",
        ),
        (
            "首单体验，不用垫付，返佣当天到账，微信 ****，QQ群 ****",
            ["group", "account"],
            "联系方式已整段脱敏，群号已整段脱敏。先回原始材料核对联系方式，再核对群号。",
        ),
        # 粘贴进来时就已经是 ****，不知道原来是什么
        (
            "首单体验，不用垫付，返佣当天到账，一天给你 ****",
            [],
            "原文有内容被整段脱敏。先回原始材料看脱敏掉的是什么。",
        ),
    ],
)
def test_rule_report_says_what_was_masked_outside_the_evidence(
    clean_text: str, flags: list[str], expected: str
) -> None:
    """脱敏掉的账号离证据很远时，不能说没有提取到，要让读者回原始材料看。"""
    entities = [(EntityType.SLANG, "首单体验")]
    body = _rule_body("首单体验，不用垫付，返佣", entities, FRAUD, _clean(clean_text, *flags))

    assert body == f"判为诈骗引流，中危，相关原文有「首单体验」和「不用垫付」。{expected}"


def test_rule_report_without_a_verdict_also_says_what_was_masked() -> None:
    report = report_generate.run([], [], [], clean_intels=[_clean("资料在 **** 里", "url")])

    assert report.sections[0].body == (
        "没有判出风险，链接地址已脱敏。规则和词库有遗漏，不能据此认定安全。"
        f"要确认就回原始材料核对链接的真实域名，不要直接打开。{report_generate.RULE_NOTE}"
    )


@pytest.mark.parametrize("word", ["微信群", "QQ群"])
def test_rule_report_does_not_take_an_app_name_for_a_group_name(word: str) -> None:
    assert _rule_body(
        f"进{word} ****，首单体验稳赚",
        [(EntityType.GROUP, f"{word} ****"), (EntityType.GROUP, word)],
        FRAUD,
    ).endswith("」。群号已整段脱敏。先回原始材料核对群号。")


def test_rule_report_does_not_ask_to_look_up_a_group_number_that_was_masked() -> None:
    assert _rule_body(
        "进交流群，群号 ****，首单体验稳赚",
        [(EntityType.GROUP, "群号 ****"), (EntityType.GROUP, "交流群")],
        FRAUD,
    ).endswith("提到的群是交流群，群号已整段脱敏。先回原始材料核对群号。")


@pytest.mark.parametrize("account", ["微信 ****", "微信****", "微信：****"])
def test_rule_report_quotes_a_masked_account_at_the_end_of_the_message(account: str) -> None:
    assert f"和「想做的加{account}」。" in _rule_body(
        f"首单体验，想做的加{account}",
        [(EntityType.SLANG, "首单体验"), (EntityType.ACCOUNT, account)],
        FRAUD,
    )


def test_rule_report_keeps_angle_brackets_that_are_not_tags() -> None:
    body = _rule_body(
        "<b>首单</b>体验，收益<5元 提现>10元，加 <wx_****k27>",
        [
            (EntityType.AMOUNT, "5 元"),
            (EntityType.AMOUNT, "10 元"),
            (EntityType.ACCOUNT, "wx_****k27"),
        ],
        FRAUD,
    )

    assert "「收益<5元 提现>10元」" in body
    assert "「加 <wx_****k27>」" in body
    assert report_generate._safe_text('<a href="x">甲</a>乙<br/>') == "甲乙"


def test_rule_report_quotes_follow_the_message_order_across_evidence() -> None:
    """两句引文来自不同的证据，也按原文先后排。"""
    text = "加微信 **** 看内部资料，先了解一下，不合适也不用急着进群。"
    quotes = {"e-group": "不合适也不用急着进群。", "e-contact": "加微信 **** 看内部资料，"}
    body = report_generate.rule_note(
        [
            Entity(type=EntityType.GROUP, value_masked="进群", confidence=0.8, evidence_ids=["e-group"]),
            Entity(
                type=EntityType.CONTACT, value_masked="****", confidence=0.8, evidence_ids=["e-contact"]
            ),
        ],
        [_risk("e-group")],
        [_evidence(evidence_id=key, quote=quote) for key, quote in quotes.items()],
        _clean(text, "phone"),
    )

    assert "「加微信 **** 看内部资料」和「不合适也不用急着进群」" in body


@pytest.mark.parametrize("filler", ["a", "\n", "*", "<", "1"])
def test_rule_report_stays_fast_on_a_very_long_message(filler: str) -> None:
    text = f"先看这个{filler * 50_000}规避检测脚本"
    started = time.perf_counter()

    _rule_body(text, [], [(RiskType.TOOL_TRADE, RiskLevel.MEDIUM)], _clean(text))

    # 平时约 0.2 秒，改之前要十几秒
    assert time.perf_counter() - started < 2


def test_rule_report_says_plainly_when_nothing_was_found() -> None:
    empty = report_generate.run([], [], [])

    assert empty.sections[0].body == (
        "没有判出风险，也没有提取到任何线索。"
        f"规则和词库有遗漏，不能据此认定安全。{report_generate.RULE_NOTE}"
    )
    assert empty.quality_issues == []
    assert _rule_body(
        "备用号 wx_****abc 先别加", [(EntityType.ACCOUNT, "wx_****abc")], []
    ).startswith("没有判出风险，留下的账号是 wx_****abc。")


def test_rule_report_overview_counts_levels_and_repeated_accounts() -> None:
    evidence = [
        _evidence(
            evidence_id=f"evidence-{index}",
            quote=quote,
            source_intel_id=f"clean-{index}",
        )
        for index, quote in enumerate(
            ["老师带单，先加 wx_****abc", "稳赚不赔，联系 wx_****abc", "首单 99 元"]
        )
    ]
    levels = [RiskLevel.HIGH, RiskLevel.MEDIUM, RiskLevel.MEDIUM]
    report = report_generate.run(
        entities=[
            Entity(
                id=f"entity-{index}",
                type=EntityType.ACCOUNT,
                value_masked="wx_****abc",
                confidence=0.9,
                evidence_ids=[f"evidence-{index}"],
            )
            for index in range(2)
        ],
        risk_findings=[
            RiskFinding(
                id=f"risk-{index}",
                risk_type=RiskType.FRAUD_TRAFFIC,
                risk_level=level,
                confidence=0.8,
                evidence_ids=[f"evidence-{index}"],
            )
            for index, level in enumerate(levels)
        ],
        evidence_items=evidence,
    )

    body = report.sections[0].body
    assert body.startswith(
        "3 条材料都判出了风险。共判出 1 条高危、2 条中危，都是诈骗引流。先看「先加 wx_****abc」"
    )
    assert "wx_****abc 在 2 条材料里出现" in body
    assert report.quality_issues == []


def test_rule_report_overview_says_how_many_messages_have_no_verdict() -> None:
    """没有证据的材料不在 evidence_items 里，总数要数 clean_intels。"""
    evidence = [
        _evidence(evidence_id="evidence-1", source_intel_id="clean-1"),
        _evidence(evidence_id="evidence-2", source_intel_id="clean-2"),
    ]

    def overview(findings: list[RiskFinding], items: list[EvidenceItem]) -> Report:
        return report_generate.run([], findings, items, clean_intels=[_clean("联系")] * 12)

    some = overview([_risk("evidence-1")], evidence)
    assert some.sections[0].body.startswith(
        "12 条材料里有 1 条判出风险，11 条没有判出。共判出 1 条高危，都是诈骗引流。"
    )
    assert some.quality_issues == []
    # 只有一条材料留下证据时也还是总述
    assert overview([_risk("evidence-1")], evidence[:1]).sections[0].body.startswith("12 条材料里")
    for items in (evidence, []):
        assert overview([], items).sections[0].body.startswith("12 条材料都没有判出风险。")


def test_prompt_does_not_depend_on_confidence_numbers() -> None:
    def prompt(confidence: float) -> str:
        return report_generate._llm_prompt(
            entities=[_entity().model_copy(update={"confidence": confidence})],
            risk_findings=[_risk().model_copy(update={"confidence": confidence})],
            evidence_items=[_evidence()],
        )

    assert prompt(0.61) == prompt(0.93)
    assert "confidence" not in prompt(0.61)
    # 类型和等级仍然要给模型看
    assert '"riskLevel":"high"' in prompt(0.61)


def _run_with_model_text(
    monkeypatch: pytest.MonkeyPatch,
    body: str,
    *,
    title: str = "引流材料研判",
) -> Report:
    text = json.dumps(
        {
            "title": title,
            "sections": [
                {"heading": "风险摘要", "body": body, "evidenceIds": ["ev_001"]}
            ],
            "evidenceIds": ["ev_001"],
        },
        ensure_ascii=False,
    )
    monkeypatch.setattr(
        report_generate, "call_llm", lambda *args, **kwargs: {"result": {"text": text}}
    )
    return report_generate.run(
        entities=[_entity()],
        risk_findings=[_risk()],
        evidence_items=[_evidence()],
        llm_enabled=True,
    )


@pytest.mark.parametrize(
    ("body", "issue_type", "fragment"),
    [
        ("原文写着「保证本金安全」。", QualityIssueType.NO_EVIDENCE, "引文「保证本金安全」"),
        ("已有 312 人受骗。", QualityIssueType.NO_EVIDENCE, "数字「312 人」"),
        ("接头账号是 tg_****xyz。", QualityIssueType.NO_EVIDENCE, "账号或链接「tg_****xyz」"),
        ("该团伙长期从事引流。", QualityIssueType.OVER_INFERENCE, "说法「长期从事」"),
    ],
)
def test_model_claim_missing_from_evidence_is_flagged_and_text_is_kept(
    monkeypatch: pytest.MonkeyPatch,
    body: str,
    issue_type: QualityIssueType,
    fragment: str,
) -> None:
    report = _run_with_model_text(monkeypatch, body)

    issue = _issue_by_type(report, issue_type)
    assert issue.message == f"章节「风险摘要」里的{fragment}在所引证据中找不到，请人工核对"
    assert issue.section_id == "section-001"
    assert issue.evidence_ids == ["evidence-001"]
    assert report.sections[0].body == body


def test_model_claim_backed_by_evidence_is_not_flagged(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    report = _run_with_model_text(
        monkeypatch,
        "1 个账号 wx_****abc 把人带进「内部学习群」，风险等级较高。",
    )

    assert report.quality_issues == []


def test_model_title_is_checked_too(monkeypatch: pytest.MonkeyPatch) -> None:
    report = _run_with_model_text(
        monkeypatch, "发现账号引流。", title="涉案 50 万元的引流材料"
    )

    issue = _issue_by_type(report, QualityIssueType.NO_EVIDENCE)
    assert issue.message == "报告标题里的数字「50 万元」在所引证据中找不到，请人工核对"
    assert issue.section_id is None


def test_model_cannot_sign_its_text_as_rule_written(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    report = _run_with_model_text(
        monkeypatch, f"发现账号引流。{report_generate.RULE_NOTE}"
    )

    assert report.sections[0].body == "发现账号引流。"
    assert not report_generate.is_rule_report(report.model_dump(by_alias=True))


def test_rule_note_says_which_numbers_were_masked() -> None:
    body = report_generate.rule_note(
        [],
        [_risk("e-1")],
        [_evidence(evidence_id="e-1", quote="佣金打到 ****，身份证**** 也发我。")],
        _clean("佣金打到 ****，身份证**** 也发我。", "bank_card", "id_card"),
    )

    assert "银行卡号和身份证号已整段脱敏" in body
    assert "回原始材料核对银行卡号和身份证号" in body


@pytest.mark.parametrize(
    ("quote", "entities", "flags", "expected"),
    [
        (
            "老师带单稳赚，加 wx_****kfmt 排队",
            [(EntityType.ACCOUNT, "wx_****kfmt")],
            ["account"],
            "留下的账号是 wx_****kfmt。先查这个账号在其他材料里有没有出现过。",
        ),
        (
            "老师带单稳赚，电话 ****mfmt 联系",
            [(EntityType.CONTACT, "****mfmt")],
            ["phone"],
            "留下的联系方式是 ****mfmt。先查这个联系方式在其他材料里有没有出现过。",
        ),
        (
            "老师带单稳赚，电话 ****mfmt，满了打 **** 也行",
            [(EntityType.CONTACT, "****mfmt")],
            ["phone"],
            "留下的联系方式是 ****mfmt，另有联系方式已整段脱敏。"
            "先查这个联系方式在其他材料里有没有出现过，再回原始材料核对联系方式。",
        ),
        (
            "老师带单稳赚，微信 ****kfmt，也就是 wx_****kfmt 这个号",
            [(EntityType.ACCOUNT, "微信 ****kfmt")],
            ["account"],
            "留下的账号是 ****kfmt。先查这个账号在其他材料里有没有出现过。",
        ),
        (
            "老师带单稳赚，打到卡号 ****xfmt 就行",
            [(EntityType.ACCOUNT, "****xfmt")],
            ["bank_card"],
            "提到的卡号是 ****xfmt。先核实卡号的持有人。",
        ),
        (
            "老师带单稳赚，群号 ****kfmt 进来说",
            [(EntityType.GROUP, "群号 ****kfmt")],
            ["group"],
            "群号已整段脱敏。先回原始材料核对群号。",
        ),
        (
            "老师带单稳赚，打开 ****tvwx 注册",
            [(EntityType.LINK, "****tvwx")],
            ["url"],
            "链接地址已脱敏。先回原始材料核对链接的真实域名，不要直接打开。",
        ),
    ],
    ids=["账号", "电话", "一个有代号一个没有", "一个号两种写法", "卡号", "群号", "链接"],
)
def test_rule_report_uses_a_coded_number_as_a_lead(
    quote: str, entities: list[tuple[EntityType, str]], flags: list[str], expected: str
) -> None:
    body = _rule_body(quote, [(EntityType.SLANG, "老师带单"), *entities], FRAUD, _clean(quote, *flags))

    assert body.endswith(f"」。{expected}")


def test_rule_report_never_cuts_a_code_in_half() -> None:
    for padding in range(25, 45):
        quote = "老" * padding + " wx_****kfmt " + "师" * 30
        body = _rule_body(quote, [(EntityType.PLATFORM, "不在原文里")], FRAUD)
        assert body.count("****") == body.count("****kfmt")


def _note(message: str, decisive: list[str], evidence: str | None = None) -> str:
    """decisive 是判定用到的那几个字。没给 evidence 就是整条消息都当证据。"""
    finding = _risk().model_copy(update={"quotes_masked": decisive})
    return report_generate.rule_note(
        [], [finding], [_evidence(quote=evidence or message)], _clean(message)
    )


@pytest.mark.parametrize(
    ("message", "decisive", "quoted"),
    [
        ("今晚有行情，想进群的扣1", "扣1", "「想进群的扣1」"),
        ("坐着就能挣，刷一次脸20", "刷一次脸", "「刷一次脸20」"),
        ("0元领名酒，只付运费", "领名酒", "「0元领名酒」"),
        ("dd我，点点收藏就有钱", "dd", "「dd我」"),
        ("下载 wechat", "下载", "「下载 wechat」"),
    ],
)
def test_rule_report_keeps_a_whole_number_or_word_at_either_end(
    message: str, decisive: str, quoted: str
) -> None:
    """价钱和暗号常常就在句子的头尾，那是最有用的部分。"""
    assert quoted in _note(message, [decisive])


@pytest.mark.parametrize(
    ("message", "evidence", "quoted"),
    [
        ("号 demo8866 先交押金 demo9977", "8866 先交押金 demo9", "「先交押金」"),
        ("先交押金1,980元", "先交押金1", "「先交押金」"),
        ("下 telegram 先交押金", "gram 先交押金", "「先交押金」"),
    ],
)
def test_rule_report_drops_what_the_evidence_window_cut_in_half(
    message: str, evidence: str, quoted: str
) -> None:
    assert quoted in _note(message, ["押金"], evidence)


def test_rule_report_overview_keeps_a_whole_number_at_the_end_of_a_quote() -> None:
    messages = [_clean("想进群的扣1"), _clean("今天食堂有红烧肉")]
    finding = _risk().model_copy(update={"quotes_masked": ["扣1"]})
    evidence = _evidence(quote="想进群的扣1", source_intel_id=messages[0].id)

    report = report_generate.run([], [finding], [evidence], clean_intels=messages)

    assert "先看「想进群的扣1」" in report.sections[0].body
    assert report.quality_issues == []


@pytest.mark.parametrize(
    ("message", "decisive", "quoted"),
    [
        (
            "叔叔阿姨，交五万做个床位预定，每年返一成，还能优先入住",
            ["交五万", "阿姨"],
            "「交五万做个床位预定」和「每年返一成」",
        ),
        ("亲爱的，先把税垫上，等我回国", ["亲爱的"], "「先把税垫上」"),
        ("先把税垫上，亲爱的！", ["税垫上"], "「先把税垫上」"),
        ("家人们，跟我翻身，家人们别再打工了", ["家人们"], "「跟我翻身」和「家人们别再打工了」"),
        # 不只是称呼的句子照样引
        ("兄弟们进群领福利，名额不多了。", ["兄弟们进群"], "「兄弟们进群领福利」和「名额不多了」"),
    ],
)
def test_rule_report_does_not_quote_a_greeting_as_evidence(
    message: str, decisive: list[str], quoted: str
) -> None:
    assert f"相关原文有{quoted}。" in _note(message, decisive)


@pytest.mark.parametrize(
    ("message", "decisive", "asks_about_the_code"),
    [
        ("你手机收到的那个验证码发我一下，我登不上了", ["收到的那个验证码"], True),
        ("账号异常，请把密码和验证码发来核实", ["把密码和验证码发来"], True),
        ("老师带单稳赚，这个网站不用验证码", ["老师带单"], False),
    ],
)
def test_rule_report_first_step_fits_a_request_for_a_code(
    message: str, decisive: list[str], asks_about_the_code: bool
) -> None:
    note = _note(message, decisive)

    assert ("先弄清要的是哪个账号的验证码或密码，有没有给出去" in note) == asks_about_the_code
    assert ("弄清对方要把人带到哪里" in note) != asks_about_the_code


@pytest.mark.parametrize(
    ("message", "decisive", "question"),
    [
        ("无抵押秒批，放款前先付一笔手续费", ["先付一笔手续费"], "弄清钱要转给谁、用什么联系"),
        ("案子保密，把钱转到安全账户", ["保密", "钱转到"], "弄清钱要转给谁、用什么联系"),
        # 只知道钱数查不下去，也按这条在做什么来问
        ("请扫码缴188元换表费", ["扫码缴"], "弄清钱要转给谁、用什么联系"),
        ("老师带单，一节课 199元", ["老师带单"], "弄清对方要把人带到哪里、用什么联系"),
    ],
)
def test_rule_report_first_step_fits_a_request_for_money(
    message: str, decisive: list[str], question: str
) -> None:
    assert f"先{question}。" in _note(message, decisive)


def test_rule_report_asks_about_the_code_before_looking_up_the_account() -> None:
    finding = _risk().model_copy(update={"quotes_masked": ["验证码发到"]})
    evidence = _evidence(quote="把验证码发到 wx_****abc 这里")

    note = report_generate.rule_note([_entity()], [finding], [evidence])

    assert note.index("验证码或密码，有没有给出去，再查这个账号") > note.index("留下的账号是 wx_****abc")


_CALM = [
    "早上好", "今天开会改到三点", "晚饭吃什么", "快递放门口了", "周末去爬山吗", "作业写完了没",
    "好的收到", "明天下雨记得带伞", "会议纪要写好了", "下周调休", "今天食堂有鱼",
]


@pytest.mark.parametrize("label", ["vx_", "VX_", "Vx-", "weixin_", "WeChat_", "微信ID-", "加扣", "企鹅：", "进裙 ", "裙号"])
@pytest.mark.parametrize("others", [[], _CALM], ids=["一条", "十二条"])
def test_report_with_any_label_can_be_saved(label: str, others: list[str]) -> None:
    """报告里写着「账号是 vx_****」，打码不能再遮一次变成八个星号，存案件也不能当成没打码。"""
    contents = [*others, f"{label}728451903，日结兼职刷单，先交押金200元"]
    response = TestClient(app).post(
        "/api/analyze/run",
        json=[{"content": content, "sourceType": "simulated"} for content in contents],
    )
    analysis = response.json()["data"]
    body = analysis["report"]["sections"][-1]["body"]

    check_snapshot(analysis)
    assert "*****" not in body
    assert re.search(r"留下的账号是 ?\S*\*{4}[a-z]{4}|群号已整段脱敏", body), body


@pytest.mark.parametrize("number", ["wx12****56", "QQ12****89", "tg88****66", "kf_****9vx", "xiaoli_88****wx", "wx_****k27*4001234567元"])
@pytest.mark.parametrize("others", [[], _CALM], ids=["一条", "十二条"])
def test_report_with_a_half_hidden_number_can_be_saved(number: str, others: list[str]) -> None:
    """别人转发时已经遮了中间的号。报告写成「账号是 kf_****9vx」，kf_ 看着像没遮，不能为这个整批存不上。"""
    contents = [*others, f"日结刷单 {number} 先交押金"]
    response = TestClient(app).post(
        "/api/analyze/run",
        json=[{"content": content, "sourceType": "simulated"} for content in contents],
    )
    analysis = response.json()["data"]

    check_snapshot(analysis)
    assert "*****" not in analysis["report"]["sections"][-1]["body"]


def test_report_does_not_quote_a_clause_that_looks_like_a_bare_account() -> None:
    """「vip16加我微信」换行再写号，引文只到微信为止，单独看像没打码的号，案件存不进去。"""
    contents = [*_CALM, "信用卡套现，老客户vip16加我微信\n16218665631"]
    response = TestClient(app).post(
        "/api/analyze/run",
        json=[{"content": content, "sourceType": "simulated"} for content in contents],
    )
    analysis = response.json()["data"]

    assert analysis["riskFindings"]
    check_snapshot(analysis)
