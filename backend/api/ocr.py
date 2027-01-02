from __future__ import annotations

from collections.abc import Callable
from functools import partial
from pathlib import Path
from threading import BoundedSemaphore
from tempfile import TemporaryDirectory
from typing import Literal

import anyio
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from contracts.errors import OkResponse
from contracts.models import BaseSchema

from backend.api.visitor import visitor_owner
from backend.core.pseudonym import CodeBook, visitor_key
from scripts.ocr_image_payload import OcrMessagesBuildResult, build_messages_result

router = APIRouter(prefix="/api/ocr")

MAX_IMAGE_BYTES = 5 * 1024 * 1024
READ_CHUNK_BYTES = 1024 * 1024
OCR_CONCURRENCY_LIMIT = 1
TOO_LARGE_MESSAGE = "图片文件不能超过 5MB"
# 表单自己的分隔行和文件名也占几百字节
FORM_OVERHEAD_BYTES = 16 * 1024
_OCR_JOB_SEMAPHORE = BoundedSemaphore(OCR_CONCURRENCY_LIMIT)


class RejectLargeUploads:
    """框架要先把整个文件收完才会进到接口里。开头就写明太大的，不收直接拒绝。"""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["path"].startswith(router.prefix):
            length = dict(scope["headers"]).get(b"content-length", b"")
            if length.isdigit() and int(length) > MAX_IMAGE_BYTES + FORM_OVERHEAD_BYTES:
                response = JSONResponse({"detail": TOO_LARGE_MESSAGE}, status_code=413)
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


class OcrTextPartResult(BaseSchema):
    kind: Literal["text", "doubt", "masked"]
    text: str
    other: str | None


class OcrBoxResult(BaseSchema):
    page: int
    x: int
    y: int
    width: int
    height: int


class OcrMessageResult(BaseSchema):
    index: int
    text: str
    parts: list[OcrTextPartResult]
    hide: list[OcrBoxResult]
    read: list[OcrBoxResult]


class OcrMessagesResult(BaseSchema):
    messages: list[OcrMessageResult]
    ocr_mode: str
    warnings: list[str]


def _check_kind(image: UploadFile) -> None:
    suffix = Path(image.filename or "").suffix.lower()
    if image.content_type != "image/tiff" or suffix not in {".tif", ".tiff"}:
        raise HTTPException(status_code=400, detail="请上传按消息切好的 TIFF 图片")


async def _read_upload_limited(image: UploadFile) -> bytes:
    chunks: list[bytes] = []
    total = 0

    while True:
        chunk = await image.read(READ_CHUNK_BYTES)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_IMAGE_BYTES:
            raise HTTPException(status_code=413, detail=TOO_LARGE_MESSAGE)
        chunks.append(chunk)
    return b"".join(chunks)


def _check_content(content: bytes) -> None:
    if not content:
        raise HTTPException(status_code=400, detail="图片文件为空")
    if not content.startswith((b"II*\x00", b"MM\x00*")):
        raise HTTPException(status_code=400, detail="请上传有效的图片文件")


async def _run_ocr_job(job: Callable[[Path], OcrMessagesBuildResult], content: bytes) -> OcrMessagesBuildResult:
    """一次只认一张。图片只在临时目录里待到认完，出错也会删。"""
    if not _OCR_JOB_SEMAPHORE.acquire(blocking=False):
        raise HTTPException(
            status_code=429,
            detail="OCR 正在处理其他图片，请稍后重试",
            headers={"Retry-After": "2"},
        )

    try:
        with TemporaryDirectory(prefix="prompt2insight-ocr-") as temp_dir:
            image_path = Path(temp_dir) / "upload.tif"
            image_path.write_bytes(content)
            return await anyio.to_thread.run_sync(job, image_path.resolve())
    except RuntimeError as exc:
        message = str(exc)
        if "tesseract CLI is required" in message:
            raise HTTPException(
                status_code=503,
                detail="服务器 OCR 组件不可用，请联系管理员安装 tesseract",
            ) from exc
        if "OCR timed out" in message:
            raise HTTPException(
                status_code=504,
                detail="OCR 识别超时，请换一张更清晰或更小的图片后重试",
            ) from exc
        raise HTTPException(
            status_code=400,
            detail="OCR 识别失败，请换一张清晰图片后重试",
        ) from exc
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(
            status_code=400,
            detail="OCR 识别失败，请换一张清晰图片后重试",
        ) from exc
    finally:
        _OCR_JOB_SEMAPHORE.release()


@router.post(
    "/messages",
    response_model=OkResponse[OcrMessagesResult],
    response_model_by_alias=True,
)
async def ocr_messages(
    image: UploadFile = File(...), owner: str = Depends(visitor_owner)
) -> OkResponse[OcrMessagesResult]:
    """浏览器已经把截图切成一条消息一页的 TIFF，气泡外面的头像、昵称和群名没有传上来。"""
    _check_kind(image)
    content = await _read_upload_limited(image)
    _check_content(content)
    read = partial(build_messages_result, code_of=CodeBook(visitor_key(owner)))
    result = await _run_ocr_job(read, content)
    return OkResponse(data=OcrMessagesResult.model_validate(result, from_attributes=True))
