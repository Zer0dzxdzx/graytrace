from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from pathlib import Path

import httpx
import pytest

from backend.collectors.authorized_sources import build_authorized_collectors
from backend.collectors.base import CollectedItem, dedupe_items
from backend.collectors.compliance import ComplianceViolation, USER_AGENT
from backend.collectors.forum_rss import ForumRssCollector
from backend.collectors.html_index import CertIndexCollector
from backend.collectors.osint_feed import UrlhausCollector
from backend.collectors.sitemap import ThreatHunterSitemapCollector
from backend.collectors.telegram_export import TelegramExportCollector
from backend.collectors.x_api import XApiCollector
import scripts.collect as collect_script
from scripts.collect import (
    collect_authorized_items,
    collect_items,
    main,
    parse_args,
    post_to_api,
    write_snapshot,
)


class MockTransport:
    def __init__(self, responses: dict[str, str]) -> None:
        self.responses = responses
        self.requested: list[str] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        self.requested.append(url)
        if url not in self.responses:
            return httpx.Response(404, text="not found", request=request)
        return httpx.Response(200, text=self.responses[url], request=request)


def _client(responses: dict[str, str]) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(MockTransport(responses)))


def _robots(allow: bool = True) -> str:
    if allow:
        return "User-agent: *\nAllow: /\n"
    return "User-agent: *\nDisallow: /\n"


def test_default_collectors_use_project_user_agent() -> None:
    for collector in (
        ThreatHunterSitemapCollector(),
        UrlhausCollector(),
        CertIndexCollector(),
    ):
        assert collector.client.headers["user-agent"] == USER_AGENT


def test_threathunter_sitemap_collects_blog_items_with_collection_metadata() -> None:
    transport = MockTransport(
        {
            "https://www.threathunter.cn/robots.txt": _robots(),
            "https://www.threathunter.cn/sitemap.xml": """
                <urlset>
                  <url><loc>https://www.threathunter.cn/blog/fraud-a</loc><lastmod>2026-06-01</lastmod></url>
                  <url><loc>https://www.threathunter.cn/about</loc><lastmod>2026-06-01</lastmod></url>
                </urlset>
            """,
            "https://www.threathunter.cn/blog/fraud-a": """
                <html><head><title>黑产引流研究</title></head>
                <body><article><p>本文分析诈骗引流链路和账号交易。</p></article></body></html>
            """,
        }
    )
    client = httpx.Client(transport=httpx.MockTransport(transport))

    items = ThreatHunterSitemapCollector(client=client).collect(limit=2)

    assert len(items) == 1
    assert transport.requested.count("https://www.threathunter.cn/robots.txt") == 2
    payload = items[0].model_dump(by_alias=True)
    assert payload["sourceType"] == "desensitized"
    assert payload["_collection"]["sourcePlatform"] == "threathunter"
    assert payload["_collection"]["collectorMethod"] == "sitemap"
    assert payload["_collection"]["sourceUrlMasked"].startswith("threathunter.cn/blog/<")
    assert "允许 /sitemap.xml" in payload["_collection"]["complianceRef"]
    assert "允许 /blog/fraud-a" in payload["_collection"]["complianceRef"]
    assert "黑产引流研究" in payload["content"]


