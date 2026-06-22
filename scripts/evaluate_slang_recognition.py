from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if __name__ == "__main__":
    project_root = str(PROJECT_ROOT)
    if project_root not in sys.path:
        sys.path.insert(0, project_root)

from backend.agents.classify_extract import run
from backend.evaluation.slang_recognition import (
    load_slang_cases,
    run_slang_recognition_evaluation,
)


def main(argv: Sequence[str] | None = None) -> int:
    args = _parse_args(argv)
    try:
        metrics = run_slang_recognition_evaluation(load_slang_cases(args.eval_path), run)
    except (OSError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    print(
        "slang_precision="
        f"{metrics.precision:.4f} "
        f"slang_recall={metrics.recall:.4f} "
        f"slang_f1={metrics.f1:.4f} "
        f"hits={metrics.hit_count} "
        f"expected={metrics.expected_count} "
        f"false_positives={metrics.false_positive_count} "
        f"extracted={metrics.extracted_count}"
    )
    if metrics.misses:
        print("misses:")
        for miss in metrics.misses:
            print(f"- {miss.case_id} {miss.expected_slang}")
    if metrics.false_positives:
        print("false_positives:")
        for false_positive in metrics.false_positives:
            print(f"- {false_positive.case_id} {false_positive.actual_slang}")
    return (
        0
        if metrics.precision >= args.min_precision and metrics.recall >= args.min_recall
        else 1
    )


def _parse_args(argv: Sequence[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Evaluate classify_extract slang hit/miss/false-positive metrics.",
    )
    parser.add_argument(
        "eval_path",
        type=Path,
        help="Path to data/eval/slang_recognition_cases.jsonl",
    )
    parser.add_argument("--min-precision", type=float, default=0.95)
    parser.add_argument("--min-recall", type=float, default=0.95)
    return parser.parse_args(argv)


if __name__ == "__main__":
    raise SystemExit(main())
