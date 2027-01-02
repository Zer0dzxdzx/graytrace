"""给不用大模型的识别打分：读一份标好的消息，按类型列出找到几条、漏掉几条、误报几条。

    python scripts/score_rules.py data/samples/recognition/examples.json

两种写法都认：
- 仓库里的样例：content，_goldenLabels.expectedRiskType（平常消息写 null）
- 简短写法：text，label（risk 或 normal），type；type 还可以写 fake_service（冒充客服），判成诈骗引流算对

别人给的考题不想先看到内容，就加 --totals，只印数字。
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.agents import classify_extract, compliance_clean  # noqa: E402
from backend.agents.report_generate import RISK_LEVEL_LABELS, RISK_TYPE_LABELS  # noqa: E402
from contracts.enums import RiskType  # noqa: E402
from contracts.models import RawIntelInternal, RiskFinding  # noqa: E402


_KIND_LABELS = {**RISK_TYPE_LABELS, "fake_service": "冒充客服"}


@dataclass(frozen=True)
class Labelled:
    text: str
    # 标的是哪一类，平常消息是 None
    kind: str | None

    @property
    def risk_type(self) -> RiskType | None:
        """系统里没有单独的冒充客服，它算诈骗引流。"""
        if self.kind is None:
            return None
        return RiskType.FRAUD_TRAFFIC if self.kind == "fake_service" else RiskType(self.kind)


@dataclass(frozen=True)
class Scored:
    message: Labelled
    finding: RiskFinding | None


def load(path: Path) -> list[Labelled]:
    return [_labelled(item) for item in json.loads(path.read_text(encoding="utf-8"))]


def _labelled(item: dict[str, object]) -> Labelled:
    golden = item.get("_goldenLabels")
    if isinstance(golden, dict):
        return Labelled(str(item["content"]), golden["expectedRiskType"])
    return Labelled(str(item["text"]), str(item["type"]) if item["label"] == "risk" else None)


def score(messages: Sequence[Labelled]) -> list[Scored]:
    """每条单独判，和网页上一样先打码再识别。不联网，不调用大模型。"""
    return [Scored(message, _finding(message.text)) for message in messages]


def _finding(text: str) -> RiskFinding | None:
    clean_intels = compliance_clean.run(
        [
            RawIntelInternal(
                id="message",
                content=text,
                source_type="simulated",
                created_at="2026-01-01T00:00:00Z",
                source_policy="allowed",
            )
        ]
    )
    _, findings, _ = classify_extract.run(clean_intels)
    return next(iter(findings), None)


def summary(results: Sequence[Scored]) -> str:
    total: Counter[str | None] = Counter()
    flagged: Counter[str | None] = Counter()
    same_type: Counter[str | None] = Counter()
    for result in results:
        kind = result.message.kind
        total[kind] += 1
        if result.finding is not None:
            flagged[kind] += 1
            same_type[kind] += result.finding.risk_type == result.message.risk_type
    lines = []
    for kind, label in _KIND_LABELS.items():
        if count := total[kind]:
            lines.append(
                f"{label}：{count} 条，找到 {flagged[kind]}，"
                f"漏掉 {count - flagged[kind]}，类型判对 {same_type[kind]}"
            )
    if total[None]:
        lines.append(f"平常消息：{total[None]} 条，误报 {flagged[None]}")
    risky = len(results) - total[None]
    found = flagged.total() - flagged[None]
    lines.append(f"合计：找到 {found}/{risky}，误报 {flagged[None]}/{total[None]}")
    return "\n".join(lines)


def mistakes(results: Sequence[Scored]) -> str:
    missed = [
        f"- {_KIND_LABELS[result.message.kind]}｜{result.message.text}"
        for result in results
        if result.message.kind is not None and result.finding is None
    ]
    false_alarms = [
        f"- 判成{RISK_TYPE_LABELS[result.finding.risk_type]}，"
        f"{RISK_LEVEL_LABELS[result.finding.risk_level]}，"
        f"因为「{'」「'.join(result.finding.quotes_masked)}」｜{result.message.text}"
        for result in results
        if result.message.kind is None and result.finding is not None
    ]
    parts = [("漏掉的", missed), ("误报的", false_alarms)]
    return "\n\n".join("\n".join([f"{title}：", *rows]) for title, rows in parts if rows)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="给不用大模型的识别打分")
    parser.add_argument("path", type=Path, help="标好的消息，JSON 列表")
    parser.add_argument("--totals", action="store_true", help="只印数字，不印消息内容")
    args = parser.parse_args(argv)

    results = score(load(args.path))
    print(summary(results))
    if not args.totals and (listed := mistakes(results)):
        print(f"\n{listed}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
