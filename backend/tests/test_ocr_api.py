from __future__ import annotations

import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Lock

import anyio
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend.main import app
from scripts.ocr_image_payload import OcrPayloadBuildResult


client = TestClient(app)
PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32


def test_ocr_image_upload_returns_masked_analyze_payload(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen_paths: list[Path] = []

    def fake_build_payload_result(image_path: Path) -> OcrPayloadBuildResult:
        seen_paths.append(image_path)
        assert image_path == image_path.resolve()
        assert image_path.exists()
        return OcrPayloadBuildResult(
            payload=[
                {
                    "content": "截图文字：联系 **** 进群",
                    "sourceType": "desensitized",
                    "createdAt": "2026-06-09T00:00:00Z",
                }
            ],
            ocr_mode="chi_sim+eng-psm6",
            warnings=[],
        )

    monkeypatch.setattr(
        "backend.api.ocr.ocr_image_payload.build_payload_result",
        fake_build_payload_result,
    )

    response = client.post(
        "/api/ocr/image",
        files={"image": ("shot.png", PNG_BYTES, "image/png")},
    )

    assert response.status_code == 200
    body = response.json()
    rendered = json.dumps(body, ensure_ascii=False)
    assert body["ok"] is True
    assert body["error"] is None
    assert body["data"]["fileName"] == "shot.png"
    assert body["data"]["contentLength"] == len(PNG_BYTES)
    assert body["data"]["ocrMode"] == "chi_sim+eng-psm6"
    assert body["data"]["warnings"] == []
    assert body["data"]["payload"] == [
        {
            "content": "截图文字：联系 **** 进群",
            "sourceType": "desensitized",
            "createdAt": "2026-06-09T00:00:00Z",
        }
    ]
    assert seen_paths
    assert PNG_BYTES.decode("utf-8", errors="ignore") not in rendered
    assert str(seen_paths[0]) not in rendered


def test_ocr_image_upload_returns_fallback_warning(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fake_build_payload_result(_image_path: Path) -> OcrPayloadBuildResult:
        return OcrPayloadBuildResult(
            payload=[
                {
                    "content": "fallback text",
                    "sourceType": "desensitized",
                    "createdAt": "2026-06-09T00:00:00Z",
                }
            ],
            ocr_mode="default",
            warnings=["中文 OCR 语言包不可用，已降级为默认 tesseract 识别，中文截图准确率可能下降。"],
        )

    monkeypatch.setattr(
        "backend.api.ocr.ocr_image_payload.build_payload_result",
        fake_build_payload_result,
    )

    response = client.post(
        "/api/ocr/image",
        files={"image": ("shot.png", PNG_BYTES, "image/png")},
    )

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["ocrMode"] == "default"
    assert data["warnings"] == [
        "中文 OCR 语言包不可用，已降级为默认 tesseract 识别，中文截图准确率可能下降。"
    ]


def test_ocr_image_upload_normalizes_windows_style_filename(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fake_build_payload_result(_image_path: Path) -> OcrPayloadBuildResult:
        return OcrPayloadBuildResult(
            payload=[
                {
                    "content": "截图文字",
                    "sourceType": "desensitized",
                    "createdAt": "2026-06-09T00:00:00Z",
                }
            ],
            ocr_mode="chi_sim+eng-psm6",
            warnings=[],
        )

    monkeypatch.setattr(
        "backend.api.ocr.ocr_image_payload.build_payload_result",
        fake_build_payload_result,
    )

    response = client.post(
        "/api/ocr/image",
        files={"image": ("C:\\Users\\alice\\shot.png", PNG_BYTES, "image/png")},
    )

    assert response.status_code == 200
    assert response.json()["data"]["fileName"] == "shot.png"


def test_ocr_image_upload_rejects_non_image_content() -> None:
    response = client.post(
        "/api/ocr/image",
        files={"image": ("note.txt", b"plain text", "text/plain")},
    )

    assert response.status_code == 400
    assert "图片" in response.json()["detail"]


def test_ocr_image_upload_rejects_oversized_file() -> None:
    response = client.post(
        "/api/ocr/image",
        files={"image": ("large.png", b"x" * (5 * 1024 * 1024 + 1), "image/png")},
    )

    assert response.status_code == 413
    assert "5MB" in response.json()["detail"]


def test_ocr_image_upload_rejects_spoofed_image_bytes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fake_build_payload_result(_image_path: Path) -> OcrPayloadBuildResult:
        raise AssertionError("invalid image bytes must not reach OCR")

    monkeypatch.setattr(
        "backend.api.ocr.ocr_image_payload.build_payload_result",
        fake_build_payload_result,
    )

    response = client.post(
        "/api/ocr/image",
        files={"image": ("spoofed.png", b"not actually a png", "image/png")},
    )

    assert response.status_code == 400
    assert "有效的图片" in response.json()["detail"]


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


def test_ocr_image_upload_reports_missing_tesseract(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def missing_tesseract(_image_path: Path) -> OcrPayloadBuildResult:
        raise RuntimeError("tesseract CLI is required for OCR preprocessing")

    monkeypatch.setattr(
        "backend.api.ocr.ocr_image_payload.build_payload_result",
        missing_tesseract,
    )

    response = client.post(
        "/api/ocr/image",
        files={"image": ("shot.png", PNG_BYTES, "image/png")},
    )

    assert response.status_code == 503
    assert "OCR 组件不可用" in response.json()["detail"]


def test_ocr_image_upload_hides_internal_ocr_errors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def broken_ocr(_image_path: Path) -> OcrPayloadBuildResult:
        raise RuntimeError("OCR failed: failed to read image: /private/tmp/secret.png")

    monkeypatch.setattr("backend.api.ocr.ocr_image_payload.build_payload_result", broken_ocr)

    response = client.post(
        "/api/ocr/image",
        files={
            "image": (
                "shot.png",
                PNG_BYTES,
                "image/png",
            )
        },
    )

    assert response.status_code == 400
    assert response.json()["detail"] == "OCR 识别失败，请换一张清晰图片后重试"
    assert "secret.png" not in response.text


def test_ocr_image_upload_reports_timeout_without_internal_detail(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def slow_ocr(_image_path: Path) -> OcrPayloadBuildResult:
        raise RuntimeError("OCR timed out after 15s: /private/tmp/slow.png")

    monkeypatch.setattr("backend.api.ocr.ocr_image_payload.build_payload_result", slow_ocr)

    response = client.post(
        "/api/ocr/image",
        files={"image": ("shot.png", PNG_BYTES, "image/png")},
    )

    assert response.status_code == 504
    assert response.json()["detail"] == "OCR 识别超时，请换一张更清晰或更小的图片后重试"
    assert "slow.png" not in response.text


def test_ocr_image_upload_rejects_parallel_tesseract_jobs(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    active_jobs = 0
    max_active_jobs = 0
    lock = Lock()

    def slow_build_payload_result(_image_path: Path) -> OcrPayloadBuildResult:
        nonlocal active_jobs, max_active_jobs
        with lock:
            active_jobs += 1
            max_active_jobs = max(max_active_jobs, active_jobs)
        try:
            time.sleep(0.15)
            return OcrPayloadBuildResult(
                payload=[
                    {
                        "content": "截图文字：联系 **** 进群",
                        "sourceType": "desensitized",
                        "createdAt": "2026-06-09T00:00:00Z",
                    }
                ],
                ocr_mode="chi_sim+eng-psm6",
                warnings=[],
            )
        finally:
            with lock:
                active_jobs -= 1

    monkeypatch.setattr(
        "backend.api.ocr.ocr_image_payload.build_payload_result",
        slow_build_payload_result,
    )

    def post_image() -> int:
        response = client.post(
            "/api/ocr/image",
            files={"image": ("shot.png", PNG_BYTES, "image/png")},
        )
        return response.status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = sorted(pool.map(lambda _: post_image(), range(2)))

    assert statuses == [200, 429]
    assert max_active_jobs == 1
