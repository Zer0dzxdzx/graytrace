from __future__ import annotations

import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

import pytest

from scripts import ocr_image_payload


def _fake_run(
    command: list[str],
    *,
    check: bool,
    capture_output: bool,
    timeout: float,
    text: bool | None = None,
) -> subprocess.CompletedProcess[bytes]:
    assert command[:2] == ["tesseract", str(Path(command[1]))]
    assert command[2] == "stdout"
    assert check is True
    assert capture_output is True
    assert timeout == ocr_image_payload.TESSERACT_TIMEOUT_SECONDS
    assert text is None
    return subprocess.CompletedProcess(
        command,
        0,
        stdout="图片里写着：联系 13812345678 或访问 https://bad.example/a".encode(),
        stderr=b"",
    )


def test_local_image_ocr_payload_is_masked_api_input(tmp_path: Path) -> None:
    image = tmp_path / "screenshot.png"
    image.write_bytes(b"fake image bytes")

    payload = ocr_image_payload.build_payload(
        image,
        now=lambda: datetime(2026, 6, 2, 8, 0, tzinfo=timezone.utc),
        runner=_fake_run,
    )

    assert payload == [
        {
            "content": "图片里写着：联系 **** 或访问 ****",
            "sourceType": "desensitized",
            "createdAt": "2026-06-02T08:00:00Z",
        }
    ]
    payload_text = json.dumps(payload, ensure_ascii=False)
    assert "13812345678" not in payload_text
    assert "bad.example" not in payload_text


def test_ocr_prefers_chinese_english_chat_screenshot_mode(tmp_path: Path) -> None:
    image = tmp_path / "screenshot.png"
    image.write_bytes(b"fake image bytes")
    commands: list[list[str]] = []

    def fake_run(
        command: list[str],
        *,
        check: bool,
        capture_output: bool,
        timeout: float,
        text: bool | None = None,
    ) -> subprocess.CompletedProcess[bytes]:
        assert timeout == ocr_image_payload.TESSERACT_TIMEOUT_SECONDS
        commands.append(command)
        return subprocess.CompletedProcess(
            command,
            0,
            stdout="来做洗钱 一小时3000\n1、请您先添加我 @nb3344bot".encode(),
            stderr=b"",
        )

    payload = ocr_image_payload.build_payload(image, runner=fake_run)

    assert commands == [
        [
            "tesseract",
            str(image),
            "stdout",
            "-l",
            "chi_sim+eng",
            "--psm",
            "6",
        ]
    ]
    assert "来做洗钱 一小时3000" in payload[0]["content"]
    assert "@nb3344bot" not in payload[0]["content"]


def test_ocr_falls_back_when_chinese_language_pack_is_missing(tmp_path: Path) -> None:
    image = tmp_path / "screenshot.png"
    image.write_bytes(b"fake image bytes")
    commands: list[list[str]] = []

    def fake_run(
        command: list[str],
        *,
        check: bool,
        capture_output: bool,
        timeout: float,
        text: bool | None = None,
    ) -> subprocess.CompletedProcess[bytes]:
        assert timeout == ocr_image_payload.TESSERACT_TIMEOUT_SECONDS
        commands.append(command)
        if "-l" in command:
            raise subprocess.CalledProcessError(
                1,
                command,
                output=b"",
                stderr=b"Error opening data file /tessdata/chi_sim.traineddata",
            )
        return subprocess.CompletedProcess(
            command,
            0,
            stdout=b"fallback text",
            stderr=b"",
        )

    result = ocr_image_payload.build_payload_result(image, runner=fake_run)

    assert commands == [
        [
            "tesseract",
            str(image),
            "stdout",
            "-l",
            "chi_sim+eng",
            "--psm",
            "6",
        ],
        ["tesseract", str(image), "stdout"],
    ]
    assert result.payload[0]["content"] == "fallback text"
    assert result.ocr_mode == ocr_image_payload.OCR_MODE_DEFAULT_FALLBACK
    assert result.warnings == [ocr_image_payload.MISSING_CHINESE_LANGUAGE_WARNING]