def test_threathunter_article_robot_disallow_skips_item(
    caplog: pytest.LogCaptureFixture,
) -> None:
    calls = {"robots": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url == "https://www.threathunter.cn/robots.txt":
            calls["robots"] += 1
            body = _robots() if calls["robots"] == 1 else "User-agent: *\nDisallow: /blog/private\n"
            return httpx.Response(200, text=body, request=request)
        if url == "https://www.threathunter.cn/sitemap.xml":
            return httpx.Response(
                200,
                text="<urlset><url><loc>https://www.threathunter.cn/blog/private</loc></url></urlset>",
                request=request,
            )
        return httpx.Response(200, text="<html></html>", request=request)

    client = httpx.Client(transport=httpx.MockTransport(handler))

    with caplog.at_level(logging.WARNING):
        items = ThreatHunterSitemapCollector(client=client).collect(limit=1)

    assert items == []
    assert "skip threathunter item" in caplog.text


def test_threathunter_sitemap_http_failure_returns_metadata_fallback(
    caplog: pytest.LogCaptureFixture,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url == "https://www.threathunter.cn/robots.txt":
            return httpx.Response(200, text=_robots(), request=request)
        raise httpx.RemoteProtocolError("empty reply")

    client = httpx.Client(transport=httpx.MockTransport(handler))

    with caplog.at_level(logging.WARNING):
        items = ThreatHunterSitemapCollector(client=client).collect(limit=5)

    assert len(items) == 1
    assert items[0].collection.source_platform == "threathunter"
    assert items[0].collection.source_url_masked.startswith(
        "threathunter.cn/sitemap.xml/<"
    )
    assert "仅保留来源与合规元数据" in items[0].content
    assert "fallback threathunter sitemap metadata" in caplog.text


def test_threathunter_robots_http_failure_returns_metadata_fallback(
    caplog: pytest.LogCaptureFixture,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.RemoteProtocolError("empty reply")

    client = httpx.Client(transport=httpx.MockTransport(handler))

    with caplog.at_level(logging.WARNING):
        items = ThreatHunterSitemapCollector(client=client).collect(limit=5)

    assert len(items) == 1
    assert items[0].collection.source_platform == "threathunter"
    assert items[0].is_fallback is True
    assert "robots.txt fetch failed" in items[0].collection.compliance_ref
    assert "fallback threathunter robots metadata" in caplog.text


def test_urlhaus_collects_text_feed_as_masked_intel_sentence() -> None:
    client = _client(
        {
            "https://urlhaus.abuse.ch/robots.txt": _robots(),
            "https://urlhaus.abuse.ch/downloads/text/": """
                # urlhaus malware urls
                https://bad.example/payload.exe
                https://evil.example/dropper
            """,
        }
    )

    items = UrlhausCollector(client=client).collect(limit=1)

    assert len(items) == 1
    assert items[0].collection.source_platform == "urlhaus"
    assert items[0].collection.collector_method == "osint_feed"
    assert items[0].collection.source_url_masked.startswith("urlhaus/malicious-url/<")
    assert "bad.example" not in items[0].collection.source_url_masked
    assert items[0].content == "采集到恶意 URL：****"


def test_telegram_export_collects_authorized_messages(tmp_path: Path) -> None:
    export_path = tmp_path / "result.json"
    export_path.write_text(
        json.dumps(
            {
                "name": "授权测试群",
                "type": "public_supergroup",
                "messages": [
                    {
                        "id": 1,
                        "type": "message",
                        "date": "2026-06-02T08:30:00",
                        "text": "群里说加微信 wx_test_2026 领首单体验",
                    },
                    {
                        "id": 2,
                        "type": "service",
                        "date": "2026-06-02T08:31:00",
                        "text": "user joined",
                    },
                ],
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    items = TelegramExportCollector(export_path=export_path).collect(limit=5)

    assert len(items) == 1
    assert items[0].collection.source_platform == "telegram_export"
    assert items[0].collection.collector_method == "telegram_desktop_export"
    assert items[0].collection.source_url_masked.startswith("telegram/export/<")
    assert "wx_test_2026" not in items[0].content
    assert "****" in items[0].content
    assert "授权导出" in items[0].collection.compliance_ref


def test_telegram_export_keeps_the_address_hidden_under_the_words(tmp_path: Path) -> None:
    export_path = tmp_path / "result.json"
    text = [
        "日结刷单，",
        {"type": "text_link", "text": "点这里领取", "href": "https://evil-88.com/pay"},
        {"type": "text_link", "text": "https://demo.example/a", "href": "https://demo.example/a"},
    ]
    export_path.write_text(json.dumps({"messages": [{"id": 1, "type": "message", "text": text}]}), encoding="utf-8")

    [item] = TelegramExportCollector(export_path=export_path).collect(limit=5)

    # 网址照样打码，但看得出这里有一个；字本身就是网址的不重复写
    assert item.content.endswith("日结刷单，点这里领取（****）****")


def test_forum_rss_collects_public_feed_items() -> None:
    client = _client(
        {
            "https://forum.example.com/robots.txt": _robots(),
            "https://forum.example.com/rss.xml": """
                <rss><channel>
                  <item>
                    <title>日结任务讨论</title>
                    <link>https://forum.example.com/t/123</link>
                    <pubDate>Tue, 02 Jun 2026 09:00:00 GMT</pubDate>
                    <description>有人发布首单体验和加群返佣。</description>
                  </item>
                </channel></rss>
            """,
        }
    )

    items = ForumRssCollector(
        feed_url="https://forum.example.com/rss.xml",
        client=client,
    ).collect(limit=5)

    assert len(items) == 1
    assert items[0].collection.source_platform == "forum_rss"
    assert items[0].collection.collector_method == "rss"
    assert "日结任务讨论" in items[0].content
    assert items[0].collection.source_url_masked.startswith("forum.example.com/t/<")


def test_x_api_collector_skips_without_token() -> None:
    assert XApiCollector(query="刷单").collect(limit=5) == []


def test_x_api_collector_collects_recent_search_results() -> None:
    seen_headers: list[str | None] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_headers.append(request.headers.get("authorization"))
        return httpx.Response(
            200,
            json={
                "data": [
                    {
                        "id": "tweet-1",
                        "text": "DY 日结刷单 加微信 wx_test_2026",
                        "created_at": "2026-06-02T09:30:00.000Z",
                    }
                ]
            },
            request=request,
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))

    items = XApiCollector(
        query="刷单",
        bearer_token="token-123",
        client=client,
    ).collect(limit=5)

    assert seen_headers == ["Bearer token-123"]
    assert len(items) == 1
    assert items[0].collection.source_platform == "x_api"
    assert "wx_test_2026" not in items[0].content
    assert "****" in items[0].content


def test_api_payload_strips_collection_metadata() -> None:
    item = CollectedItem.from_source(
        content="公开样例",
        source_platform="urlhaus",
        source_url="https://urlhaus.abuse.ch/downloads/text/",
        collector_method="osint_feed",
        compliance_ref="robots.txt fetched 2026-06-01T10:00:00 允许 /downloads/text/; License: public",
        license_note="测试",
        collected_at=datetime(2026, 6, 1, 10, 0, tzinfo=timezone.utc),
    )

    payload = item.api_payload()

    assert payload == {
        "content": "公开样例",
        "sourceType": "desensitized",
        "createdAt": "2026-06-01T10:00:00Z",
    }
    assert "_collection" not in payload


def test_cert_index_collects_notice_items() -> None:
    client = _client(
        {
            "https://www.cert.org.cn/robots.txt": _robots(),
            "https://www.cert.org.cn/publish/main/index.html": """
                <html><body>
                  <ul>
                    <li><span>2026-06-01</span><a href="/publish/main/1.html" target="_blank">关于路由器DNS异常跳转风险的提示</a></li>
                    <li><span>2026-05-31</span><a href="/publish/main/2.html" target="_blank">关于Apache组件远程代码执行漏洞的安全公告</a></li>
                  </ul>
                </body></html>
            """,
        }
    )

    items = CertIndexCollector(client=client).collect(limit=2)

    assert [item.collection.source_platform for item in items] == ["cert", "cert"]
    assert "关于路由器DNS异常跳转风险的提示" in items[0].content
    assert items[0].collection.source_url_masked.startswith("cert.org.cn/publish/main/<")


def test_cert_index_filters_navigation_and_collects_only_notices() -> None:
    client = _client(
        {
            "https://www.cert.org.cn/robots.txt": _robots(),
            "https://www.cert.org.cn/publish/main/index.html": """
                <html><body>
                  <div class="top"><a href="/publish/main/39/index.html">网站地图</a><a href="/publish/english/index.html">English</a></div>
                  <ul class="waring_con">
                    <li><span>2026-06-01</span><a href="/publish/main/44/index.html">[安全报告/周报]</a><a href="/publish/main/44/2026/a.html" target="_blank">网络安全信息与动态周报-2026年第21期</a></li>
                    <li><span>2026-05-22</span><a href="/publish/main/10/2026/b.html" target="_blank">关于黑产团伙批量搭建高仿真钓鱼网站的风险提示</a></li>
                  </ul>
                </body></html>
            """,
        }
    )

    items = CertIndexCollector(client=client).collect(limit=5)

    assert [item.content for item in items] == [
        "2026-06-01 [安全报告/周报] 网络安全信息与动态周报-2026年第21期",
        "2026-05-22 关于黑产团伙批量搭建高仿真钓鱼网站的风险提示",
    ]


def test_robots_disallow_raises_compliance_violation() -> None:
    client = _client(
        {
            "https://urlhaus.abuse.ch/robots.txt": _robots(allow=False),
            "https://urlhaus.abuse.ch/downloads/text/": "https://bad.example/a",
        }
    )

    with pytest.raises(ComplianceViolation):
        UrlhausCollector(client=client).collect(limit=1)


def test_html_parse_failure_skips_item_and_logs_warning(caplog: pytest.LogCaptureFixture) -> None:
    client = _client(
        {
            "https://www.threathunter.cn/robots.txt": _robots(),
            "https://www.threathunter.cn/sitemap.xml": """
                <urlset>
                  <url><loc>https://www.threathunter.cn/blog/broken</loc><lastmod>2026-06-01</lastmod></url>
                </urlset>
            """,
            "https://www.threathunter.cn/blog/broken": "<html><body><script>only script</script></body></html>",
        }
    )

    with caplog.at_level(logging.WARNING):
        items = ThreatHunterSitemapCollector(client=client).collect(limit=1)

    assert items == []
    assert "skip threathunter item" in caplog.text


def test_snapshot_writer_masks_pii_before_disk(tmp_path: Path) -> None:
    item = CollectedItem.from_source(
        content="请联系 13812345678 或访问 https://bad.example/a",
        source_platform="urlhaus",
        source_url="https://urlhaus.abuse.ch/downloads/text/",
        collector_method="osint_feed",
        compliance_ref="robots.txt fetched 2026-06-01T10:00:00 允许 /downloads/text/; License: public",
        license_note="测试",
        collected_at=datetime(2026, 6, 1, 10, 0, tzinfo=timezone.utc),
    )

    index = write_snapshot([item], output_root=tmp_path, snapshot_date="2026-06-01")

    payload = json.loads((tmp_path / "2026-06-01" / index["items"][0]["file"]).read_text())
    assert "13812345678" not in payload["content"]
    assert "bad.example" not in payload["content"]
    assert "****" in payload["content"]
    assert payload["_collection"]["sourceUrlMasked"].startswith(
        "urlhaus/malicious-url/<"
    )
    assert "urlhaus.abuse.ch" not in payload["_collection"]["sourceUrlMasked"]


def test_duplicate_url_dedupes_within_same_day() -> None:
    collected_at = datetime(2026, 6, 1, 10, 0, tzinfo=timezone.utc)
    first = CollectedItem.from_source(
        content="A",
        source_platform="cert",
        source_url="https://www.cert.org.cn/publish/main/1.html",
        collector_method="html_index",
        compliance_ref="ref",
        license_note="note",
        collected_at=collected_at,
    )
    second = CollectedItem.from_source(
        content="B",
        source_platform="cert",
        source_url="https://www.cert.org.cn/publish/main/1.html",
        collector_method="html_index",
        compliance_ref="ref",
        license_note="note",
        collected_at=collected_at,
    )

    assert dedupe_items([first, second]) == [first]


def test_parse_args_rejects_non_positive_limit() -> None:
    with pytest.raises(SystemExit):
        parse_args(["--limit", "-1"])


def test_post_to_api_sends_contract_payload_without_collection() -> None:
    sent_payloads: list[object] = []

    def handler(request: httpx.Request) -> httpx.Response:
        sent_payloads.append(json.loads(request.content))
        return httpx.Response(200, json={"ok": True}, request=request)

    item = CollectedItem.from_source(
        content="公开样例",
        source_platform="urlhaus",
        source_url="https://bad.example/a",
        collector_method="osint_feed",
        compliance_ref="ref",
        license_note="note",
        collected_at=datetime(2026, 6, 1, 10, 0, tzinfo=timezone.utc),
    )
    client = httpx.Client(transport=httpx.MockTransport(handler))

    post_to_api([item], "http://api.local", client=client)

    assert sent_payloads == [
        [
            {
                "content": "公开样例",
                "sourceType": "desensitized",
                "createdAt": "2026-06-01T10:00:00Z",
            }
        ]
    ]


def test_write_snapshot_empty_run(tmp_path: Path) -> None:
    index = write_snapshot([], output_root=tmp_path, snapshot_date="2026-06-01")

    assert index["status"] == "empty_run"
    assert index["itemCount"] == 0
    assert index["fallbackCount"] == 0
    assert (tmp_path / "2026-06-01" / "_index.json").exists()


def test_collect_items_marks_fallback_status(monkeypatch: pytest.MonkeyPatch) -> None:
    fallback = CollectedItem.from_source(
        content="fallback",
        source_platform="threathunter",
        source_url="https://www.threathunter.cn/sitemap.xml",
        collector_method="sitemap",
        compliance_ref="ref",
        license_note="note",
        collected_at=datetime(2026, 6, 1, 10, 0, tzinfo=timezone.utc),
        is_fallback=True,
    )

    class FallbackCollector:
        def collect(self, limit: int) -> list[CollectedItem]:
            return [fallback]

    monkeypatch.setitem(
        __import__("scripts.collect").collect.SOURCE_FACTORIES,
        "threathunter",
        FallbackCollector,
    )

    items, statuses = collect_items(["threathunter"], limit=5)

    assert items == [fallback]
    assert statuses == {"threathunter": "ok_fallback"}


def test_build_authorized_collectors_from_config(tmp_path: Path) -> None:
    export_path = tmp_path / "telegram.json"
    export_path.write_text('{"messages":[]}', encoding="utf-8")
    config_path = tmp_path / "sources.json"
    config_path.write_text(
        json.dumps(
            {
                "sources": [
                    {"type": "telegram_export", "path": str(export_path)},
                    {"type": "forum_rss", "url": "https://forum.example.com/rss.xml"},
                    {"type": "x_api", "query": "刷单 OR 日结"},
                ]
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    collectors = build_authorized_collectors(config_path)

    assert [collector.name for collector in collectors] == [
        "telegram_export",
        "forum_rss",
        "x_api",
    ]


def test_collect_cli_accepts_authorized_source_names() -> None:
    args = parse_args(
        ["--sources", "telegram_export", "--source-config", "sources.json"]
    )
    assert args.sources == "telegram_export"
    assert args.source_config == "sources.json"


def test_collect_authorized_items_marks_missing_x_token_skipped(tmp_path: Path) -> None:
    config_path = tmp_path / "sources.json"
    config_path.write_text(
        json.dumps({"sources": [{"type": "x_api", "query": "刷单"}]}, ensure_ascii=False),
        encoding="utf-8",
    )

    items, statuses = collect_authorized_items("x_api", config_path, limit=5)

    assert items == []
    assert statuses == {"x_api": "skipped"}


def test_collect_authorized_items_marks_missing_config_skipped(tmp_path: Path) -> None:
    missing_config = tmp_path / "missing-sources.json"

    items, statuses = collect_authorized_items("telegram_export", missing_config, limit=5)

    assert items == []
    assert statuses == {"telegram_export": "skipped"}


def test_collect_authorized_items_marks_missing_telegram_export_skipped(
    tmp_path: Path,
) -> None:
    config_path = tmp_path / "sources.json"
    config_path.write_text(
        json.dumps(
            {
                "sources": [
                    {
                        "type": "telegram_export",
                        "path": str(tmp_path / "missing-result.json"),
                    }
                ]
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    items, statuses = collect_authorized_items("telegram_export", config_path, limit=5)

    assert items == []
    assert statuses == {"telegram_export": "skipped"}


def test_collect_main_marks_missing_source_config_skipped(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured: dict[str, object] = {}

    def fake_write_snapshot(
        items: list[CollectedItem],
        *,
        source_status: dict[str, str] | None = None,
        duration_ms: int = 0,
        **kwargs: object,
    ) -> dict[str, object]:
        captured["items"] = items
        captured["source_status"] = source_status
        return {
            "status": "empty_run",
            "itemCount": 0,
            "fallbackCount": 0,
            "sources": source_status or {},
            "durationMs": duration_ms,
            "items": [],
        }

    monkeypatch.setattr(collect_script, "write_snapshot", fake_write_snapshot)

    assert main(["--sources", "telegram_export", "--limit", "5"]) == 0
    assert captured["items"] == []
    assert captured["source_status"] == {"telegram_export": "skipped"}


def test_collect_authorized_items_marks_missing_config_field_skipped(
    tmp_path: Path,
) -> None:
    config_path = tmp_path / "sources.json"
    config_path.write_text(
        json.dumps({"sources": [{"type": "telegram_export"}]}, ensure_ascii=False),
        encoding="utf-8",
    )

    items, statuses = collect_authorized_items("telegram_export", config_path, limit=5)

    assert items == []
    assert statuses == {"telegram_export": "skipped"}


def test_collect_authorized_items_marks_forum_robots_block_skipped(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    config_path = tmp_path / "sources.json"
    config_path.write_text(
        json.dumps(
            {"sources": [{"type": "forum_rss", "url": "https://forum.example.com/rss.xml"}]},
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    client = _client(
        {
            "https://forum.example.com/robots.txt": _robots(allow=False),
            "https://forum.example.com/rss.xml": "<rss><channel></channel></rss>",
        }
    )
    monkeypatch.setattr(
        collect_script,
        "build_authorized_collectors",
        lambda _path: [
            ForumRssCollector(
                feed_url="https://forum.example.com/rss.xml",
                client=client,
            )
        ],
    )

    items, statuses = collect_authorized_items("forum_rss", config_path, limit=5)

    assert items == []
    assert statuses == {"forum_rss": "skipped"}


def test_collect_authorized_items_marks_malformed_forum_rss_parse_error(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    config_path = tmp_path / "sources.json"
    config_path.write_text(
        json.dumps(
            {"sources": [{"type": "forum_rss", "url": "https://forum.example.com/rss.xml"}]},
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    client = _client(
        {
            "https://forum.example.com/robots.txt": _robots(),
            "https://forum.example.com/rss.xml": "<rss><channel><item>",
        }
    )
    monkeypatch.setattr(
        collect_script,
        "build_authorized_collectors",
        lambda _path: [
            ForumRssCollector(
                feed_url="https://forum.example.com/rss.xml",
                client=client,
            )
        ],
    )

    items, statuses = collect_authorized_items("forum_rss", config_path, limit=5)

    assert items == []
    assert statuses == {"forum_rss": "parse_error"}


def test_collect_authorized_items_marks_malformed_source_config_skipped(
    tmp_path: Path,
) -> None:
    config_path = tmp_path / "sources.json"
    config_path.write_text('{"sources": [', encoding="utf-8")

    items, statuses = collect_authorized_items("forum_rss", config_path, limit=5)

    assert items == []
    assert statuses == {"forum_rss": "skipped"}


def test_collect_authorized_items_marks_unknown_source_type_skipped(
    tmp_path: Path,
) -> None:
    config_path = tmp_path / "sources.json"
    config_path.write_text(
        json.dumps({"sources": [{"type": "weibo_scrape"}]}, ensure_ascii=False),
        encoding="utf-8",
    )

    items, statuses = collect_authorized_items("forum_rss", config_path, limit=5)

    assert items == []
    assert statuses == {"forum_rss": "skipped"}
