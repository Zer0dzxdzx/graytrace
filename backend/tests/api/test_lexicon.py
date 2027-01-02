from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.lexicon import candidates
from backend.main import app

REVIEW_HEADERS = {
    "Host": "localhost",
    "Origin": "http://localhost:5173",
    "X-GrayTrace-Local-Review": "1",
}


@pytest.fixture
def lexicon_paths(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> dict[str, Path]:
    pending = tmp_path / "_pending.json"
    version = tmp_path / "_version.json"
    main = tmp_path / "jargon_v0.json"
    main.write_text(
        json.dumps(
            [
                {"word": "进群", "aliases": ["拉群"]},
                {"word": "纯C源"},
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(candidates, "PENDING_PATH", pending)
    monkeypatch.setattr(candidates, "VERSION_PATH", version)
    monkeypatch.setattr(candidates, "MAIN_LEXICON_PATH", main)
    monkeypatch.delenv("LEXICON_REVIEW_TOKEN", raising=False)
    return {"pending": pending, "version": version, "main": main}


def test_stats_endpoint(lexicon_paths: dict[str, Path]) -> None:
    lexicon_paths["version"].write_text(
        json.dumps({"version": "v2"}),
        encoding="utf-8",
    )
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "专人带",
                    "frequency": 3,
                    "source_intels": ["intel-1"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                },
                {
                    "slang": "资料群",
                    "frequency": 2,
                    "source_intels": ["intel-2"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                },
                {
                    "slang": "完整步骤",
                    "frequency": 4,
                    "source_intels": ["intel-3"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                },
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    client = TestClient(app)
    response = client.get("/api/lexicon/stats")

    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["data"]["mainLexiconSize"] == 2
    assert body["data"]["pendingCount"] == 3
    assert body["data"]["lexiconVersion"] == "v2"


def test_pending_endpoint_descending_by_frequency(
    lexicon_paths: dict[str, Path],
) -> None:
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "资料群",
                    "frequency": 2,
                    "source_intels": ["intel-2"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                },
                {
                    "slang": "完整步骤",
                    "frequency": 4,
                    "source_intels": ["intel-3"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                },
                {
                    "slang": "专人带",
                    "frequency": 3,
                    "source_intels": ["intel-1"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                },
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    client = TestClient(app)
    response = client.get("/api/lexicon/pending")

    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    slangs = [item["slang"] for item in body["data"]]
    assert slangs == ["完整步骤", "专人带", "资料群"]


@pytest.mark.parametrize(("shared", "kept"), [("1", ["加 wx_****abc 进资料群"]), ("0", [])])
def test_pending_endpoint_shows_sentences_only_to_one_team(
    lexicon_paths: dict[str, Path],
    monkeypatch: pytest.MonkeyPatch,
    shared: str,
    kept: list[str],
) -> None:
    """词库页大家都能看。案件按访客分开时，别人的原话不能从这里露出去。"""
    monkeypatch.setenv("P2I_SHARED_CASES", "1")
    candidates.register_candidate("资料群", "加 wx_****abc 进资料群", "intel-1")

    monkeypatch.setenv("P2I_SHARED_CASES", shared)
    [item] = TestClient(app).get("/api/lexicon/pending").json()["data"]

    assert (item["slang"], item["frequency"]) == ("资料群", 1)
    assert item["contexts"] == kept


def test_endpoints_when_pending_missing(lexicon_paths: dict[str, Path]) -> None:
    client = TestClient(app)

    stats = client.get("/api/lexicon/stats").json()
    assert stats["ok"] is True
    assert stats["data"]["pendingCount"] == 0
    assert stats["data"]["lexiconVersion"] == "v0"

    pending = client.get("/api/lexicon/pending").json()
    assert pending["ok"] is True
    assert pending["data"] == []


def test_main_terms_endpoint(lexicon_paths: dict[str, Path]) -> None:
    client = TestClient(app)

    response = client.get("/api/lexicon/main-terms")

    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["data"] == [
        {"word": "进群", "aliases": ["拉群"]},
        {"word": "纯C源", "aliases": []},
    ]


def test_accept_candidate_endpoint_updates_lexicon(
    lexicon_paths: dict[str, Path],
) -> None:
    lexicon_paths["version"].write_text(
        json.dumps({"version": "v1"}),
        encoding="utf-8",
    )
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "资料群",
                    "frequency": 2,
                    "source_intels": ["intel-1"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    client = TestClient(app)

    response = client.post(
        "/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/accept",
        headers=REVIEW_HEADERS,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["data"]["action"] == "accepted"
    assert body["data"]["lexiconVersion"] == "v2"
    assert json.loads(lexicon_paths["pending"].read_text(encoding="utf-8")) == []
    main = json.loads(lexicon_paths["main"].read_text(encoding="utf-8"))
    assert {"word": "资料群", "aliases": [], "confirmed": ["资料群"]} in main


def test_accept_candidate_endpoint_supports_slash_in_slang(
    lexicon_paths: dict[str, Path],
) -> None:
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "A/B包",
                    "frequency": 2,
                    "source_intels": ["intel-1"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    client = TestClient(app)

    response = client.post(
        "/api/lexicon/pending/A%2FB%E5%8C%85/accept",
        headers=REVIEW_HEADERS,
    )

    assert response.status_code == 200
    main = json.loads(lexicon_paths["main"].read_text(encoding="utf-8"))
    assert {"word": "A/B包", "aliases": [], "confirmed": ["A/B包"]} in main


def test_merge_candidate_endpoint_updates_alias(
    lexicon_paths: dict[str, Path],
) -> None:
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "资料群",
                    "frequency": 2,
                    "source_intels": ["intel-1"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    client = TestClient(app)

    response = client.post(
        "/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/merge",
        headers=REVIEW_HEADERS,
        json={"targetWord": "进群"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["data"]["action"] == "merged"
    main = json.loads(lexicon_paths["main"].read_text(encoding="utf-8"))
    entry = next(item for item in main if item["word"] == "进群")
    assert entry["aliases"] == ["拉群", "资料群"]


def test_reject_candidate_endpoint_writes_rejected_log(
    lexicon_paths: dict[str, Path],
) -> None:
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "资料群",
                    "frequency": 2,
                    "source_intels": ["intel-1"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    client = TestClient(app)

    response = client.post(
        "/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/reject",
        headers=REVIEW_HEADERS,
        json={"reason": "误报"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["data"]["action"] == "rejected"
    assert json.loads(lexicon_paths["pending"].read_text(encoding="utf-8")) == []
    rejected = lexicon_paths["pending"].with_name("_rejected.json")
    rejected_payload = json.loads(rejected.read_text(encoding="utf-8"))
    assert rejected_payload[0]["reason"] == "误报"


def test_review_endpoint_returns_404_for_missing_candidate(
    lexicon_paths: dict[str, Path],
) -> None:
    client = TestClient(app)

    response = client.post(
        "/api/lexicon/pending/%E4%B8%8D%E5%AD%98%E5%9C%A8/accept",
        headers=REVIEW_HEADERS,
    )

    assert response.status_code == 404
    assert response.json()["detail"] == "候选区里没有这个词，可能已经处理过"


def test_review_endpoint_rejects_non_local_write_clients(
    lexicon_paths: dict[str, Path],
) -> None:
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "资料群",
                    "frequency": 2,
                    "source_intels": ["intel-1"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    client = TestClient(app, client=("203.0.113.7", 50000))

    response = client.post("/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/accept")

    assert response.status_code == 403
    assert response.json()["detail"] == "没设审核口令时，只能在运行后端的电脑上审词"
    pending = json.loads(lexicon_paths["pending"].read_text(encoding="utf-8"))
    assert [item["slang"] for item in pending] == ["资料群"]


def test_review_endpoint_requires_local_review_header(
    lexicon_paths: dict[str, Path],
) -> None:
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "资料群",
                    "frequency": 2,
                    "source_intels": ["intel-1"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    client = TestClient(app, client=("127.0.0.1", 50000))

    response = client.post(
        "/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/accept",
        headers={
            "Host": "localhost",
            "Origin": "http://localhost:5173",
        },
    )

    assert response.status_code == 403
    assert response.json()["detail"] == "这个请求不是词库页面发来的"
    pending = json.loads(lexicon_paths["pending"].read_text(encoding="utf-8"))
    assert [item["slang"] for item in pending] == ["资料群"]


def test_review_endpoint_requires_browser_origin_from_local_page(
    lexicon_paths: dict[str, Path],
) -> None:
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "资料群",
                    "frequency": 2,
                    "source_intels": ["intel-1"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    client = TestClient(app, client=("127.0.0.1", 50000))

    response = client.post(
        "/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/accept",
        headers={
            "Host": "localhost",
            "X-GrayTrace-Local-Review": "1",
        },
    )

    assert response.status_code == 403
    assert response.json()["detail"] == "这个请求不是从网页发来的"
    pending = json.loads(lexicon_paths["pending"].read_text(encoding="utf-8"))
    assert [item["slang"] for item in pending] == ["资料群"]


def test_review_endpoint_rejects_forwarded_proxy_headers(
    lexicon_paths: dict[str, Path],
) -> None:
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "资料群",
                    "frequency": 2,
                    "source_intels": ["intel-1"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    client = TestClient(app, client=("127.0.0.1", 50000))

    response = client.post(
        "/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/accept",
        headers={**REVIEW_HEADERS, "X-Forwarded-Host": "review.example.com"},
    )

    assert response.status_code == 403
    assert response.json()["detail"] == "没设审核口令时，不能隔着代理审词"
    pending = json.loads(lexicon_paths["pending"].read_text(encoding="utf-8"))
    assert [item["slang"] for item in pending] == ["资料群"]


def test_review_endpoint_rejects_cross_site_origin_from_local_browser(
    lexicon_paths: dict[str, Path],
) -> None:
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "资料群",
                    "frequency": 2,
                    "source_intels": ["intel-1"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    client = TestClient(app, client=("127.0.0.1", 50000))

    response = client.post(
        "/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/accept",
        headers={**REVIEW_HEADERS, "Origin": "http://evil.example"},
    )

    assert response.status_code == 403
    assert response.json()["detail"] == "没设审核口令时，要用 localhost 的地址打开页面才能审词"
    pending = json.loads(lexicon_paths["pending"].read_text(encoding="utf-8"))
    assert [item["slang"] for item in pending] == ["资料群"]


def test_review_endpoint_accepts_server_review_token_for_remote_client(
    lexicon_paths: dict[str, Path],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("LEXICON_REVIEW_TOKEN", "server-secret")
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "资料群",
                    "frequency": 2,
                    "source_intels": ["intel-1"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    client = TestClient(app, client=("203.0.113.7", 50000))

    response = client.post(
        "/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/accept",
        headers={"Authorization": "Bearer server-secret"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["data"]["action"] == "accepted"
    assert json.loads(lexicon_paths["pending"].read_text(encoding="utf-8")) == []


def test_review_endpoint_rejects_missing_server_review_token(
    lexicon_paths: dict[str, Path],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("LEXICON_REVIEW_TOKEN", "server-secret")
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "资料群",
                    "frequency": 2,
                    "source_intels": ["intel-1"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    client = TestClient(app, client=("203.0.113.7", 50000))

    response = client.post("/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/accept")

    assert response.status_code == 403
    assert response.json()["detail"] == "审核口令没填，或者不对"
    pending = json.loads(lexicon_paths["pending"].read_text(encoding="utf-8"))
    assert [item["slang"] for item in pending] == ["资料群"]


def test_review_endpoint_rejects_wrong_server_review_token(
    lexicon_paths: dict[str, Path],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("LEXICON_REVIEW_TOKEN", "server-secret")
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "资料群",
                    "frequency": 2,
                    "source_intels": ["intel-1"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    client = TestClient(app, client=("203.0.113.7", 50000))

    response = client.post(
        "/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/accept",
        headers={"Authorization": "Bearer wrong-secret"},
    )

    assert response.status_code == 403
    assert response.json()["detail"] == "审核口令没填，或者不对"
    pending = json.loads(lexicon_paths["pending"].read_text(encoding="utf-8"))
    assert [item["slang"] for item in pending] == ["资料群"]


def test_review_endpoint_requires_server_token_even_for_local_review_header(
    lexicon_paths: dict[str, Path],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("LEXICON_REVIEW_TOKEN", "server-secret")
    lexicon_paths["pending"].write_text(
        json.dumps(
            [
                {
                    "slang": "资料群",
                    "frequency": 2,
                    "source_intels": ["intel-1"],
                    "contexts": ["..."],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    client = TestClient(app, client=("127.0.0.1", 50000))

    response = client.post(
        "/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/accept",
        headers=REVIEW_HEADERS,
    )

    assert response.status_code == 403
    assert response.json()["detail"] == "审核口令没填，或者不对"
    pending = json.loads(lexicon_paths["pending"].read_text(encoding="utf-8"))
    assert [item["slang"] for item in pending] == ["资料群"]
