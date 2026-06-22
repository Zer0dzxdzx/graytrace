from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

import backend.api.collectors as collectors_api
from backend.main import app


client = TestClient(app)


def test_list_sources_returns_three_authorized_and_three_osint() -> None:
    response = client.get("/api/collectors/sources")

    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert len(body["data"]["authorized"]) == 3
    assert len(body["data"]["publicOsint"]) == 3


def test_list_sources_authorized_categories_cover_im_social_forum() -> None:
    response = client.get("/api/collectors/sources")

    assert response.status_code == 200
    authorized = response.json()["data"]["authorized"]
    categories = {source["category"] for source in authorized}
    assert categories >= {"im", "social", "forum"}


def test_list_runs_includes_2026_06_01() -> None:
    response = client.get("/api/collectors/runs")

    assert response.status_code == 200
    runs = response.json()["data"]["runs"]
    run = next(item for item in runs if item["date"] == "2026-06-01")
    assert run["itemCount"] == 11
    assert run["fallbackCount"] == 1
    assert run["sources"] == {
        "threathunter": "ok_fallback",
        "urlhaus": "ok",
        "cert": "ok",
    }


def test_get_run_returns_items() -> None:
    response = client.get("/api/collectors/runs/2026-06-01")

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["date"] == "2026-06-01"
    assert len(data["items"]) == 11
    assert data["items"][0]["collection"]["sourcePlatform"] == "threathunter"
    assert data["items"][0]["collection"]["sourceUrlMasked"].startswith(
        "threathunter.cn/sitemap.xml/"
    )


def test_get_run_masks_sensitive_content_before_returning_items(
    tmp_path: Path,
    monkeypatch,
) -> None:
    run_dir = tmp_path / "2026-06-07"
    run_dir.mkdir(parents=True)
    (run_dir / "item.json").write_text(
        json.dumps(
            {
                "id": "intel-sensitive",
                "content": (
                    "先联系 13812345678 领资料，再加 wx_live076 做登记。"
                    "账号 seller_live076 备用链接 https://promo-risk.example/join76。"
                ),
                "sourceType": "desensitized",
                "createdAt": "2026-06-07T00:00:00Z",
                "_collection": {
                    "sourcePlatform": "forum_rss",
                    "sourceUrlMasked": "forum.example/feed/<masked>",
                    "collectedAt": "2026-06-07T00:00:00Z",
                    "collectorMethod": "test",
                    "complianceRef": "test",
                    "licenseNote": "已脱敏电话号码与 wx_ 中段",
                },
            }
        ),
        encoding="utf-8",
    )
    (run_dir / "_index.json").write_text(
        json.dumps(
            {
                "date": "2026-06-07",
                "generatedAt": "2026-06-07T00:00:00Z",
                "itemCount": 1,
                "fallbackCount": 0,
                "sources": {"forum_rss": "ok"},
                "items": [{"file": "item.json"}],
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(collectors_api, "COLLECTED_ROOT", tmp_path)

    response = client.get("/api/collectors/runs/2026-06-07")

    assert response.status_code == 200
    content = response.json()["data"]["items"][0]["content"]
    assert "13812345678" not in content
    assert "wx_live076" not in content
    assert "seller_live076" not in content
    assert "promo-risk.example" not in content
    assert "****" in content


def test_get_run_rejects_path_traversal() -> None:
    response = client.get("/api/collectors/runs/..%2Fetc")

    assert response.status_code == 422


def test_get_run_missing_date_returns_404() -> None:
    response = client.get("/api/collectors/runs/2099-01-01")

    assert response.status_code == 404


def test_get_run_rejects_index_item_file_outside_run_dir(
    tmp_path: Path,
    monkeypatch,
) -> None:
    run_dir = tmp_path / "2026-06-01"
    run_dir.mkdir(parents=True)
    (tmp_path / "outside.json").write_text(
        json.dumps(
            {
                "id": "outside",
                "content": "should not be read",
                "sourceType": "desensitized",
                "createdAt": "2026-06-01T00:00:00Z",
                "_collection": {
                    "sourcePlatform": "x",
                    "sourceUrlMasked": "x",
                    "collectedAt": "2026-06-01T00:00:00Z",
                    "collectorMethod": "test",
                    "complianceRef": "test",
                    "licenseNote": "test",
                },
            }
        ),
        encoding="utf-8",
    )
    (run_dir / "_index.json").write_text(
        json.dumps(
            {
                "date": "2026-06-01",
                "generatedAt": "2026-06-01T00:00:00Z",
                "itemCount": 1,
                "fallbackCount": 0,
                "sources": {},
                "items": [{"file": "../outside.json"}],
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(collectors_api, "COLLECTED_ROOT", tmp_path)

    response = client.get("/api/collectors/runs/2026-06-01")

    assert response.status_code == 422
