from __future__ import annotations

import json
from pathlib import Path

from backend.collectors.base import CollectorSource
from backend.collectors.forum_rss import ForumRssCollector
from backend.collectors.telegram_export import TelegramExportCollector
from backend.collectors.x_api import XApiCollector


def build_authorized_collectors(config_path: Path) -> list[CollectorSource]:
    payload = json.loads(config_path.read_text(encoding="utf-8"))
    collectors: list[CollectorSource] = []
    for source in payload.get("sources", []):
        source_type = source.get("type")
        if source_type == "telegram_export":
            collectors.append(
                TelegramExportCollector(
                    export_path=Path(str(_required_source_value(source, "path")))
                )
            )
        elif source_type == "forum_rss":
            collectors.append(
                ForumRssCollector(feed_url=str(_required_source_value(source, "url")))
            )
        elif source_type == "x_api":
            collectors.append(
                XApiCollector(query=str(_required_source_value(source, "query")))
            )
        else:
            raise ValueError(f"unsupported authorized source type: {source_type}")
    return collectors


def _required_source_value(source: dict[str, object], key: str) -> object:
    value = source.get(key)
    if value is None or value == "":
        raise KeyError(key)
    return value
