from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.agents import compliance_clean
from contracts.enums import SourcePolicy, SourceType
from contracts.models import CleanIntel, RawIntelInternal

DEFAULT_OUTPUT_ROOT = Path("data/samples/collected")
AGENT_VERSION = "compliance_clean@v0"
FALLBACK_REASON = "fallback_metadata_only"
BLOCKED_REASON = "source_policy_blocked"


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Clean collected public intel samples through compliance_clean."
    )
    parser.add_argument("--date", required=True)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--fail-on-blocked", action="store_true")
    return parser.parse_args(argv)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _read_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def _collected_files(input_dir: Path) -> list[Path]:
    return sorted(path for path in input_dir.glob("*.json") if path.name != "_index.json")


def _is_fallback_item(item: dict[str, Any]) -> bool:
    collection = item.get("_collection")
    if not isinstance(collection, dict):
        return False

    license_note = str(collection.get("licenseNote", ""))
    compliance_ref = str(collection.get("complianceRef", ""))
    return (
        "未抓取正文" in license_note
        or "metadata-only" in license_note.lower()
        or "metadata only" in license_note.lower()
        or "metadata-only" in compliance_ref.lower()
        or "metadata only" in compliance_ref.lower()
    )


def _raw_from_collected(item: dict[str, Any]) -> RawIntelInternal:
    return RawIntelInternal(
        id=str(item["id"]),
        content=str(item["content"]),
        source_type=SourceType(str(item.get("sourceType", SourceType.DESENSITIZED))),
        source_policy=SourcePolicy.ALLOWED,
        created_at=str(item["createdAt"]),
    )


def _cleaned_filename(source_file: Path) -> str:
    return f"{source_file.stem}-cleaned.json"


def _cleaned_with_stable_id(cleaned: CleanIntel, source_file: Path) -> CleanIntel:
    return cleaned.model_copy(update={"id": source_file.stem + "-cleaned"})


def _index_item(cleaned: CleanIntel) -> dict[str, str]:
    return {
        "id": cleaned.id,
        "rawIntelId": cleaned.raw_intel_id,
        "redactionStatus": cleaned.redaction_status.value,
    }


def clean_collected_date(
    snapshot_date: str,
    *,
    output_root: Path = DEFAULT_OUTPUT_ROOT,
    dry_run: bool = False,
    fail_on_blocked: bool = False,
) -> dict[str, Any]:
    input_dir = output_root / snapshot_date
    if not input_dir.exists():
        raise FileNotFoundError(f"collected snapshot not found: {input_dir}")

    output_dir = output_root / f"{snapshot_date}_cleaned"
    items: list[dict[str, str]] = []
    skipped_items: list[dict[str, str]] = []

    for source_file in _collected_files(input_dir):
        payload = _read_json(source_file)
        if _is_fallback_item(payload):
            skipped_items.append(
                {
                    "id": str(payload["id"]),
                    "file": source_file.name,
                    "reason": FALLBACK_REASON,
                }
            )
            continue

        cleaned = compliance_clean.run([_raw_from_collected(payload)])
        if not cleaned:
            skipped_items.append(
                {
                    "id": str(payload["id"]),
                    "file": source_file.name,
                    "reason": BLOCKED_REASON,
                }
            )
            continue

        cleaned_item = _cleaned_with_stable_id(cleaned[0], source_file)
        items.append(_index_item(cleaned_item))
        if not dry_run:
            output_dir.mkdir(parents=True, exist_ok=True)
            _write_json(
                output_dir / _cleaned_filename(source_file),
                cleaned_item.model_dump(by_alias=True, mode="json"),
            )

    index: dict[str, Any] = {
        "status": "ok",
        "itemCount": len(items),
        "skippedCount": len(skipped_items),
        "sourceDate": snapshot_date,
        "agentVersion": AGENT_VERSION,
        "generatedAt": _now_iso(),
        "skippedItems": skipped_items,
        "items": items,
    }

    if fail_on_blocked and any(
        item["reason"] == BLOCKED_REASON for item in skipped_items
    ):
        index["status"] = "blocked"

    if not dry_run:
        output_dir.mkdir(parents=True, exist_ok=True)
        _write_json(output_dir / "_index.json", index)

    return index


def main(
    argv: list[str] | None = None,
    *,
    output_root: Path = DEFAULT_OUTPUT_ROOT,
) -> int:
    args = parse_args(argv)
    index = clean_collected_date(
        args.date,
        output_root=output_root,
        dry_run=args.dry_run,
        fail_on_blocked=args.fail_on_blocked,
    )
    print(json.dumps(index, ensure_ascii=False, indent=2))
    return 1 if index["status"] == "blocked" else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
