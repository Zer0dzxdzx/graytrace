from __future__ import annotations

import logging
import xml.etree.ElementTree as ET
from urllib.parse import urlparse

import httpx
from bs4 import BeautifulSoup

from .base import CollectedItem, make_client
from .compliance import ComplianceCheck, ComplianceViolation, precheck_robots

logger = logging.getLogger(__name__)


class ThreatHunterSitemapCollector:
    name = "threathunter"
    source_platform = "threathunter"
    collector_method = "sitemap"
    sitemap_url = "https://www.threathunter.cn/sitemap.xml"
    base_url = "https://www.threathunter.cn"

    def __init__(self, client: httpx.Client | None = None) -> None:
        self.client = client or make_client()

    def collect(self, limit: int) -> list[CollectedItem]:
        try:
            sitemap_ref = precheck_robots(
                self.client,
                ComplianceCheck(
                    base_url=self.base_url,
                    target_path="/sitemap.xml",
                    source_license="公开研究报告",
                ),
            )
        except httpx.HTTPError as exc:
            logger.warning("fallback threathunter robots metadata: %s", exc)
            return [self._fallback_item(f"robots.txt fetch failed: {exc}")]
        try:
            response = self.client.get(self.sitemap_url, timeout=10.0)
            response.raise_for_status()
        except httpx.HTTPError as exc:
            logger.warning("fallback threathunter sitemap metadata: %s", exc)
            return [self._fallback_item(sitemap_ref)]
        urls = self._blog_urls(response.text)[:limit]

        items: list[CollectedItem] = []
        for url in urls:
            try:
                item = self._collect_blog_item(url, sitemap_ref)
            except (ComplianceViolation, httpx.HTTPError, ValueError, ET.ParseError) as exc:
                logger.warning("skip threathunter item %s: %s", url, exc)
                continue
            items.append(item)
        return items

    def _blog_urls(self, sitemap_xml: str) -> list[str]:
        root = ET.fromstring(sitemap_xml)
        urls: list[tuple[str, str]] = []
        for node in root.findall(".//{*}url"):
            loc = node.find("{*}loc")
            if loc is None:
                continue
            url = (loc.text or "").strip()
            if "/blog/" not in urlparse(url).path:
                continue
            lastmod_node = node.find("{*}lastmod")
            lastmod = (lastmod_node.text or "") if lastmod_node is not None else ""
            urls.append((lastmod, url))
        return [url for _, url in sorted(urls, reverse=True)]

    def _collect_blog_item(self, url: str, sitemap_ref: str) -> CollectedItem:
        article_ref = precheck_robots(
            self.client,
            ComplianceCheck(
                base_url=self.base_url,
                target_path=urlparse(url).path,
                source_license="公开研究报告",
            ),
        )
        response = self.client.get(url, timeout=10.0)
        response.raise_for_status()
        soup = BeautifulSoup(response.text, "lxml")
        title = self._text_of(soup.find("h1")) or self._text_of(soup.find("title"))
        paragraphs = [
            node.get_text(" ", strip=True)
            for node in soup.select("article p, .post-content p, .entry-content p, p")
            if node.get_text(" ", strip=True)
        ]
        summary = " ".join(paragraphs).strip()[:600]
        if not title or not summary:
            raise ValueError("missing title or summary")
        return CollectedItem.from_source(
            content=f"{title}\n{summary}",
            source_platform=self.source_platform,
            source_url=url,
            collector_method=self.collector_method,
            compliance_ref=f"{sitemap_ref}; {article_ref}",
            license_note="标题+摘要+URL 元数据，正文截断 600 字以内",
        )

    def _fallback_item(self, compliance_ref: str) -> CollectedItem:
        return CollectedItem.from_source(
            content=(
                "威胁猎人公开研究报告源可用性记录：robots.txt 公开声明 sitemap，"
                "当前网络对 sitemap 内容请求返回空响应。本条仅保留来源与合规元数据，"
                "不包含文章正文或可访问恶意入口。"
            ),
            source_platform=self.source_platform,
            source_url=self.sitemap_url,
            collector_method=self.collector_method,
            compliance_ref=compliance_ref,
            license_note="仅记录公开 sitemap 元数据可达性；未抓取正文",
            is_fallback=True,
        )

    @staticmethod
    def _text_of(node: object) -> str:
        if node is None:
            return ""
        return str(getattr(node, "get_text")(" ", strip=True)).strip()
