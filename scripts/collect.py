from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from time import perf_counter

import httpx

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.collectors.authorized_sources import build_authorized_collectors
from backend.collectors.base import CollectedItem, dedupe_items
from backend.collectors.compliance import ComplianceViolation
from backend.collectors.html_index import CertIndexCollector
from backend.collectors.osint_feed import UrlhausCollector
from backend.collectors.sitemap import ThreatHunterSitemapCollector

logger = logging.getLogger(__name__)

SOURCE_FACTORIES = {
    "threathunter": ThreatHunterSitemapCollector,
    "urlhaus": UrlhausCollector,
    "cert": CertIndexCollector,
}
AUTHORIZED_SOURCE_NAMES = ("telegram_export", "forum_rss", "x_api")


def positive_limit(value: str) -> int:
    parsed = int(value)
    if parsed <= 0:
        raise argparse.ArgumentTypeError("--limit must be a positive integer")
    return parsed


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Collect public compliant intel samples.")
    parser.add_argument(
        "--sources",
        choices=["all", "threathunter", "urlhaus", "cert", *AUTHORIZED_SOURCE_NAMES],
        default="all",
    )
    parser.add_argument("--limit", type=positive_limit, default=5)
    parser.add_argument("--post-to-api", default=None)
    parser.add_argument("--source-config", default=None)
    return parser.parse_args(argv)


def selected_sources(name: str) -> list[str]:
    if name == "all":
        return list(SOURCE_FACTORIES)
    return [name]


def _source_status(items: list[CollectedItem]) -> str:
    real_count = sum(1 for item in items if not item.is_fallback)
    fallback_count = sum(1 for item in items if item.is_fallback)
    if real_count > 0 and fallback_count == 0:
        return "ok"
    if real_count == 0 and fallback_count > 0:
        return "ok_fallback"
    if real_count > 0 and fallback_count > 0:
        return "ok_partial"
    return "empty"


def collect_items(source_names: list[str], limit: int) -> tuple[list[CollectedItem], dict[str, str]]:
    items: list[CollectedItem] = []
    statuses: dict[str, str] = {}
    for source_name in source_names:
        collector = SOURCE_FACTORIES[source_name]()
        try:
            source_items = collector.collect(limit=limit)
        except ComplianceViolation:
            raise
        except httpx.HTTPError as exc:
            logger.warning("source %s skipped after HTTP failure: %s", source_name, exc)
            statuses[source_name] = "http_error"
            continue
        except (ValueError, RuntimeError) as exc:
            logger.warning("source %s skipped after parse failure: %s", source_name, exc)
            statuses[source_name] = "parse_error"
            continue
        items.extend(source_items)
        statuses[source_name] = _source_status(source_items)
    return dedupe_items(items), statuses


def collect_authorized_items(
    source_name: str,
    config_path: Path,
    limit: int,
) -> tuple[list[CollectedItem], dict[str, str]]:
    items: list[CollectedItem] = []
    statuses: dict[str, str] = {}
    try:
        collectors = build_authorized_collectors(config_path)
    except FileNotFoundError as exc:
        logger.warning("source %s skipped after missing config: %s", source_name, exc)
        return [], {source_name: "skipped"}
    except KeyError as exc:
        logger.warning("source %s skipped after missing config field: %s", source_name, exc)
        return [], {source_name: "skipped"}
    except ValueError as exc:
        logger.warning("source %s skipped after invalid config: %s", source_name, exc)
        return [], {source_name: "skipped"}
    for collector in collectors:
        if collector.name != source_name:
            continue
        try:
            source_items = collector.collect(limit=limit)
        except ComplianceViolation as exc:
            logger.warning("source %s skipped after compliance block: %s", collector.name, exc)
            statuses[collector.name] = "skipped"
            continue
        except httpx.HTTPError as exc:
            logger.warning("source %s skipped after HTTP failure: %s", collector.name, exc)
            statuses[collector.name] = "http_error"
            continue
        except (ValueError, RuntimeError) as exc:
            logger.warning("source %s skipped after parse failure: %s", collector.name, exc)
            statuses[collector.name] = "parse_error"
            continue
        except FileNotFoundError as exc:
            logger.warning("source %s skipped after missing authorization file: %s", collector.name, exc)
            statuses[collector.name] = "skipped"
            continue
        items.extend(source_items)
        if collector.name == "x_api" and not source_items and not os.environ.get("X_BEARER_TOKEN"):
            statuses[collector.name] = "skipped"
        else:
            statuses[collector.name] = _source_status(source_items)
    return dedupe_items(items), statuses


def write_snapshot(
    items: list[CollectedItem],
    *,
    output_root: Path = Path("data/samples/collected"),
    snapshot_date: str | None = None,
    source_status: dict[str, str] | None = None,
    duration_ms: int = 0,
) -> dict[str, object]:
    day = snapshot_date or date.today().isoformat()
    target_dir = output_root / day
    target_dir.mkdir(parents=True, exist_ok=True)

    index_items: list[dict[str, str]] = []
    counters: dict[str, int] = {}
    for item in items:
        source = item.collection.source_platform
        counters[source] = counters.get(source, 0) + 1
        filename = f"{source}-{counters[source]:03d}.json"
        payload = item.model_dump(by_alias=True, mode="json")
        (target_dir / filename).write_text(
            json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        index_items.append(
            {
                "id": item.id,
                "file": filename,
                "sourcePlatform": source,
                "sourceUrlMasked": item.collection.source_url_masked,
            }
        )

    index: dict[str, object] = {
        "date": day,
        "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "status": "ok" if items else "empty_run",
        "itemCount": len(items),
        "fallbackCount": sum(1 for item in items if item.is_fallback),
        "sources": source_status or {},
        "durationMs": duration_ms,
        "items": index_items,
    }
    (target_dir / "_index.json").write_text(
        json.dumps(index, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return index


def post_to_api(
    items: list[CollectedItem],
    base_url: str,
    *,
    client: httpx.Client | None = None,
) -> None:
    if not items:
        return
    payload = [item.api_payload() for item in items]
    endpoint = base_url.rstrip("/") + "/api/analyze/run"
    if client is not None:
        response = client.post(endpoint, json=payload)
        response.raise_for_status()
        return
    with httpx.Client(timeout=60.0) as owned_client:
        try:
            response = owned_client.post(endpoint, json=payload)
            response.raise_for_status()
            return
        except httpx.HTTPError as exc:
            logger.error("post to api failed once: %s", exc)
            response = owned_client.post(endpoint, json=payload)
            response.raise_for_status()


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    args = parse_args(argv)
    started = perf_counter()
    if args.sources in AUTHORIZED_SOURCE_NAMES:
        if not args.source_config:
            logger.warning("source %s skipped because --source-config is missing", args.sources)
            items, statuses = [], {args.sources: "skipped"}
        else:
            items, statuses = collect_authorized_items(
                args.sources,
                Path(args.source_config),
                limit=args.limit,
            )
    else:
        items, statuses = collect_items(selected_sources(args.sources), limit=args.limit)
    duration_ms = int((perf_counter() - started) * 1000)
    index = write_snapshot(items, source_status=statuses, duration_ms=duration_ms)
    if args.post_to_api:
        post_to_api(items, args.post_to_api)
    print(json.dumps(index, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
