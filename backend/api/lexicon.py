from __future__ import annotations

import os
import secrets
from dataclasses import asdict
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Request

from backend.lexicon.candidates import current_version, list_pending, main_lexicon_size
from backend.lexicon import review
from backend.lexicon.models import (
    LexiconReviewResult,
    LexiconStats,
    MainTerm,
    MergeCandidateRequest,
    PendingCandidate,
    RejectCandidateRequest,
)
from contracts.errors import OkResponse

router = APIRouter(prefix="/api/lexicon", tags=["lexicon"])

LOCAL_REVIEW_CLIENTS = {
    "127.0.0.1",
    "::1",
    "::ffff:127.0.0.1",
    "localhost",
    "testclient",
}
LOCAL_REVIEW_HEADER = "X-GrayTrace-Local-Review"
LEXICON_REVIEW_TOKEN_ENV_VAR = "LEXICON_REVIEW_TOKEN"
PROXY_HEADERS = {
    "forwarded",
    "x-forwarded-for",
    "x-forwarded-host",
    "x-forwarded-proto",
    "x-real-ip",
}


def _configured_review_token() -> str | None:
    token = os.environ.get(LEXICON_REVIEW_TOKEN_ENV_VAR, "").strip()
    return token or None


def _bearer_token(request: Request) -> str | None:
    value = request.headers.get("authorization", "").strip()
    prefix = "Bearer "
    if not value.startswith(prefix):
        return None
    token = value[len(prefix):].strip()
    return token or None


def _require_server_review_token(request: Request, expected_token: str) -> None:
    supplied_token = _bearer_token(request)
    if supplied_token is None or not secrets.compare_digest(supplied_token, expected_token):
        raise HTTPException(status_code=403, detail="审核口令没填，或者不对")


@router.get(
    "/stats",
    response_model=OkResponse[LexiconStats],
    response_model_by_alias=True,
    summary="Lexicon 主词库规模 + 候选区计数",
)
def get_stats() -> OkResponse[LexiconStats]:
    pending = list_pending()
    return OkResponse(
        data=LexiconStats(
            main_lexicon_size=main_lexicon_size(),
            pending_count=len(pending),
            lexicon_version=current_version(),
        )
    )


@router.get(
    "/pending",
    response_model=OkResponse[list[PendingCandidate]],
    response_model_by_alias=True,
    summary="待审候选词，按 frequency 降序",
)
def get_pending() -> OkResponse[list[PendingCandidate]]:
    items = [PendingCandidate(**item) for item in list_pending()]
    items.sort(key=lambda candidate: candidate.frequency, reverse=True)
    return OkResponse(data=items)


@router.get(
    "/main-terms",
    response_model=OkResponse[list[MainTerm]],
    response_model_by_alias=True,
    summary="主词库 word + aliases 列表，用于候选词 merge",
)
def get_main_terms() -> OkResponse[list[MainTerm]]:
    try:
        terms = review.list_main_terms()
    except review.LexiconReviewError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return OkResponse(data=[MainTerm(**asdict(item)) for item in terms])


def _require_local_review_client(request: Request) -> None:
    server_token = _configured_review_token()
    if server_token is not None:
        _require_server_review_token(request, server_token)
        return

    host = request.client.host if request.client else ""
    if host not in LOCAL_REVIEW_CLIENTS:
        raise HTTPException(status_code=403, detail="没设审核口令时，只能在运行后端的电脑上审词")
    if request.headers.get(LOCAL_REVIEW_HEADER) != "1":
        raise HTTPException(status_code=403, detail="这个请求不是词库页面发来的")
    if any(header in request.headers for header in PROXY_HEADERS):
        raise HTTPException(status_code=403, detail="没设审核口令时，不能隔着代理审词")

    request_host = urlparse(f"//{request.headers.get('host', '')}").hostname
    if request_host not in LOCAL_REVIEW_CLIENTS:
        raise HTTPException(status_code=403, detail="没设审核口令时，要用 localhost 的地址打开页面才能审词")

    origin = request.headers.get("origin")
    if not origin:
        raise HTTPException(status_code=403, detail="这个请求不是从网页发来的")
    origin_host = urlparse(origin).hostname
    if origin_host not in LOCAL_REVIEW_CLIENTS:
        raise HTTPException(status_code=403, detail="没设审核口令时，要用 localhost 的地址打开页面才能审词")


@router.post(
    "/pending/{slang:path}/accept",
    response_model=OkResponse[LexiconReviewResult],
    response_model_by_alias=True,
    summary="通过候选词并写入主词库",
)
def accept_pending_candidate(
    slang: str,
    _local_only: None = Depends(_require_local_review_client),
) -> OkResponse[LexiconReviewResult]:
    return OkResponse(data=_run_review_action(lambda: review.accept_candidate(slang)))


@router.post(
    "/pending/{slang:path}/merge",
    response_model=OkResponse[LexiconReviewResult],
    response_model_by_alias=True,
    summary="把候选词合并为已有主词 alias",
)
def merge_pending_candidate(
    slang: str,
    payload: MergeCandidateRequest,
    _local_only: None = Depends(_require_local_review_client),
) -> OkResponse[LexiconReviewResult]:
    return OkResponse(
        data=_run_review_action(
            lambda: review.merge_candidate(slang, payload.target_word)
        )
    )


@router.post(
    "/pending/{slang:path}/reject",
    response_model=OkResponse[LexiconReviewResult],
    response_model_by_alias=True,
    summary="驳回候选词并写入 rejected 日志",
)
def reject_pending_candidate(
    slang: str,
    payload: RejectCandidateRequest | None = None,
    _local_only: None = Depends(_require_local_review_client),
) -> OkResponse[LexiconReviewResult]:
    reason = payload.reason if payload is not None else None
    return OkResponse(
        data=_run_review_action(lambda: review.reject_candidate(slang, reason))
    )


def _run_review_action(action) -> LexiconReviewResult:
    try:
        result = action()
    except review.LexiconReviewError as exc:
        status_code = 404 if isinstance(exc, review.LexiconWordNotFoundError) else 422
        raise HTTPException(status_code=status_code, detail=str(exc)) from exc
    return LexiconReviewResult(**asdict(result))
