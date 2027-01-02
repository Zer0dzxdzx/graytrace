from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.core.ocr_messages import OcrMessage, build_messages
from backend.core.ocr_pages import Page, parse_tsv
from backend.core.safety import CodeOf, contains_unmasked_sensitive_value, mask_sensitive_text

Runner = Callable[..., subprocess.CompletedProcess[bytes]]
Clock = Callable[[], datetime]

SUPPORTED_IMAGE_SUFFIXES = {".bmp", ".jpeg", ".jpg", ".png", ".tif", ".tiff", ".webp"}
TESSERACT_TIMEOUT_SECONDS = 15.0
CHAT_SCREENSHOT_TESSERACT_ARGS = ("-l", "chi_sim+eng", "--psm", "6")
# 一页只有一条消息时，单用中文包比中英一起用准：带上英文包，短句常被认成一串字母
MESSAGE_LANGUAGE_ARGS = ("-l", "chi_sim")
# 6 当成一整块字读，长句稳；11 到处找字，6 漏掉的短句它多半能找到
MESSAGE_LAYOUT_MODES = ("6", "11")
# 浏览器把每条消息按两种字号各放一页
MESSAGE_SIZES = 2
OCR_MODE_CHAT_SCREENSHOT = "chi_sim+eng-psm6"
OCR_MODE_MESSAGES = "chi_sim-psm6+11"
OCR_MODE_DEFAULT_FALLBACK = "default"
MISSING_CHINESE_LANGUAGE_WARNING = (
    "中文 OCR 语言包不可用，已降级为默认 tesseract 识别，中文截图准确率可能下降。"
)
MISSING_CHINESE_STDERR = "Failed loading language 'chi_sim'"
CHINESE_CHARACTER_RE = re.compile(r"[\u4e00-\u9fff]")
OCR_SIGNAL_RE = re.compile(
    r"(洗钱|转账|添加|发送|联系|加我|找我|进群|加群|入群|群号|机器人|"
    r"暴力|轰炸|购买|兼职|日结|带单|群公告|完整步骤|资料|操作时间|/start|"
    r"RMB|￥|¥|\d+\s*(?:TRX|USDT|元|块))",
    re.IGNORECASE,
)
OCR_SIGNAL_START_TOKENS = (
    "点我购买",
    "来做",
    "请您先添加",
    "并且对我发送",
)


@dataclass(frozen=True)
class OcrTextResult:
    text: str
    ocr_mode: str
    warnings: list[str]


@dataclass(frozen=True)
class OcrPayloadBuildResult:
    payload: list[dict[str, Any]]
    ocr_mode: str
    warnings: list[str]


