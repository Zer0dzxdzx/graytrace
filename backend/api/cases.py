from __future__ import annotations

import os
from collections.abc import Callable
from pathlib import Path

from fastapi import APIRouter, Depends, FastAPI, HTTPException

from backend.cases.models import AnalysisCase, CaseCreateRequest, CaseListResponse, CaseReviewUpdateRequest
from backend.cases.repository import CaseRepository
from backend.cases.service import create_case_from_snapshot
from contracts.errors import OkResponse


PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_CASE_DB_PATH = PROJECT_ROOT / "data" / "cases" / "p2i_cases.sqlite3"
CASE_DATA_DIR = PROJECT_ROOT / "data" / "cases"


def _db_path_from_env() -> Path:
    raw_path = Path(os.environ.get("P2I_CASE_DB_PATH", DEFAULT_CASE_DB_PATH))
    resolved = raw_path.expanduser().resolve()
    allowed_root = CASE_DATA_DIR.resolve()
    if resolved != allowed_root and allowed_root not in resolved.parents:
        raise RuntimeError("P2I_CASE_DB_PATH must stay under data/cases")
    return resolved


def get_case_repository() -> CaseRepository:
    return CaseRepository(_db_path_from_env())


def create_cases_router(
    repo_provider: Callable[[], CaseRepository] = get_case_repository,
) -> APIRouter:
    router = APIRouter(prefix="/api/cases")

    @router.post("", response_model=OkResponse[AnalysisCase], response_model_by_alias=True)
    def create_case(
        payload: CaseCreateRequest,
        repository: CaseRepository = Depends(repo_provider),
    ) -> OkResponse[AnalysisCase]:
        try:
            case = create_case_from_snapshot(payload.title, payload.analysis_snapshot)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        return OkResponse(data=repository.create(case))

    @router.get("", response_model=OkResponse[CaseListResponse], response_model_by_alias=True)
    def list_cases(
        repository: CaseRepository = Depends(repo_provider),
    ) -> OkResponse[CaseListResponse]:
        items = repository.list()
        return OkResponse(data=CaseListResponse(items=items, total=len(items), page=1, page_size=max(min(len(items), 500), 1)))

    @router.get("/{case_id}", response_model=OkResponse[AnalysisCase], response_model_by_alias=True)
    def get_case(
        case_id: str,
        repository: CaseRepository = Depends(repo_provider),
    ) -> OkResponse[AnalysisCase]:
        case = repository.get(case_id)
        if case is None:
            raise HTTPException(status_code=404, detail="case not found")
        return OkResponse(data=case)

    @router.patch("/{case_id}/review-decisions", response_model=OkResponse[AnalysisCase], response_model_by_alias=True)
    def update_review_decisions(
        case_id: str,
        payload: CaseReviewUpdateRequest,
        repository: CaseRepository = Depends(repo_provider),
    ) -> OkResponse[AnalysisCase]:
        case = repository.update_decisions(case_id, payload.decisions)
        if case is None:
            raise HTTPException(status_code=404, detail="case not found")
        return OkResponse(data=case)

    return router


def create_cases_app(repo: CaseRepository) -> FastAPI:
    app = FastAPI()
    app.include_router(create_cases_router(lambda: repo))
    return app


router = create_cases_router()
