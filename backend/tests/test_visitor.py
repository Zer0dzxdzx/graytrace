"""每个浏览器只看得到自己的案件。"""

from __future__ import annotations

import inspect
import json
import sqlite3
from collections.abc import Iterator
from hashlib import sha256
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.api.cases import get_case_repository
from backend.api.visitor import VISITOR_COOKIE, VISITOR_MAX_AGE
from backend.cases import CaseRepository
from backend.main import app
from backend.tests.case_samples import create, decide, make_snapshot, read, visitor


@pytest.fixture(autouse=True)
def _own_cases_only(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("P2I_SHARED_CASES", raising=False)


@pytest.fixture
def db_path(tmp_path: Path) -> Path:
    return tmp_path / "cases.sqlite3"


@pytest.fixture
def repository(db_path: Path) -> CaseRepository:
    return CaseRepository(db_path)


@pytest.fixture
def main_client(repository: CaseRepository) -> Iterator[TestClient]:
    """整个后端，只把案件库换成临时的。"""
    app.dependency_overrides[get_case_repository] = lambda: repository
    yield TestClient(app)
    del app.dependency_overrides[get_case_repository]


def everything(db_path: Path) -> list[tuple[Any, ...]]:
    conn = sqlite3.connect(db_path)
    try:
        return [*conn.execute("SELECT * FROM cases"), *conn.execute("SELECT * FROM case_events")]
    finally:
        conn.close()


# ---------- cookie ----------


def test_first_visit_gets_a_private_cookie(repository: CaseRepository) -> None:
    client = visitor(repository)

    header = client.get("/api/cases").headers["set-cookie"]

    assert header.startswith(f"{VISITOR_COOKIE}=")
    assert {"HttpOnly", "SameSite=lax", f"Max-Age={VISITOR_MAX_AGE}", "Path=/"} <= set(header.split("; "))
    assert "Secure" not in header


def test_every_visit_starts_the_thirty_days_again(repository: CaseRepository) -> None:
    client = visitor(repository)
    first = client.get("/api/cases").headers["set-cookie"]

    assert client.get("/api/cases").headers["set-cookie"] == first
    assert f"Max-Age={VISITOR_MAX_AGE}" in first


@pytest.mark.parametrize("headers", [{"x-forwarded-proto": "https"}, None])
def test_cookie_is_secure_over_https(repository: CaseRepository, headers: dict[str, str] | None) -> None:
    client = visitor(repository)
    url = "/api/cases" if headers else "https://testserver/api/cases"

    assert "Secure" in client.get(url, headers=headers).headers["set-cookie"]


@pytest.mark.parametrize("token", ["", "short", "x" * 44, "../" + "x" * 40])
def test_made_up_cookie_is_replaced(repository: CaseRepository, token: str) -> None:
    response = visitor(repository).get("/api/cases", headers={"Cookie": f"{VISITOR_COOKIE}={token}"})

    assert response.cookies[VISITOR_COOKIE] != token


def test_only_the_hash_of_the_cookie_is_stored(repository: CaseRepository, db_path: Path) -> None:
    client = visitor(repository)
    create(client, "high")
    token = client.cookies[VISITOR_COOKIE].encode()

    stored = db_path.read_bytes()

    assert token not in stored
    assert sha256(token).hexdigest().encode() in stored


# ---------- 隔离 ----------


def test_list_shows_only_my_own_cases(repository: CaseRepository) -> None:
    mine, other = visitor(repository), visitor(repository)
    case_id = create(mine, "high")
    create(other, "high")

    assert [item["id"] for item in mine.get("/api/cases").json()["data"]["items"]] == [case_id]


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", "", None),
        ("PATCH", "", {"title": "改成我的"}),
        ("DELETE", "", None),
        ("POST", "/decisions", {"targetType": "message", "targetId": "message-1", "decision": "rejected"}),
        ("POST", "/decisions", {"targetType": "message", "targetId": "message-1", "decision": "withdrawn"}),
        ("POST", "/close", None),
        ("POST", "/reopen", None),
    ],
)
@pytest.mark.parametrize("closed", [False, True])
def test_someone_elses_case_is_404_and_stays_the_same(
    repository: CaseRepository, db_path: Path, method: str, path: str, body: dict[str, str] | None, closed: bool
) -> None:
    mine, other = visitor(repository), visitor(repository)
    case_id = create(mine, "high")
    decide(mine, case_id, "message-1", "approved")
    if closed:
        mine.post(f"/api/cases/{case_id}/close")
    saved = everything(db_path)

    response = other.request(method, f"/api/cases/{case_id}{path}", json=body)

    assert response.status_code == 404
    assert response.json() == other.request(method, f"/api/cases/no-such-case{path}", json=body).json()
    assert everything(db_path) == saved