def test_ocr_payload_filters_chat_screenshot_noise(tmp_path: Path) -> None:
    image = tmp_path / "screenshot.png"
    image.write_bytes(b"fake image bytes")

    def fake_run(
        command: list[str],
        *,
        check: bool,
        capture_output: bool,
        timeout: float,
        text: bool | None = None,
    ) -> subprocess.CompletedProcess[bytes]:
        assert timeout == ocr_image_payload.TESSERACT_TIMEOUT_SECONDS
        return subprocess.CompletedProcess(
            command,
            0,
            stdout=(
                "11:29 ©OBO= BUS Ge at 仿\n"
                "SY banwen 4\n"
                "， 来做洗钱 一小时3000       =\n"
                "， 来做洗钱 一小时3000       =\n"
                "上1、请您先添加我 @nb3344bot | Fa]\n"
                "Mp ITRX#EIK «2 29 Se\n"
                "y |  1TRX转账              is  ON\n"
                "青山独往 1TRX转账\n"
                "zhao dedw /qd@nb3344bot < 2 3128\n"
            ).encode(),
            stderr=b"",
        )

    payload = ocr_image_payload.build_payload(image, runner=fake_run)

    content = payload[0]["content"]
    assert "来做洗钱 一小时3000" in content
    assert "请您先添加我 ****" in content
    assert "1TRX转账" in content
    assert "青山独往 1TRX转账" in content
    assert "zhao dedw ****" in content
    assert "zhao dedw **** < 2 3128" not in content
    assert "nb3344bot" not in content
    assert "is ON" not in content
    assert "OBO" not in content
    assert "BUS" not in content
    assert "banwen" not in content
    assert "ITRX#EIK" not in content
    assert "TRX#EIK" not in content
    assert content.count("来做洗钱 一小时3000") == 1


def test_ocr_payload_keeps_risk_context_lines_after_noise_filter(tmp_path: Path) -> None:
    image = tmp_path / "screenshot.png"
    image.write_bytes(b"fake image bytes")

    def fake_run(
        command: list[str],
        *,
        check: bool,
        capture_output: bool,
        timeout: float,
        text: bool | None = None,
    ) -> subprocess.CompletedProcess[bytes]:
        assert timeout == ocr_image_payload.TESSERACT_TIMEOUT_SECONDS
        return subprocess.CompletedProcess(
            command,
            0,
            stdout=(
                "11:29 ©OBO= BUS Ge at 仿\n"
                "老师带单 操作时间 9点\n"
                "群公告 完整步骤看资料\n"
                "请您先添加我 frauddesk\n"
            ).encode(),
            stderr=b"",
        )

    payload = ocr_image_payload.build_payload(image, runner=fake_run)

    content = payload[0]["content"]
    assert "老师带单 操作时间 9点" in content
    assert "群公告 完整步骤看资料" in content
    assert "请您先添加我 ****" in content
    assert "frauddesk" not in content
    assert "OBO" not in content


