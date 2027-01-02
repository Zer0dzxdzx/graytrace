from __future__ import annotations

import os
from collections.abc import Awaitable, Callable
from functools import lru_cache
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.routing import APIRoute

from backend.api.visitor import visitor_owner
from backend.cases.errors import CaseError
from backend.cases.models import (
    AnalysisCase,
    CaseCreateRequest,
    CaseDeleted,
    CaseListResponse,
    CaseProgress,
    CaseRenameRequest,
    DecisionRequest,
)
from backend.cases.repository import DEFAULT_TTL_DAYS, CaseRepository
from backend.cases.snapshot import MAX_SNAPSHOT_BYTES
from contracts.errors import OkResponse

PROJECT_ROOT = Path(__file__).resolve().parents[2]
CASE_DATA_DIR = PROJECT_ROOT / "data" / "cases"
DEFAULT_CASE_DB_PATH = CASE_DATA_DIR / "p2i_cases.sqlite3"
# 有的客户端把中文写成 \uXXXX，同样的内容会大一倍，所以放宽一些；真正的上限存的时候再查
MAX_BODY_BYTES = 3 * MAX_SNAPSHOT_BYTES


def _db_path_from_env() -> Path:
    raw_path = Path(os.environ.get("P2I_CASE_DB_PATH", DEFAULT_CASE_DB_PATH))
    resolved = raw_path.expanduser().resolve()
    allowed_root = CASE_DATA_DIR.resolve()
    if resolved != allowed_root and allowed_root not in resolved.parents:
        raise RuntimeError("P2I_CASE_DB_PATH must stay under data/cases")
    return resolved


def _ttl_days_from_env() -> int:
    raw_days = os.environ.get("P2I_CASE_TTL_DAYS", str(DEFAULT_TTL_DAYS))
    if not raw_days.isdecimal():
        raise RuntimeError("P2I_CASE_TTL_DAYS must be 0 or a positive integer")
    return int(raw_days)


# 同一个库只开一份，它记着上次全库清理的时间
_open_repository = lru_cache(CaseRepository)


def get_case_repository() -> CaseRepository:
    return _open_repository(_db_path_from_env(), _ttl_days_from_env())


class CaseRoute(APIRoute):
    """太大的请求不读就拒绝；案件里的错误统一换成状态码和一句话。"""

    def get_route_handler(self) -> Callable[[Request], Awaitable[Response]]:
        handler = super().get_route_handler()

        async def handle(request: Request) -> Response:
            length = request.headers.get("content-length", "")
            if length.isdecimal() and int(length) > MAX_BODY_BYTES:
                raise HTTPException(status_code=413, detail="内容太大，请少放几条材料再分析")
            try:
                return await handler(request)
            except CaseError as exc:
                raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

        return handle


router = APIRouter(prefix="/api/cases", route_class=CaseRoute)
Owner = Annotated[str, Depends(visitor_owner)]
Repository = Annotated[CaseRepository, Depends(get_case_repository)]


@router.get("", response_model=OkResponse[CaseListResponse])
def list_cases(owner: Owner, repository: Repository) -> OkResponse[CaseListResponse]:
    items = repository.list_items(owner)
    page_size = max(min(len(items), 500), 1)
    return OkResponse(data=CaseListResponse(items=items, total=len(items), page=1, page_size=page_size))


@router.post("", response_model=OkResponse[AnalysisCase])
def create_case(payload: CaseCreateRequest, owner: Owner, repository: Repository) -> OkResponse[AnalysisCase]:
    return OkResponse(data=repository.create(owner, payload.title, payload.analysis_snapshot))


@router.get("/{case_id}", response_model=OkResponse[AnalysisCase])
def get_case(case_id: str, owner: Owner, repository: Repository) -> OkResponse[AnalysisCase]:
    return OkResponse(data=repository.get(owner, case_id))


@router.patch("/{case_id}", response_model=OkResponse[CaseProgress])
def rename_case(
    case_id: str, payload: CaseRenameRequest, owner: Owner, repository: Repository
) -> OkResponse[CaseProgress]:
    return OkResponse(data=repository.rename(owner, case_id, payload.title))


@router.delete("/{case_id}", response_model=OkResponse[CaseDeleted])
def delete_case(case_id: str, owner: Owner, repository: Repository) -> OkResponse[CaseDeleted]:
    repository.delete(owner, case_id)
    return OkResponse(data=CaseDeleted())


@router.post("/{case_id}/decisions", response_model=OkResponse[CaseProgress])
def decide(
    case_id: str, payload: DecisionRequest, owner: Owner, repository: Repository
) -> OkResponse[CaseProgress]:
    return OkResponse(data=repository.decide(owner, case_id, payload))


@router.post("/{case_id}/close", response_model=OkResponse[CaseProgress])
def close_case(case_id: str, owner: Owner, repository: Repository) -> OkResponse[CaseProgress]:
    return OkResponse(data=repository.close(owner, case_id))


@router.post("/{case_id}/reopen", response_model=OkResponse[CaseProgress])
def reopen_case(case_id: str, owner: Owner, repository: Repository) -> OkResponse[CaseProgress]:
    return OkResponse(data=repository.reopen(owner, case_id))