def test_every_case_route_was_tried_above() -> None:
    """以后加了新接口，要记得也试一次别人的编号。"""
    routes = {
        (method, route.path.removeprefix("/api/cases"))
        for route in app.routes
        if route.path.startswith("/api/cases/")
        for method in route.methods
    }

    assert routes == {
        ("GET", "/{case_id}"),
        ("PATCH", "/{case_id}"),
        ("DELETE", "/{case_id}"),
        ("POST", "/{case_id}/decisions"),
        ("POST", "/{case_id}/close"),
        ("POST", "/{case_id}/reopen"),
    }


def test_every_repository_method_must_be_told_whose_case_it_is() -> None:
    methods = {
        name: method
        for name, method in inspect.getmembers(CaseRepository, inspect.isfunction)
        if not name.startswith("_")
    }

    # 清理到期的是对所有人的，不读也不返回内容
    del methods["sweep"]
    assert set(methods) == {"create", "list_items", "get", "rename", "decide", "close", "reopen", "delete"}
    for method in methods.values():
        owner = list(inspect.signature(method).parameters.values())[1]
        assert (owner.name, owner.default) == ("owner", inspect.Parameter.empty)


# ---------- 本机自己用 ----------


def test_shared_mode_has_no_cookie_and_one_common_list(
    repository: CaseRepository, monkeypatch: pytest.MonkeyPatch
) -> None:
    private_id = create(visitor(repository), "high")
    monkeypatch.setenv("P2I_SHARED_CASES", "1")
    first, second = visitor(repository), visitor(repository)

    shared_id = create(first, "high")

    response = second.get("/api/cases")
    assert "set-cookie" not in response.headers
    assert [item["id"] for item in response.json()["data"]["items"]] == [shared_id]
    assert second.get(f"/api/cases/{private_id}").status_code == 404


def test_cases_without_an_owner_are_hidden_from_visitors(
    repository: CaseRepository, monkeypatch: pytest.MonkeyPatch
) -> None:
    case_id = repository.create("", "没有主人", make_snapshot("high")).id
    client = visitor(repository)

    assert client.get("/api/cases").json()["data"]["items"] == []
    assert client.get(f"/api/cases/{case_id}").status_code == 404

    monkeypatch.setenv("P2I_SHARED_CASES", "1")
    assert read(client, case_id)["id"] == case_id


# ---------- 前端直连别的端口 ----------


def test_local_page_on_another_port_may_send_the_cookie(main_client: TestClient) -> None:
    origin = "http://localhost:5174"
    response = main_client.get("/api/cases", headers={"Origin": origin})

    assert response.headers["access-control-allow-origin"] == origin
    assert response.headers["access-control-allow-credentials"] == "true"

    preflight = {"Origin": origin, "Access-Control-Request-Method": "DELETE"}
    response = main_client.options("/api/cases/some-id", headers=preflight)
    assert response.status_code == 200
    assert "DELETE" in response.headers["access-control-allow-methods"]


@pytest.mark.parametrize(
    "origin", ["https://evil.example.com", "http://localhost.example.com", "http://localhost:5174.example.com"]
)
def test_other_sites_cannot_read_cases(main_client: TestClient, origin: str) -> None:
    response = main_client.get("/api/cases", headers={"Origin": origin})

    assert "access-control-allow-origin" not in response.headers


@pytest.mark.parametrize(
    ("url", "body"),
    [
        ("/api/cases", {"title": "半个表情 \ud83d", "analysisSnapshot": {}}),
        ("/api/cases", {"title": 13812345678, "analysisSnapshot": "加我 13812345678"}),
        ("/api/analyze/run", [{"content": "加我 13812345678", "sourceType": "没有这种"}]),
    ],
)
def test_refused_content_is_not_sent_back(main_client: TestClient, url: str, body: object) -> None:
    headers = {"Origin": "http://localhost:5174", "Content-Type": "application/json"}

    response = main_client.post(url, content=json.dumps(body), headers=headers)

    assert response.status_code == 422
    assert response.json() == {"detail": "提交的内容格式不对，请检查后再试"}
    assert response.headers["access-control-allow-origin"] == "http://localhost:5174"


def test_local_page_can_read_why_a_request_failed(main_client: TestClient) -> None:
    response = main_client.get("/api/cases/no-such-case", headers={"Origin": "http://localhost:5174"})

    assert response.json() == {"detail": "没有这个案件"}
    assert response.headers["access-control-allow-origin"] == "http://localhost:5174"