def test_ocr_payload_fails_closed_when_masking_leaves_sensitive_text(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    image = tmp_path / "screenshot.png"
    image.write_bytes(b"fake image bytes")

    def fake_run(
        command: list[str],
        *,
        check: bool,
        capture_output: bool,
        timeout: float,
        text: bool | None = None,
    ) -> subprocess.CompletedProcess[bytes]:
        assert timeout == ocr_image_payload.TESSERACT_TIMEOUT_SECONDS
        return subprocess.CompletedProcess(
            command,
            0,
            stdout="请您先添加 alice12345".encode(),
            stderr=b"",
        )

    monkeypatch.setattr(ocr_image_payload, "mask_sensitive_text", lambda value: value)

    with pytest.raises(RuntimeError, match="OCR payload still contains sensitive text"):
        ocr_image_payload.build_payload(image, runner=fake_run)


@pytest.mark.parametrize(
    "image_ref",
    [
        "https://example.com/screenshot.png",
        "http://example.com/screenshot.png",
        "HTTPS://example.com/screenshot.png",
    ],
)
def test_ocr_payload_rejects_remote_image_urls(image_ref: str) -> None:
    with pytest.raises(ValueError, match="local image path"):
        ocr_image_payload.validate_local_image_path(Path(image_ref))


def test_ocr_payload_rejects_empty_ocr_result(tmp_path: Path) -> None:
    image = tmp_path / "empty.png"
    image.write_bytes(b"fake image bytes")

    def empty_run(
        command: list[str],
        *,
        check: bool,
        capture_output: bool,
        timeout: float,
        text: bool | None = None,
    ) -> subprocess.CompletedProcess[bytes]:
        assert timeout == ocr_image_payload.TESSERACT_TIMEOUT_SECONDS
        return subprocess.CompletedProcess(command, 0, stdout=b" \n\t", stderr=b"")

    with pytest.raises(ValueError, match="OCR produced no text"):
        ocr_image_payload.build_payload(image, runner=empty_run)


def test_ocr_payload_reports_missing_tesseract_cli(tmp_path: Path) -> None:
    image = tmp_path / "shot.png"
    image.write_bytes(b"fake image bytes")

    def missing_tesseract(
        command: list[str],
        *,
        check: bool,
        capture_output: bool,
        timeout: float,
        text: bool | None = None,
    ) -> subprocess.CompletedProcess[bytes]:
        assert timeout == ocr_image_payload.TESSERACT_TIMEOUT_SECONDS
        raise FileNotFoundError("tesseract")

    with pytest.raises(RuntimeError, match="tesseract CLI is required"):
        ocr_image_payload.build_payload(image, runner=missing_tesseract)


def test_ocr_payload_handles_non_utf8_tesseract_error(tmp_path: Path) -> None:
    image = tmp_path / "broken.png"
    image.write_bytes(b"fake image bytes")

    def invalid_stderr(
        command: list[str],
        *,
        check: bool,
        capture_output: bool,
        timeout: float,
        text: bool | None = None,
    ) -> subprocess.CompletedProcess[bytes]:
        assert timeout == ocr_image_payload.TESSERACT_TIMEOUT_SECONDS
        raise subprocess.CalledProcessError(
            1,
            command,
            output=b"",
            stderr=b"failed to read image:\x89PNG",
        )

    with pytest.raises(RuntimeError, match="OCR failed: failed to read image"):
        ocr_image_payload.build_payload(image, runner=invalid_stderr)


def test_ocr_payload_reports_tesseract_timeout(tmp_path: Path) -> None:
    image = tmp_path / "slow.png"
    image.write_bytes(b"fake image bytes")

    def slow_run(
        command: list[str],
        *,
        check: bool,
        capture_output: bool,
        timeout: float,
        text: bool | None = None,
    ) -> subprocess.CompletedProcess[bytes]:
        assert timeout == ocr_image_payload.TESSERACT_TIMEOUT_SECONDS
        raise subprocess.TimeoutExpired(command, timeout)

    with pytest.raises(RuntimeError, match="OCR timed out"):
        ocr_image_payload.build_payload(image, runner=slow_run)


def test_cli_writes_api_payload_json_file(tmp_path: Path) -> None:
    image = tmp_path / "shot.jpg"
    image_bytes = b"fake image bytes"
    image.write_bytes(image_bytes)
    output = tmp_path / "payload.json"

    exit_code = ocr_image_payload.main(
        [
            str(image),
            "--output",
            str(output),
            "--created-at",
            "2026-06-02T08:00:00Z",
        ],
        runner=_fake_run,
    )

    assert exit_code == 0
    rendered = output.read_text(encoding="utf-8")
    payload = json.loads(rendered)
    assert payload[0]["sourceType"] == "desensitized"
    assert "13812345678" not in payload[0]["content"]
    assert str(image) not in rendered
    assert image_bytes.decode("utf-8") not in rendered
