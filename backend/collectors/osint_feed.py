from __future__ import annotations

import httpx

from .base import CollectedItem, make_client
from .compliance import ComplianceCheck, precheck_robots


class UrlhausCollector:
    name = "urlhaus"
    source_platform = "urlhaus"
    collector_method = "osint_feed"
    feed_url = "https://urlhaus.abuse.ch/downloads/text/"
    base_url = "https://urlhaus.abuse.ch"

    def __init__(self, client: httpx.Client | None = None) -> None:
        self.client = client or make_client()

    def collect(self, limit: int) -> list[CollectedItem]:
        compliance_ref = precheck_robots(
            self.client,
            ComplianceCheck(
                base_url=self.base_url,
                target_path="/downloads/text/",
                source_license="公开非营利安全社区 OSINT feed",
            ),
        )
        response = self.client.get(self.feed_url, timeout=15.0)
        response.raise_for_status()
        urls = [
            line.strip()
            for line in response.text.splitlines()
            if line.strip() and not line.lstrip().startswith("#")
        ][:limit]
        return [
            CollectedItem.from_source(
                content=f"采集到恶意 URL：{url}",
                source_platform=self.source_platform,
                source_url=url,
                collector_method=self.collector_method,
                compliance_ref=compliance_ref,
                license_note="公开 URL 元数据，URL 在内容层默认脱敏",
            )
            for url in urls
        ]
