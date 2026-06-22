from __future__ import annotations

from pathlib import Path
from threading import BoundedSemaphore
from tempfile import TemporaryDirectory

import anyio
from fastapi import APIRouter, File, HTTPException, UploadFile

from contracts.errors import OkResponse
from contracts.models import BaseSchema, RawIntelImportRequest

from scripts import ocr_image_payload

router = APIRouter(prefix="/api/ocr")

MAX_IMAGE_BYTES = 5 * 1024 * 1024
READ_CHUNK_BYTES = 1024 * 1024
OCR_CONCURRENCY_LIMIT = 1
SUPPORTED_CONTENT_TYPES = {
    "image/bmp",
    "image/jpeg",
    "image/png",
    "image/tiff",
    "image/webp",
}
_OCR_JOB_SEMAPHORE = BoundedSemaphore(OCR_CONCURRENCY_LIMIT)


class OcrImagePayloadResult(BaseSchema):
    payload: list[RawIntelImportRequest]
    file_name: str
    content_length: int
    ocr_mode: str
    warnings: list[str]


def _clean_filename(filename: str | None) -> str:
    normalized = (filename or "image").replace("\\", "/")
    name = Path(normalized).name
    return name or "image"


def _validate_upload_metadata(image: UploadFile, filename: str) -> str:
    suffix = Path(filename).suffix.lower()
    if (
        image.content_type not in SUPPORTED_CONTENT_TYPES
        or suffix not in ocr_image_payload.SUPPORTED_IMAGE_SUFFIXES
    ):
        raise HTTPException(status_code=400, detail="请上传支持的图片文件")
    return suffix


async def _read_upload_limited(image: UploadFile) -> bytes:
    chunks: list[bytes] = []
    total = 0

    while True:
        chunk = await image.read(READ_CHUNK_BYTES)
        if not chunk:
            break
        total += len(chunk)
        if total > MAX_IMAGE_BYTES:
            raise HTTPException(status_code=413, detail="图片文件不能超过 5MB")
        chunks.append(chunk)
    return b"".join(chunks)


def _looks_like_image(content: bytes, suffix: str) -> bool:
    if suffix == ".png":
        return content.startswith(b"\x89PNG\r\n\x1a\n")
    if suffix in {".jpg", ".jpeg"}:
        return content.startswith(b"\xff\xd8\xff")
    if suffix == ".webp":
        return content.startswith(b"RIFF") and content[8:12] == b"WEBP"
    if suffix == ".bmp":
        return content.startswith(b"BM")
    if suffix in {".tif", ".tiff"}:
        return content.startswith((b"II*\x00", b"MM\x00*"))
    return False


def _validate_image_bytes(content: bytes, suffix: str) -> None:
    if not content:
        raise HTTPException(status_code=400, detail="图片文件为空")
    if not _looks_like_image(content, suffix):
        raise HTTPException(status_code=400, detail="请上传有效的图片文件")


@router.post(
    "/image",
    response_model=OkResponse[OcrImagePayloadResult],
    response_model_by_alias=True,
)
async def ocr_image(image: UploadFile = File(...)) -> OkResponse[OcrImagePayloadResult]:
    filename = _clean_filename(image.filename)
    suffix = _validate_upload_metadata(image, filename)
    content = await _read_upload_limited(image)
    _validate_image_bytes(content, suffix)

    if not _OCR_JOB_SEMAPHORE.acquire(blocking=False):
        raise HTTPException(status_code=429, detail="OCR 正在处理其他图片，请稍后重试")

    try:
        with TemporaryDirectory(prefix="prompt2insight-ocr-") as temp_dir:
            image_path = Path(temp_dir) / f"upload{suffix}"
            image_path.write_bytes(content)
            result = await anyio.to_thread.run_sync(
                ocr_image_payload.build_payload_result,
                image_path.resolve(),
            )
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

    return OkResponse(
        data=OcrImagePayloadResult(
            payload=result.payload,
            file_name=filename,
            content_length=len(content),
            ocr_mode=result.ocr_mode,
            warnings=result.warnings,
        )
    )
