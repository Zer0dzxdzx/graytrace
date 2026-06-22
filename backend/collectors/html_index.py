from __future__ import annotations

import logging
from urllib.parse import urljoin

import httpx
from bs4 import BeautifulSoup

from .base import CollectedItem, make_client
from .compliance import ComplianceCheck, precheck_robots

logger = logging.getLogger(__name__)


class CertIndexCollector:
    name = "cert"
    source_platform = "cert"
    collector_method = "html_index"
    index_url = "https://www.cert.org.cn/publish/main/index.html"
    base_url = "https://www.cert.org.cn"
    NAV_TITLES = {"English", "RSS订阅", "网站地图", "邮件订阅", "更多", "more", "首　　页"}

    def __init__(self, client: httpx.Client | None = None) -> None:
        self.client = client or make_client()

    def collect(self, limit: int) -> list[CollectedItem]:
        compliance_ref = precheck_robots(
            self.client,
            ComplianceCheck(
                base_url=self.base_url,
                target_path="/publish/main/index.html",
                source_license="政府公开通告",
            ),
        )
        response = self.client.get(self.index_url, timeout=10.0)
        response.raise_for_status()
        soup = BeautifulSoup(response.text, "lxml")

        items: list[CollectedItem] = []
        # cert.org.cn 当前首页真实公告位于带日期 span 的 li 行，详情链接是 a[target]。
        for anchor in self._article_anchors(soup):
            if len(items) >= limit:
                break
            title = anchor.get_text(" ", strip=True)
            href = anchor.get("href")
            if not self._is_notice_title(title) or not href:
                continue
            source_url = urljoin(self.index_url, str(href))
            try:
                items.append(
                    CollectedItem.from_source(
                        content=self._content_for(anchor, title),
                        source_platform=self.source_platform,
                        source_url=source_url,
                        collector_method=self.collector_method,
                        compliance_ref=compliance_ref,
                        license_note="标题+时间+URL 元数据，政府公开通告索引",
                    )
                )
            except ValueError as exc:
                logger.warning("skip cert item %s: %s", source_url, exc)
                continue
        if not items:
            raise ValueError("no cert notice items found")
        return items

    @staticmethod
    def _article_anchors(soup: BeautifulSoup) -> list[object]:
        anchors: list[object] = []
        for row in soup.select("li"):
            if row.find("span") is None:
                continue
            for anchor in row.select("a[href][target]"):
                anchors.append(anchor)
        return anchors

    @classmethod
    def _is_notice_title(cls, title: str) -> bool:
        normalized = title.strip()
        if not normalized or len(normalized) < 8:
            return False
        if normalized in cls.NAV_TITLES:
            return False
        if normalized.lower() in cls.NAV_TITLES:
            return False
        return any("\u4e00" <= char <= "\u9fff" for char in normalized)

    @staticmethod
    def _content_for(anchor: object, title: str) -> str:
        parent = getattr(anchor, "parent", None)
        context = parent.get_text(" ", strip=True) if parent is not None else title
        if title not in context:
            context = title
        return context[:600]
