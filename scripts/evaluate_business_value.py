from __future__ import annotations

import argparse
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.agents import classify_extract, cluster_link
from backend.evaluation.business_value import load_eval_cases, run_business_value_evaluation


def _runner(clean_intels):
    entities, risk_findings, evidence_items = classify_extract.run(clean_intels)
    relations, _clusters = cluster_link.run(entities, evidence_items)
    return entities, risk_findings, evidence_items, relations


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Evaluate Prompt2Insight business-value metrics.")
    parser.add_argument("eval_path", type=Path)
    parser.add_argument("--min-entity-recall", type=float, default=0.75)
    parser.add_argument("--min-risk-recall", type=float, default=0.75)
    parser.add_argument("--min-relation-recall", type=float, default=0.50)
    parser.add_argument("--max-false-positive-rate", type=float, default=0.20)
    args = parser.parse_args(argv)

    metrics = run_business_value_evaluation(load_eval_cases(args.eval_path), _runner)
    print(f"entity_recall={metrics.entity_recall:.4f} hits={metrics.entity_hits}/{metrics.entity_expected}")
    print(f"risk_recall={metrics.risk_recall:.4f} hits={metrics.risk_hits}/{metrics.risk_expected}")
    print(f"relation_recall={metrics.relation_recall:.4f} hits={metrics.relation_hits}/{metrics.relation_expected}")
    print(
        "false_positive_rate="
        f"{metrics.false_positive_rate:.4f} false_positives="
        f"{metrics.false_positive_count}/{metrics.extracted_entity_count}"
    )
    return (
        0
        if metrics.passed(
            min_entity_recall=args.min_entity_recall,
            min_risk_recall=args.min_risk_recall,
            min_relation_recall=args.min_relation_recall,
            max_false_positive_rate=args.max_false_positive_rate,
        )
        else 1
    )


if __name__ == "__main__":
    raise SystemExit(main())
