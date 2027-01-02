from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.collectors.base import CollectedItem


class TelegramExportCollector:
    name = "telegram_export"
    source_platform = "telegram_export"
    collector_method = "telegram_desktop_export"

    def __init__(self, *, export_path: Path) -> None:
        self.export_path = export_path

    def collect(self, limit: int) -> list[CollectedItem]:
        payload = json.loads(self.export_path.read_text(encoding="utf-8"))
        messages = payload.get("messages", [])
        items: list[CollectedItem] = []
        for message in messages:
            if len(items) >= limit:
                break
            if not isinstance(message, dict) or message.get("type") != "message":
                continue
            text = _message_text(message.get("text"))
            if not text.strip():
                continue
            created_at = _parse_telegram_date(str(message.get("date", "")))
            items.append(
                CollectedItem.from_source(
                    content=f"Telegram 授权群组消息：{text}",
                    source_platform=self.source_platform,
                    source_url=f"telegram-export://{self.export_path.resolve()}#{message.get('id')}",
                    collector_method=self.collector_method,
                    compliance_ref="用户授权导出 Telegram Desktop JSON；不登录、不绕过、不抓取非授权群组。",
                    license_note="authorized export only; local operator must keep raw export out of git",
                    collected_at=created_at,
                )
            )
        return items


def _message_text(value: Any) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        parts: list[str] = []
        for item in value:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict):
                parts.append(_shown_with_address(str(item.get("text", "")), item.get("href")))
        return "".join(parts)
    return ""


def _shown_with_address(shown: str, href: Any) -> str:
    """「点这里领取」下面可以藏着网址，导出时另记在 href 里，补在字后面。"""
    hidden = isinstance(href, str) and href.startswith(("http://", "https://")) and href not in shown
    return f"{shown}（{href}）" if hidden else shown


def _parse_telegram_date(value: str) -> datetime:
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return datetime.now(timezone.utc)
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)
