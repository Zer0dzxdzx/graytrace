from __future__ import annotations

import json
import shutil
from pathlib import Path

from contracts.models import CleanIntel
from scripts import clean_collected
from scripts.clean_collected import clean_collected_date, main


REPO_ROOT = Path(__file__).resolve().parents[2]
SAMPLE_SOURCE = REPO_ROOT / "data" / "samples" / "collected" / "2026-06-01"


def _copy_sample_tree(tmp_path: Path) -> Path:
    output_root = tmp_path / "collected"
    shutil.copytree(SAMPLE_SOURCE, output_root / "2026-06-01")
    return output_root


def _read_json(path: Path) -> dict[str, object]:
    return json.loads(path.read_text(encoding="utf-8"))


def test_cleans_urlhaus_hash_without_marking_pii(tmp_path: Path) -> None:
    output_root = _copy_sample_tree(tmp_path)

    index = clean_collected_date("2026-06-01", output_root=output_root)

    urlhaus_item = next(
        item for item in index["items"] if str(item["rawIntelId"]).endswith("514e4a63")
    )
    cleaned = _read_json(output_root / "2026-06-01_cleaned" / "urlhaus-001-cleaned.json")
    CleanIntel.model_validate(cleaned)
    assert urlhaus_item["redactionStatus"] == "not_required"
    assert cleaned["piiFlags"] == []


def test_cleans_cert_keeps_no_pii(tmp_path: Path) -> None:
    output_root = _copy_sample_tree(tmp_path)

    clean_collected_date("2026-06-01", output_root=output_root)

    cleaned = _read_json(output_root / "2026-06-01_cleaned" / "cert-001-cleaned.json")
    assert cleaned["redactionStatus"] == "not_required"
    assert cleaned["piiFlags"] == []


def test_skips_fallback_items(tmp_path: Path) -> None:
    output_root = _copy_sample_tree(tmp_path)

    index = clean_collected_date("2026-06-01", output_root=output_root)

    assert index["skippedCount"] == 1
    assert index["skippedItems"] == [
        {
            "id": "intel-collected-20260601-3ff9cdf3",
            "file": "threathunter-001.json",
            "reason": "fallback_metadata_only",
        }
    ]
    assert not (output_root / "2026-06-01_cleaned" / "threathunter-001-cleaned.json").exists()


def test_writes_index_with_correct_counts(tmp_path: Path) -> None:
    output_root = _copy_sample_tree(tmp_path)

    index = clean_collected_date("2026-06-01", output_root=output_root)
    written = _read_json(output_root / "2026-06-01_cleaned" / "_index.json")

    assert index["itemCount"] == 10
    assert index["skippedCount"] == 1
    assert index["itemCount"] + index["skippedCount"] == 11
    assert written == index
    assert written["agentVersion"] == "compliance_clean@v0"
    assert "sourcePolicy" not in written["items"][0]


def test_dry_run_does_not_write(tmp_path: Path) -> None:
    output_root = _copy_sample_tree(tmp_path)

    exit_code = main(["--date", "2026-06-01", "--dry-run"], output_root=output_root)

    assert exit_code == 0
    assert not (output_root / "2026-06-01_cleaned").exists()


def test_fail_on_blocked_exits_non_zero_for_blocked_cleaning(
    tmp_path: Path,
    monkeypatch,
) -> None:
    output_root = _copy_sample_tree(tmp_path)
    monkeypatch.setattr(clean_collected.compliance_clean, "run", lambda _raw: [])

    exit_code = main(
        ["--date", "2026-06-01", "--fail-on-blocked"],
        output_root=output_root,
    )
    index = _read_json(output_root / "2026-06-01_cleaned" / "_index.json")

    assert exit_code == 1
    assert index["status"] == "blocked"
    assert any(
        item["reason"] == "source_policy_blocked"
        for item in index["skippedItems"]
    )


def test_ok_fallback_source_status_does_not_skip_real_item(tmp_path: Path) -> None:
    output_root = _copy_sample_tree(tmp_path)
    threathunter_path = output_root / "2026-06-01" / "threathunter-001.json"
    threathunter = _read_json(threathunter_path)
    threathunter["_collection"]["licenseNote"] = "公开研究报告标题摘要"
    threathunter_path.write_text(
        json.dumps(threathunter, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    index = clean_collected_date("2026-06-01", output_root=output_root)

    assert index["skippedCount"] == 0
    assert (output_root / "2026-06-01_cleaned" / "threathunter-001-cleaned.json").exists()
