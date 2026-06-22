from __future__ import annotations

import os
from datetime import datetime, timezone

import httpx

from backend.collectors.base import CollectedItem, make_client

X_RECENT_SEARCH_URL = "https://api.x.com/2/tweets/search/recent"


class XApiCollector:
    name = "x_api"
    source_platform = "x_api"
    collector_method = "official_recent_search_api"

    def __init__(
        self,
        *,
        query: str,
        bearer_token: str | None = None,
        client: httpx.Client | None = None,
    ) -> None:
        self.query = query
        self.bearer_token = bearer_token or os.environ.get("X_BEARER_TOKEN")
        self.client = client or make_client()

    def collect(self, limit: int) -> list[CollectedItem]:
        if not self.bearer_token:
            return []
        response = self.client.get(
            X_RECENT_SEARCH_URL,
            params={
                "query": self.query,
                "max_results": min(max(limit, 10), 100),
                "tweet.fields": "created_at",
            },
            headers={"Authorization": f"Bearer {self.bearer_token}"},
        )
        response.raise_for_status()
        data = response.json().get("data", [])
        items: list[CollectedItem] = []
        for tweet in data[:limit]:
            created_at = _parse_x_date(str(tweet.get("created_at", "")))
            tweet_id = str(tweet.get("id", "unknown"))
            text = str(tweet.get("text", "")).strip()
            if not text:
                continue
            items.append(
                CollectedItem.from_source(
                    content=f"X 官方 API 搜索结果：{text}",
                    source_platform=self.source_platform,
                    source_url=f"https://x.com/i/web/status/{tweet_id}",
                    collector_method=self.collector_method,
                    compliance_ref="X official API recent search; requires X_BEARER_TOKEN and source terms compliance.",
                    license_note="official API only; no scraping or login bypass",
                    collected_at=created_at,
                )
            )
        return items


def _parse_x_date(value: str) -> datetime:
    if not value:
        return datetime.now(timezone.utc)
    normalized = value.replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(normalized).astimezone(timezone.utc)
    except ValueError:
        return datetime.now(timezone.utc)
