from __future__ import annotations

import json
import shutil
from pathlib import Path

from contracts.models import CleanIntel
from scripts.clean_collected import clean_collected_date


REPO_ROOT = Path(__file__).resolve().parents[2]
SAMPLE_SOURCE = REPO_ROOT / "data" / "samples" / "collected" / "2026-06-01"


def test_collected_data_flows_through_compliance_clean(tmp_path: Path) -> None:
    output_root = tmp_path / "collected"
    shutil.copytree(SAMPLE_SOURCE, output_root / "2026-06-01")

    index = clean_collected_date("2026-06-01", output_root=output_root)

    cleaned_dir = output_root / "2026-06-01_cleaned"
    cleaned_files = sorted(path for path in cleaned_dir.glob("*.json") if path.name != "_index.json")
    assert len(cleaned_files) >= 5
    assert index["itemCount"] == len(cleaned_files)
    assert index["skippedCount"] == 1
    for path in cleaned_files:
        payload = json.loads(path.read_text(encoding="utf-8"))
        CleanIntel.model_validate(payload)
        assert set(payload) == {
            "id",
            "rawIntelId",
            "cleanTextMasked",
            "redactionStatus",
            "piiFlags",
        }
