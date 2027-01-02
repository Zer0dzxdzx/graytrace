"""每个浏览器只看得到自己的案件。

第一次来时发一个随机 cookie，库里只存它的哈希。没有登录，也不记录别的信息。
每次来都重新算 30 天，常来的人不会突然看不到自己的案件。
本机自己用时可以设 P2I_SHARED_CASES=1，所有人共用一份，不发 cookie。
"""

from __future__ import annotations

import hashlib
import re
import secrets

from fastapi import Request, Response

from backend.core.sharing import shared_cases

VISITOR_COOKIE = "gt_visitor"
VISITOR_MAX_AGE = 30 * 24 * 3600
SHARED_OWNER = ""
_TOKEN_RE = re.compile(r"[A-Za-z0-9_-]{43}")


def _is_https(request: Request) -> bool:
    return request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"


def visitor_owner(request: Request, response: Response) -> str:
    """返回这位访客在库里的代号。用作 FastAPI 依赖。"""
    if shared_cases():
        return SHARED_OWNER
    token = request.cookies.get(VISITOR_COOKIE, "")
    if not _TOKEN_RE.fullmatch(token):
        token = secrets.token_urlsafe(32)
    response.set_cookie(
        VISITOR_COOKIE,
        token,
        max_age=VISITOR_MAX_AGE,
        httponly=True,
        samesite="lax",
        secure=_is_https(request),
    )
    return hashlib.sha256(token.encode("ascii")).hexdigest()