@dataclass(frozen=True)
class OcrMessagesBuildResult:
    messages: list[OcrMessage]
    ocr_mode: str
    warnings: list[str]


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _iso_z(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _parse_created_at(value: str) -> datetime:
    normalized = value.removesuffix("Z") + "+00:00" if value.endswith("Z") else value
    return datetime.fromisoformat(normalized)


def validate_local_image_path(path: Path) -> Path:
    raw = path.as_posix().lower()  # Windows 的 str(path) 会把 // 变成反斜杠
    if raw.startswith(("http://", "https://", "http:/", "https:/")):
        raise ValueError("expected a local image path, not an image URL")
    if not path.exists():
        raise FileNotFoundError(f"image file not found: {path}")
    if not path.is_file():
        raise ValueError(f"image path must be a file: {path}")
    if path.suffix.lower() not in SUPPORTED_IMAGE_SUFFIXES:
        raise ValueError(f"unsupported image file suffix: {path.suffix}")
    return path


def extract_text_result(path: Path, *, runner: Runner = subprocess.run) -> OcrTextResult:
    image_path = validate_local_image_path(path)
    command = ["tesseract", str(image_path), "stdout", *CHAT_SCREENSHOT_TESSERACT_ARGS]
    try:
        result = runner(
            command,
            check=True,
            capture_output=True,
            timeout=TESSERACT_TIMEOUT_SECONDS,
        )
        ocr_mode = OCR_MODE_CHAT_SCREENSHOT
        warnings: list[str] = []
        # 缺中文包、但有英文包时，Tesseract 照样返回成功，只在 stderr 里说一句
        if MISSING_CHINESE_STDERR in _decode_process_output(result.stderr or b""):
            ocr_mode = OCR_MODE_DEFAULT_FALLBACK
            warnings = [MISSING_CHINESE_LANGUAGE_WARNING]
    except FileNotFoundError as exc:
        raise RuntimeError("tesseract CLI is required for OCR preprocessing") from exc
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(
            f"OCR timed out after {TESSERACT_TIMEOUT_SECONDS:g}s"
        ) from exc
    except subprocess.CalledProcessError as exc:
        if _is_missing_preferred_language_pack(exc):
            result = _extract_text_with_default_tesseract(image_path, runner=runner)
            ocr_mode = OCR_MODE_DEFAULT_FALLBACK
            warnings = [MISSING_CHINESE_LANGUAGE_WARNING]
        else:
            message = _decode_process_output(exc.stderr).strip() if exc.stderr else str(exc)
            raise RuntimeError(f"OCR failed: {message}") from exc

    text = _decode_process_output(result.stdout).strip()
    if not text:
        raise ValueError("OCR produced no text")
    return OcrTextResult(text=text, ocr_mode=ocr_mode, warnings=warnings)


def _read_pages(
    path: Path, layout_mode: str, *, language: tuple[str, ...], runner: Runner
) -> list[Page]:
    result = runner(
        [
            "tesseract",
            str(path),
            "stdout",
            *language,
            "--psm",
            layout_mode,
            "-c",
            "tessedit_create_tsv=1",
        ],
        check=True,
        capture_output=True,
        timeout=TESSERACT_TIMEOUT_SECONDS,
    )
    return parse_tsv(_decode_process_output(result.stdout))


def build_messages_result(
    path: Path, *, code_of: CodeOf | None = None, runner: Runner = subprocess.run
) -> OcrMessagesBuildResult:
    """path 是浏览器打好的多页 TIFF：先是全部消息的小字号，再是全部消息的大字号。"""
    image_path = validate_local_image_path(path)
    language = MESSAGE_LANGUAGE_ARGS
    ocr_mode = OCR_MODE_MESSAGES
    warnings: list[str] = []
    readings: list[list[Page]] = []
    try:
        for layout_mode in MESSAGE_LAYOUT_MODES:
            try:
                pages = _read_pages(image_path, layout_mode, language=language, runner=runner)
            except subprocess.CalledProcessError as exc:
                if not language or not _is_missing_preferred_language_pack(exc):
                    raise
                language = ()
                ocr_mode = OCR_MODE_DEFAULT_FALLBACK
                warnings = [MISSING_CHINESE_LANGUAGE_WARNING]
                pages = _read_pages(image_path, layout_mode, language=language, runner=runner)
            if not pages or len(pages) % MESSAGE_SIZES:
                raise ValueError("every message needs one page per size")
            count = len(pages) // MESSAGE_SIZES
            readings += [pages[start : start + count] for start in range(0, len(pages), count)]
    except FileNotFoundError as exc:
        raise RuntimeError("tesseract CLI is required for OCR preprocessing") from exc
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(f"OCR timed out after {TESSERACT_TIMEOUT_SECONDS:g}s") from exc
    except subprocess.CalledProcessError as exc:
        message = _decode_process_output(exc.stderr).strip() if exc.stderr else str(exc)
        raise RuntimeError(f"OCR failed: {message}") from exc
    return OcrMessagesBuildResult(build_messages(readings, code_of), ocr_mode, warnings)


def extract_text(path: Path, *, runner: Runner = subprocess.run) -> str:
    return extract_text_result(path, runner=runner).text


def _extract_text_with_default_tesseract(
    image_path: Path,
    *,
    runner: Runner,
) -> subprocess.CompletedProcess[bytes]:
    try:
        return runner(
            ["tesseract", str(image_path), "stdout"],
            check=True,
            capture_output=True,
            timeout=TESSERACT_TIMEOUT_SECONDS,
        )
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(
            f"OCR timed out after {TESSERACT_TIMEOUT_SECONDS:g}s"
        ) from exc
    except subprocess.CalledProcessError as exc:
        message = _decode_process_output(exc.stderr).strip() if exc.stderr else str(exc)
        raise RuntimeError(f"OCR failed: {message}") from exc


def _is_missing_preferred_language_pack(exc: subprocess.CalledProcessError) -> bool:
    stderr = _decode_process_output(exc.stderr).lower() if exc.stderr else ""
    return "chi_sim" in stderr and "traineddata" in stderr


def _decode_process_output(value: bytes | str) -> str:
    if isinstance(value, str):
        return value
    return value.decode("utf-8", errors="replace")


def _clean_ocr_line(line: str) -> str:
    compact = re.sub(r"\s+", " ", line.replace("\u3000", " ")).strip()
    compact = compact.strip(" \t\r\n|｜,，。.;；:：<>{}[]()（）_-—=+•·'\"`~^\\/")
    compact = re.sub(r"\s*[=+~_-]+\s*$", "", compact).strip()
    compact = re.sub(r"(\*{4})(?:\s*[|｜].*)?$", r"\1", compact).strip()
    compact = re.sub(r"(\*{4})(?:\s*[<＞>]\s*\d.*)$", r"\1", compact).strip()
    for token in OCR_SIGNAL_START_TOKENS:
        if (index := compact.find(token)) > 0:
            prefix = compact[:index].strip()
            if not CHINESE_CHARACTER_RE.search(prefix) or (
                token == "请您先添加" and len(prefix) <= 3
            ):
                compact = compact[index:].strip()
            break
    compact = re.sub(r"^[A-Za-z0-9]{1,3}\W+\s*(?=[\u4e00-\u9fff])", "", compact)
    compact = re.sub(r"^[A-Za-z0-9]{1,3}\s*[|｜]\s*", "", compact)
    compact = re.sub(r"\b(\d)\s+(TRX)\b", r"\1\2", compact, flags=re.IGNORECASE)
    compact = re.sub(r"(?<=[\u4e00-\u9fff])\s+[A-Za-z]{1,8}(?:\s+[A-Za-z]{1,8})?$", "", compact)
    return compact


def _is_meaningful_ocr_line(line: str) -> bool:
    chinese_count = len(CHINESE_CHARACTER_RE.findall(line))
    if OCR_SIGNAL_RE.search(line) is not None:
        return True
    if "****" in line and (
        chinese_count >= 2 or re.search(r"[A-Za-z0-9_.-]{3,}", line) is not None
    ):
        return True
    return False


def _filter_chat_screenshot_noise(text: str) -> str:
    lines: list[str] = []
    seen: set[str] = set()
    for raw_line in text.splitlines():
        line = _clean_ocr_line(raw_line)
        if line and line not in seen and _is_meaningful_ocr_line(line):
            seen.add(line)
            lines.append(line)
    return "\n".join(lines)


def _count_dropped_lines(before: str, after: str) -> int:
    """重复的行只留一份，不算丢。"""
    kept = set(after.splitlines())
    lines = {_clean_ocr_line(line) for line in before.splitlines()}
    return sum(1 for line in lines if line and line not in kept)


def build_payload_result(
    image_path: Path,
    *,
    now: Clock = _utc_now,
    runner: Runner = subprocess.run,
) -> OcrPayloadBuildResult:
    ocr_result = extract_text_result(image_path, runner=runner)
    masked_text = mask_sensitive_text(ocr_result.text)
    filtered_text = _filter_chat_screenshot_noise(masked_text)
    display_text = filtered_text or masked_text
    dropped = _count_dropped_lines(masked_text, filtered_text) if filtered_text else 0
    warnings = list(ocr_result.warnings)
    if dropped:
        warnings.append(f"有 {dropped} 行像杂字，没有放进来，请对照原图看有没有漏掉的话。")
    if contains_unmasked_sensitive_value(display_text):
        raise RuntimeError("OCR payload still contains sensitive text")
    return OcrPayloadBuildResult(
        payload=[
            {
                "content": display_text,
                "sourceType": "desensitized",
                "createdAt": _iso_z(now()),
            }
        ],
        ocr_mode=ocr_result.ocr_mode,
        warnings=warnings,
    )


def build_payload(
    image_path: Path,
    *,
    now: Clock = _utc_now,
    runner: Runner = subprocess.run,
) -> list[dict[str, Any]]:
    return build_payload_result(image_path, now=now, runner=runner).payload


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="OCR a local image and write a masked /api/analyze/run payload."
    )
    parser.add_argument("image", type=Path, help="Local image or screenshot path.")
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Write payload JSON to this file. Defaults to stdout.",
    )
    parser.add_argument(
        "--created-at",
        default=None,
        help="Override createdAt as an ISO-8601 timestamp, e.g. 2026-06-02T08:00:00Z.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None, *, runner: Runner = subprocess.run) -> int:
    args = parse_args(argv)
    created_at = _parse_created_at(args.created_at) if args.created_at else _utc_now()
    result = build_payload_result(args.image, now=lambda: created_at, runner=runner)
    for warning in result.warnings:
        print(f"warning: {warning}", file=sys.stderr)
    rendered = json.dumps(result.payload, ensure_ascii=False, indent=2) + "\n"

    if args.output is None:
        print(rendered, end="")
    else:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(rendered, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
