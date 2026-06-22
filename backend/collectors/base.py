from __future__ import annotations

import hashlib
from datetime import datetime, timezone
from typing import Protocol
from urllib.parse import urlparse

import httpx
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from backend.core.safety import mask_sensitive_text
from contracts.enums import SourceType
from .compliance import USER_AGENT

DEFAULT_TIMEOUT = 10.0
DEFAULT_HEADERS = {"User-Agent": USER_AGENT}


def make_client(*, timeout: float = DEFAULT_TIMEOUT) -> httpx.Client:
    return httpx.Client(
        timeout=timeout,
        follow_redirects=True,
        headers=DEFAULT_HEADERS,
    )


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def iso_z(value: datetime) -> str:
    normalized = value.astimezone(timezone.utc)
    return normalized.isoformat().replace("+00:00", "Z")


def url_hash(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def mask_source_url(value: str, *, source_platform: str) -> str:
    if source_platform == "urlhaus":
        return f"urlhaus/malicious-url/<{url_hash(value)[:12]}>"
    if source_platform == "telegram_export":
        return f"telegram/export/<{url_hash(value)[:12]}>"

    parsed = urlparse(value)
    domain = parsed.netloc.removeprefix("www.")
    segments = [segment for segment in parsed.path.split("/") if segment]
    if len(segments) > 1:
        prefix = "/" + "/".join(segments[:-1])
    elif segments:
        prefix = "/" + segments[0]
    else:
        prefix = ""
    return f"{domain}{prefix}/<{url_hash(value)[:12]}>"


class CollectionMetadata(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    source_platform: str
    source_url_masked: str
    collected_at: str
    collector_method: str
    compliance_ref: str
    license_note: str
    url_hash: str = Field(exclude=True)


class CollectedItem(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
    )

    id: str
    content: str = Field(min_length=1)
    source_type: SourceType = SourceType.DESENSITIZED
    created_at: datetime
    collection: CollectionMetadata = Field(alias="_collection")
    is_fallback: bool = Field(default=False, exclude=True)

    @classmethod
    def from_source(
        cls,
        *,
        content: str,
        source_platform: str,
        source_url: str,
        collector_method: str,
        compliance_ref: str,
        license_note: str,
        collected_at: datetime | None = None,
        is_fallback: bool = False,
    ) -> CollectedItem:
        timestamp = collected_at or utc_now()
        url_digest = url_hash(source_url)
        return cls(
            id=f"intel-collected-{timestamp:%Y%m%d}-{url_digest[:8]}",
            content=mask_sensitive_text(content),
            source_type=SourceType.DESENSITIZED,
            created_at=timestamp,
            is_fallback=is_fallback,
            collection=CollectionMetadata(
                source_platform=source_platform,
                source_url_masked=mask_source_url(
                    source_url,
                    source_platform=source_platform,
                ),
                collected_at=iso_z(timestamp),
                collector_method=collector_method,
                compliance_ref=compliance_ref,
                license_note=license_note,
                url_hash=url_digest,
            ),
        )

    def api_payload(self) -> dict[str, object]:
        return {
            "content": self.content,
            "sourceType": self.source_type.value,
            "createdAt": iso_z(self.created_at),
        }


class CollectorSource(Protocol):
    name: str
    source_platform: str
    collector_method: str

    def collect(self, limit: int) -> list[CollectedItem]:
        ...


def dedupe_items(items: list[CollectedItem]) -> list[CollectedItem]:
    seen: set[tuple[str, str]] = set()
    unique: list[CollectedItem] = []
    for item in items:
        day = item.created_at.astimezone(timezone.utc).date().isoformat()
        key = (day, item.collection.url_hash)
        if key in seen:
            continue
        seen.add(key)
        unique.append(item)
    return unique
