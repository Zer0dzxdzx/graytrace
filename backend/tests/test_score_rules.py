from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

from contracts.enums import RiskType
from scripts.score_rules import load, main, score, summary

_ROOT = Path(__file__).resolve().parents[2]
_EXAMPLES = _ROOT / "data" / "samples" / "recognition" / "examples.json"

_MESSAGES = [
    {"text": "高价收四件套，当面结清。", "label": "risk", "type": "account_trade"},
    {"text": "您的包裹丢了，三倍赔您，请加我微信。", "label": "risk", "type": "fake_service"},
    {"text": "想认识个真心的人，你愿意帮帮我吗。", "label": "risk", "type": "other"},
    {"text": "今天食堂加鸡腿，内部消息，速来。", "label": "normal", "type": "joke"},
    {"text": "晚饭吃面条吧。", "label": "normal", "type": "family"},
    {"text": "晚饭吃面条吧。", "label": "normal", "type": "family"},
]


@pytest.fixture
def labelled(tmp_path: Path) -> Path:
    path = tmp_path / "labelled.json"
    path.write_text(json.dumps(_MESSAGES, ensure_ascii=False), encoding="utf-8")
    return path


def test_counts_found_missed_and_false_alarms_by_type(labelled: Path) -> None:
    lines = summary(score(load(labelled))).splitlines()

    assert "账号交易：1 条，找到 1，漏掉 0，类型判对 1" in lines
    assert "其他风险：1 条，找到 0，漏掉 1，类型判对 0" in lines
    assert "冒充客服：1 条，找到 1，漏掉 0，类型判对 1" in lines
    assert "平常消息：3 条，误报 1" in lines
    assert lines[-1] == "合计：找到 2/3，误报 1/3"


def test_lists_the_mistakes_unless_only_totals_are_wanted(
    labelled: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main([str(labelled)]) == 0
    listed = capsys.readouterr().out
    assert main([str(labelled), "--totals"]) == 0
    totals = capsys.readouterr().out

    assert "漏掉的：\n- 其他风险｜想认识个真心的人" in listed
    assert "误报的：\n- 判成" in listed
    assert "食堂加鸡腿" in listed
    assert "食堂加鸡腿" not in totals
    assert "想认识" not in totals


def test_reads_the_example_set_in_the_repository_style() -> None:
    examples = load(_EXAMPLES)
    scams = [message for message in examples if message.risk_type is not None]

    assert 30 <= len(examples) <= 40
    assert {message.risk_type for message in scams} == set(RiskType)
    assert len({message.text for message in examples}) == len(examples)


def test_runs_from_the_command_line() -> None:
    done = subprocess.run(
        [sys.executable, "-X", "utf8", "scripts/score_rules.py", str(_EXAMPLES), "--totals"],
        cwd=_ROOT, capture_output=True, text=True, encoding="utf-8", check=True,
    )

    assert done.stdout.splitlines()[-1].startswith("合计：找到 ")
