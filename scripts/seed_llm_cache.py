from __future__ import annotations

import argparse
import hashlib
import json
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

# 注意：.env 在 main() 里加载，不在模块导入期——否则 import 本模块（如 pytest 收集
# test_seed_llm_cache）会把 .env 灌进 os.environ 污染整个 session。backend.* 在导入期
# 不读 os.environ（resolve_llm_model 是运行期函数），故此处导入无需先加载 .env。

from backend.agents import classify_extract, report_generate
from backend.core.llm import (
    DEFAULT_CACHE_DIR,
    call_llm,
    create_openai_client,
    hash_input,
    load_cache,
    save_cache,
)
from backend.core.safety import mask_sensitive_text, mask_sensitive_text_with_flags
from contracts.enums import RedactionStatus
from contracts.models import CleanIntel

DEFAULT_SAMPLES_PATH = PROJECT_ROOT / "data" / "samples" / "v0" / "v0.json"


@dataclass(frozen=True)
class SeedSummary:
    planned: int
    written: int
    cache_dir: Path


def _load_samples(samples_path: Path) -> list[dict[str, Any]]:
    payload = json.loads(samples_path.read_text(encoding="utf-8"))
    if not isinstance(payload, list):
        raise ValueError(f"samples file must contain a JSON array: {samples_path}")
    if not all(isinstance(item, dict) for item in payload):
        raise ValueError(f"samples file must contain JSON objects only: {samples_path}")
    for index, item in enumerate(payload):
        if not isinstance(item.get("content"), str) or not item["content"]:
            raise ValueError(f"sample at index {index} must include string content")
    return payload


def filter_samples_by_intel_ids(
    samples: list[dict[str, Any]],
    intel_ids: list[str] | None,
) -> list[dict[str, Any]]:
    if not intel_ids:
        return samples
    requested = set(intel_ids)
    selected = [sample for sample in samples if str(sample.get("id", "")) in requested]
    missing = sorted(requested - {str(sample.get("id", "")) for sample in selected})
    if missing:
        raise ValueError(f"unknown intel ids: {', '.join(missing)}")
    return selected


def _mask_sensitive_text(value: str) -> str:
    return mask_sensitive_text(value)


def _sanitize_json(value: Any) -> Any:
    if isinstance(value, str):
        return _mask_sensitive_text(value)
    if isinstance(value, list):
        return [_sanitize_json(item) for item in value]
    if isinstance(value, dict):
        return {
            key: _sanitize_json(item)
            for key, item in value.items()
            if key not in {"content", "rawContent", "raw_text", "rawText", "rawPrompt"}
        }
    return value


def _safe_id(prefix: str, value: str) -> str:
    digest = hashlib.sha256(value.encode("utf-8")).hexdigest()[:16]
    return f"{prefix}-{digest}"


def _clean_intel_from_sample(sample: dict[str, Any], index: int) -> CleanIntel:
    sample_fingerprint = json.dumps(
        {
            "index": index,
            "id": sample.get("id", ""),
            "content": sample.get("content", ""),
        },
        ensure_ascii=False,
        sort_keys=True,
    )
    sample_id = _safe_id("sample", sample_fingerprint)
    masked_text, pii_flags = mask_sensitive_text_with_flags(str(sample.get("content", "")))
    return CleanIntel(
        id=f"clean-{sample_id}",
        raw_intel_id=sample_id,
        clean_text_masked=masked_text,
        redaction_status=(
            RedactionStatus.REDACTED
            if masked_text != sample.get("content", "")
            else RedactionStatus.NOT_REQUIRED
        ),
        pii_flags=pii_flags,
    )


def _llm_prompt(clean_text_masked: str) -> str:
    return classify_extract._llm_prompt(clean_text_masked)


def _llm_model() -> str:
    return classify_extract.resolve_llm_model()


def _report_llm_model() -> str:
    return report_generate.resolve_llm_model()


def _cache_key_for_clean_intel(clean_intel: CleanIntel) -> str:
    return hash_input(
        _llm_prompt(clean_intel.clean_text_masked),
        _llm_model(),
        {"temperature": 0},
    )


def _cache_key_for_report(
    entities: list[Any],
    risk_findings: list[Any],
    evidence_items: list[Any],
) -> str:
    return hash_input(
        report_generate._llm_prompt(
            entities=entities,
            risk_findings=risk_findings,
            evidence_items=evidence_items,
        ),
        _report_llm_model(),
        {"temperature": 0},
    )


def _sanitize_response_content(content: Any) -> Any:
    if isinstance(content, str):
        return _mask_sensitive_text(content)
    if isinstance(content, list):
        return [_sanitize_json(item) for item in content]
    return content


class _SanitizedMessage:
    def __init__(self, content: Any) -> None:
        self.content = _sanitize_response_content(content)


class _SanitizedChoice:
    def __init__(self, choice: Any) -> None:
        self.message = _SanitizedMessage(choice.message.content)


class _SanitizedResponse:
    def __init__(self, response: Any) -> None:
        self.choices = [_SanitizedChoice(choice) for choice in response.choices]
        self.model = getattr(response, "model", _llm_model())
        self.usage = getattr(response, "usage", None)


class _SanitizingCompletions:
    def __init__(self, parent: "_SanitizingClient") -> None:
        self._parent = parent

    def create(self, **kwargs: Any) -> _SanitizedResponse:
        return _SanitizedResponse(self._parent.inner.chat.completions.create(**kwargs))


