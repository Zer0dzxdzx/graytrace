"""上传截图时的检查和报错。认字本身见 test_ocr_messages.py。"""

from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Lock

import anyio
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend.main import app
from scripts.ocr_image_payload import MISSING_CHINESE_LANGUAGE_WARNING, OcrMessagesBuildResult


client = TestClient(app)
TIFF_BYTES = b"II*\x00" + b"\x00" * 32
NO_MESSAGES = OcrMessagesBuildResult([], "chi_sim-psm6+11", [])


def _post(name: str = "messages.tif", body: bytes = TIFF_BYTES, kind: str = "image/tiff"):
    return client.post("/api/ocr/messages", files={"image": (name, body, kind)})


def _read_with(monkeypatch: pytest.MonkeyPatch, job) -> None:
    monkeypatch.setattr("backend.api.ocr.build_messages_result", lambda path, *, code_of: job(path))


def _fail_with(monkeypatch: pytest.MonkeyPatch, error: Exception) -> None:
    def fail(_path: Path) -> OcrMessagesBuildResult:
        raise error

    _read_with(monkeypatch, fail)


def test_ocr_upload_is_read_from_a_temporary_file_that_is_not_mentioned(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen_paths: list[Path] = []

    def read(path: Path) -> OcrMessagesBuildResult:
        seen_paths.append(path)
        assert path == path.resolve()
        assert path.read_bytes() == TIFF_BYTES
        return NO_MESSAGES

    _read_with(monkeypatch, read)
    response = _post()

    assert response.status_code == 200
    assert response.json() == {
        "ok": True,
        "data": {"messages": [], "ocrMode": "chi_sim-psm6+11", "warnings": []},
        "error": None,
    }
    assert str(seen_paths[0]) not in response.text
    assert not seen_paths[0].exists()


def test_ocr_upload_returns_fallback_warning(monkeypatch: pytest.MonkeyPatch) -> None:
    result = OcrMessagesBuildResult([], "default", [MISSING_CHINESE_LANGUAGE_WARNING])
    _read_with(monkeypatch, lambda _path: result)

    data = _post().json()["data"]

    assert data["ocrMode"] == "default"
    assert data["warnings"] == [MISSING_CHINESE_LANGUAGE_WARNING]


def test_ocr_upload_accepts_windows_style_filename(monkeypatch: pytest.MonkeyPatch) -> None:
    _read_with(monkeypatch, lambda _path: NO_MESSAGES)

    response = _post("C:\\Users\\alice\\messages.TIF")

    assert response.status_code == 200
    assert "alice" not in response.text


@pytest.mark.parametrize(
    ("name", "kind"),
    [("note.txt", "text/plain"), ("note.txt", "image/tiff"), ("messages.tif", "text/plain")],
)
def test_ocr_upload_rejects_non_image_content(name: str, kind: str) -> None:
    response = _post(name, b"plain text", kind)

    assert response.status_code == 400
    assert "图片" in response.json()["detail"]


def test_ocr_upload_rejects_oversized_file() -> None:
    response = _post(body=TIFF_BYTES + b"x" * (5 * 1024 * 1024))

    assert response.status_code == 413
    assert "5MB" in response.json()["detail"]


@pytest.mark.parametrize(
    ("body", "detail"), [(b"not actually a tiff", "有效的图片"), (b"", "图片文件为空")]
)
def test_ocr_upload_rejects_spoofed_image_bytes(
    monkeypatch: pytest.MonkeyPatch, body: bytes, detail: str
) -> None:
    _fail_with(monkeypatch, AssertionError("invalid image bytes must not reach OCR"))

    response = _post(body=body)

    assert response.status_code == 400
    assert detail in response.json()["detail"]


def test_read_upload_limited_stops_after_size_limit() -> None:
    from backend.api.ocr import _read_upload_limited

    class FakeUpload:
        def __init__(self) -> None:
            self.read_sizes: list[int] = []

        async def read(self, size: int = -1) -> bytes:
            self.read_sizes.append(size)
            return b"x" * size

    upload = FakeUpload()

    async def run_read() -> None:
        await _read_upload_limited(upload)  # type: ignore[arg-type]

    with pytest.raises(HTTPException) as exc_info:
        anyio.run(run_read)

    assert exc_info.value.status_code == 413
    assert upload.read_sizes
    assert all(size > 0 and size <= 1024 * 1024 for size in upload.read_sizes)


@pytest.mark.parametrize(
    ("error", "status", "detail"),
    [
        (
            RuntimeError("tesseract CLI is required for OCR preprocessing"),
            503,
            "服务器 OCR 组件不可用，请联系管理员安装 tesseract",
        ),
        (
            RuntimeError("OCR timed out after 15s: /private/tmp/secret.tif"),
            504,
            "OCR 识别超时，请换一张更清晰或更小的图片后重试",
        ),
        (
            RuntimeError("OCR failed: failed to read image: /private/tmp/secret.tif"),
            400,
            "OCR 识别失败，请换一张清晰图片后重试",
        ),
        (ValueError("/private/tmp/secret.tif"), 400, "OCR 识别失败，请换一张清晰图片后重试"),
    ],
)
def test_ocr_upload_says_what_went_wrong_without_internal_detail(
    monkeypatch: pytest.MonkeyPatch, error: Exception, status: int, detail: str
) -> None:
    _fail_with(monkeypatch, error)

    response = _post()

    assert response.status_code == status
    assert response.json()["detail"] == detail
    assert "secret.tif" not in response.text


def test_ocr_upload_rejects_parallel_tesseract_jobs(monkeypatch: pytest.MonkeyPatch) -> None:
    active_jobs = 0
    max_active_jobs = 0
    lock = Lock()

    def slow(_path: Path) -> OcrMessagesBuildResult:
        nonlocal active_jobs, max_active_jobs
        with lock:
            active_jobs += 1
            max_active_jobs = max(max_active_jobs, active_jobs)
        try:
            time.sleep(0.15)
            return NO_MESSAGES
        finally:
            with lock:
                active_jobs -= 1

    _read_with(monkeypatch, slow)

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = sorted(pool.map(lambda _: _post().status_code, range(2)))

    assert statuses == [200, 429]
    assert max_active_jobs == 1
