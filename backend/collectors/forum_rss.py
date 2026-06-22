from __future__ import annotations

from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlparse
from xml.etree import ElementTree

import httpx

from backend.collectors.base import CollectedItem, make_client
from backend.collectors.compliance import ComplianceCheck, precheck_robots


class ForumRssCollector:
    name = "forum_rss"
    source_platform = "forum_rss"
    collector_method = "rss"

    def __init__(self, *, feed_url: str, client: httpx.Client | None = None) -> None:
        self.feed_url = feed_url
        self.client = client or make_client()

    def collect(self, limit: int) -> list[CollectedItem]:
        compliance_ref = precheck_robots(
            self.client,
            ComplianceCheck(
                base_url=self.feed_url,
                target_path=urlparse(self.feed_url).path or "/",
                source_license="public RSS feed",
            ),
        )
        response = self.client.get(self.feed_url)
        response.raise_for_status()
        try:
            root = ElementTree.fromstring(response.text)
        except ElementTree.ParseError as exc:
            raise ValueError(f"invalid RSS feed XML: {exc}") from exc
        items: list[CollectedItem] = []
        for node in root.findall(".//item"):
            if len(items) >= limit:
                break
            title = _text(node, "title")
            link = _text(node, "link") or self.feed_url
            description = _text(node, "description")
            pub_date = _parse_rss_date(_text(node, "pubDate"))
            if not (title or description):
                continue
            items.append(
                CollectedItem.from_source(
                    content=f"论坛 RSS 条目：{title} {description}".strip(),
                    source_platform=self.source_platform,
                    source_url=link,
                    collector_method=self.collector_method,
                    compliance_ref=f"{compliance_ref}; 来源域名 {urlparse(self.feed_url).netloc}",
                    license_note="public RSS feed; respect source terms and rate limits",
                    collected_at=pub_date,
                )
            )
        return items


def _text(node: ElementTree.Element, name: str) -> str:
    child = node.find(name)
    return "" if child is None or child.text is None else child.text.strip()


def _parse_rss_date(value: str) -> datetime:
    if not value:
        return datetime.now(timezone.utc)
    try:
        return parsedate_to_datetime(value).astimezone(timezone.utc)
    except (TypeError, ValueError):
        return datetime.now(timezone.utc)
