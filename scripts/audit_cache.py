from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

PROJECT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_EMBEDDING_CACHE_DIR = PROJECT_ROOT / "data" / "demo" / "embedding_cache"
DEFAULT_LLM_CACHE_DIR = PROJECT_ROOT / "data" / "demo" / "llm_cache"
EXPECTED_EMBEDDING_DIM = 384

PHONE_RE = re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)")
EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
ACCOUNT_RE = re.compile(r"\b(?:wx|qq|tg|telegram)[_-]?[A-Za-z0-9]{5,}\b", re.I)
URL_RE = re.compile(r"https?://[^\s\"'<>]+", re.I)
CJK_RE = re.compile(r"[\u4e00-\u9fff]")
FORBIDDEN_EMBEDDING_KEYS = {
    "cleanText",
    "cleanTextMasked",
    "content",
    "entities",
    "evidence",
    "evidenceItems",
    "messages",
    "prompt",
    "quoteMasked",
    "rawText",
    "raw_text",
    "sourceText",
    "text",
    "valueMasked",
}
SAFE_URL_HOSTS = {"example", "example.com", "example.org", "example.net", "localhost"}
SAFE_URL_SUFFIXES = (".example", ".test", ".invalid", ".localhost")


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Audit demo cache files for PII leakage and embedding shape.",
    )
    parser.add_argument(
        "--embedding-cache-dir",
        type=Path,
        default=DEFAULT_EMBEDDING_CACHE_DIR,
    )
    parser.add_argument("--llm-cache-dir", type=Path, default=DEFAULT_LLM_CACHE_DIR)
    parser.add_argument(
        "--include-llm-cache",
        action="store_true",
        help="Also scan LLM cache strings for PII. Embedding cache is always scanned.",
    )
    parser.add_argument(
        "--expected-dim",
        type=int,
        default=EXPECTED_EMBEDDING_DIM,
        help="Expected embedding vector length.",
    )
    return parser.parse_args()


def _load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _is_number_list(value: Any) -> bool:
    return isinstance(value, list) and all(isinstance(item, (int, float)) for item in value)


def _walk_json(value: Any, path: str = "$") -> list[tuple[str, Any]]:
    items = [(path, value)]
    if isinstance(value, dict):
        for key, child in value.items():
            items.extend(_walk_json(child, f"{path}.{key}"))
    elif isinstance(value, list):
        for index, child in enumerate(value):
            items.extend(_walk_json(child, f"{path}[{index}]"))
    return items


def _url_is_safe_placeholder(url: str) -> bool:
    if "****" in url:
        return True
    host = (urlparse(url).hostname or "").lower()
    return host in SAFE_URL_HOSTS or host.endswith(SAFE_URL_SUFFIXES)


def _pii_violations(text: str) -> list[dict[str, str]]:
    violations: list[dict[str, str]] = []
    if PHONE_RE.search(text):
        violations.append({"type": "phone", "match": PHONE_RE.search(text).group(0)})
    if EMAIL_RE.search(text):
        violations.append({"type": "email", "match": EMAIL_RE.search(text).group(0)})
    account_match = ACCOUNT_RE.search(text)
    if account_match and "****" not in account_match.group(0):
        violations.append({"type": "unmasked_account", "match": account_match.group(0)})
    for url_match in URL_RE.finditer(text):
        url = url_match.group(0).rstrip(".,;)")
        if not _url_is_safe_placeholder(url):
            violations.append({"type": "url", "match": url})
    return violations


def _audit_json_strings(
    path: Path,
    payload: Any,
    *,
    scan_cjk: bool = False,
) -> list[dict[str, str]]:
    violations: list[dict[str, str]] = []
    for json_path, value in _walk_json(payload):
        if not isinstance(value, str):
            continue
        for violation in _pii_violations(value):
            violations.append(
                {
                    "file": str(path),
                    "jsonPath": json_path,
                    **violation,
                }
            )
        if scan_cjk and CJK_RE.search(value):
            violations.append(
                {
                    "file": str(path),
                    "jsonPath": json_path,
                    "type": "cjk_text",
                    "match": CJK_RE.search(value).group(0),
                }
            )
    return violations


def _audit_forbidden_keys(path: Path, payload: Any) -> list[dict[str, str]]:
    violations: list[dict[str, str]] = []
    for json_path, value in _walk_json(payload):
        if not isinstance(value, dict):
            continue
        for key in sorted(FORBIDDEN_EMBEDDING_KEYS & set(value)):
            violations.append(
                {
                    "file": str(path),
                    "jsonPath": f"{json_path}.{key}",
                    "type": "forbidden_key",
                    "match": key,
                }
            )
    return violations


def _audit_embedding_shape(
    path: Path,
    payload: Any,
    expected_dim: int,
) -> tuple[list[dict[str, str | int]], list[dict[str, str | int]]]:
    violations: list[dict[str, str | int]] = []
    warnings: list[dict[str, str | int]] = []
    embeddings = [
        (json_path, value)
        for json_path, value in _walk_json(payload)
        if json_path.endswith(".embedding") and _is_number_list(value)
    ]
    if not embeddings:
        warnings.append({"file": str(path), "type": "missing_embedding"})
        return violations, warnings
    for json_path, vector in embeddings:
        if len(vector) != expected_dim:
            violations.append(
                {
                    "file": str(path),
                    "jsonPath": json_path,
                    "type": "embedding_dim",
                    "expected": expected_dim,
                    "actual": len(vector),
                }
            )
    return violations, warnings


def _audit_cache_dir(
    cache_dir: Path,
    *,
    expected_dim: int | None = None,
    scan_cjk: bool = False,
    scan_forbidden_keys: bool = False,
) -> dict[str, Any]:
    files = sorted(cache_dir.glob("*.json")) if cache_dir.exists() else []
    violations: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []
    parse_errors: list[dict[str, str]] = []

    for path in files:
        try:
            payload = _load_json(path)
        except (OSError, json.JSONDecodeError) as exc:
            parse_errors.append({"file": str(path), "error": str(exc)})
            continue
        violations.extend(_audit_json_strings(path, payload, scan_cjk=scan_cjk))
        if scan_forbidden_keys:
            violations.extend(_audit_forbidden_keys(path, payload))
        if expected_dim is not None:
            shape_violations, shape_warnings = _audit_embedding_shape(
                path,
                payload,
                expected_dim,
            )
            violations.extend(shape_violations)
            warnings.extend(shape_warnings)

    return {
        "cacheDir": str(cache_dir),
        "filesScanned": len(files),
        "parseErrors": parse_errors,
        "warnings": warnings,
        "violations": violations,
    }


def main() -> int:
    args = _parse_args()
    embedding = _audit_cache_dir(
        args.embedding_cache_dir,
        expected_dim=args.expected_dim,
        scan_cjk=True,
        scan_forbidden_keys=True,
    )
    llm = (
        _audit_cache_dir(args.llm_cache_dir)
        if args.include_llm_cache
        else {
            "cacheDir": str(args.llm_cache_dir),
            "filesScanned": 0,
            "parseErrors": [],
            "warnings": [{"type": "not_scanned", "reason": "pass --include-llm-cache"}],
            "violations": [],
        }
    )
    summary = {
        "ok": not (
            embedding["violations"]
            or embedding["parseErrors"]
            or llm["violations"]
            or llm["parseErrors"]
        ),
        "embeddingCache": embedding,
        "llmCache": llm,
        "violations": [*embedding["violations"], *llm["violations"]],
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2, sort_keys=True))
    return 0 if summary["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