class _SanitizingChat:
    def __init__(self, parent: "_SanitizingClient") -> None:
        self.completions = _SanitizingCompletions(parent)


class _SanitizingClient:
    def __init__(self) -> None:
        self._inner: Any | None = None
        self.chat = _SanitizingChat(self)

    @property
    def inner(self) -> Any:
        if self._inner is None:
            self._inner = create_openai_client()
        return self._inner


def _run_classify_extract(
    clean_intels: list[CleanIntel],
    cache_dir: Path,
) -> None:
    client = _SanitizingClient()
    for clean_intel in clean_intels:
        call_llm(
            _llm_prompt(clean_intel.clean_text_masked),
            _llm_model(),
            cache_dir=cache_dir,
            client=client,
            allow_network=True,
            temperature=0,
        )


def _run_report_generate(
    *,
    entities: list[Any],
    risk_findings: list[Any],
    evidence_items: list[Any],
    cache_dir: Path,
) -> None:
    client = _SanitizingClient()
    call_llm(
        report_generate._llm_prompt(
            entities=entities,
            risk_findings=risk_findings,
            evidence_items=evidence_items,
        ),
        _report_llm_model(),
        cache_dir=cache_dir,
        client=client,
        allow_network=True,
        temperature=0,
    )


def _postprocess_cache_file(clean_intel: CleanIntel, cache_dir: Path) -> None:
    key = _cache_key_for_clean_intel(clean_intel)
    payload = load_cache(key, cache_dir)
    if payload is None:
        raise RuntimeError(f"classify_extract did not write LLM cache key: {key}")
    sanitized_payload = _sanitize_json(payload)
    try:
        classify_extract._parse_llm_payload(sanitized_payload)
    except Exception as error:
        (Path(cache_dir) / f"{key}.json").unlink(missing_ok=True)
        raise RuntimeError(f"unparseable LLM cache payload for key: {key}") from error
    save_cache(key, sanitized_payload, cache_dir)


def _postprocess_report_cache_file(
    *,
    entities: list[Any],
    risk_findings: list[Any],
    evidence_items: list[Any],
    cache_dir: Path,
) -> None:
    key = _cache_key_for_report(entities, risk_findings, evidence_items)
    payload = load_cache(key, cache_dir)
    if payload is None:
        raise RuntimeError(f"report_generate did not write LLM cache key: {key}")
    sanitized_payload = _sanitize_json(payload)
    try:
        _, id_by_alias = report_generate._evidence_aliases(evidence_items)
        report_generate._parse_llm_report(sanitized_payload, id_by_alias)
    except Exception as error:
        (Path(cache_dir) / f"{key}.json").unlink(missing_ok=True)
        raise RuntimeError(f"unparseable report LLM cache payload for key: {key}") from error
    save_cache(key, sanitized_payload, cache_dir)


def _process_sample(
    sample: dict[str, Any],
    index: int,
    cache_dir: Path,
) -> None:
    clean_intel = _clean_intel_from_sample(sample, index)
    _run_classify_extract(
        [clean_intel],
        cache_dir,
    )
    _postprocess_cache_file(clean_intel, cache_dir)
    entities, risk_findings, evidence_items = classify_extract.run(
        [clean_intel],
        llm_enabled=True,
        llm_allow_network=False,
        llm_model=_llm_model(),
        llm_cache_dir=cache_dir,
    )
    _run_report_generate(
        entities=entities,
        risk_findings=risk_findings,
        evidence_items=evidence_items,
        cache_dir=cache_dir,
    )
    _postprocess_report_cache_file(
        entities=entities,
        risk_findings=risk_findings,
        evidence_items=evidence_items,
        cache_dir=cache_dir,
    )


def seed_cache(
    *,
    samples_path: str | Path = DEFAULT_SAMPLES_PATH,
    cache_dir: str | Path = DEFAULT_CACHE_DIR,
    dry_run: bool = False,
    intel_ids: list[str] | None = None,
) -> SeedSummary:
    samples_file = Path(samples_path)
    output_dir = Path(cache_dir)
    samples = filter_samples_by_intel_ids(_load_samples(samples_file), intel_ids)
    if dry_run:
        return SeedSummary(planned=len(samples), written=0, cache_dir=output_dir)

    written = 0
    for index, sample in enumerate(samples):
        _process_sample(sample, index, output_dir)
        written += 1
    return SeedSummary(planned=len(samples), written=written, cache_dir=output_dir)


def main() -> int:
    # CLI 入口：seed 的 cache key 依赖 LLM_MODEL，运行前必须加载 .env。
    load_dotenv(PROJECT_ROOT / ".env")
    parser = argparse.ArgumentParser(description="Seed sanitized demo LLM cache files.")
    parser.add_argument("--samples", type=Path, default=DEFAULT_SAMPLES_PATH)
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE_DIR)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument(
        "--intel-ids",
        default="",
        help="Comma-separated intel ids to seed, for example intel-031,intel-032",
    )
    args = parser.parse_args()

    intel_ids = [item.strip() for item in args.intel_ids.split(",") if item.strip()]
    summary = seed_cache(
        samples_path=args.samples,
        cache_dir=args.cache_dir,
        dry_run=args.dry_run,
        intel_ids=intel_ids or None,
    )
    print(
        json.dumps(
            {
                "planned": summary.planned,
                "written": summary.written,
                "cacheDir": str(summary.cache_dir),
            },
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
