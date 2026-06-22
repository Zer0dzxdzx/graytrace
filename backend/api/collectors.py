from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import Field

from backend.core.safety import mask_sensitive_text
from contracts.errors import OkResponse
from contracts.models import BaseSchema

router = APIRouter(prefix="/api/collectors")

Category = Literal["im", "social", "forum", "osint"]

PROJECT_ROOT = Path(__file__).resolve().parents[2]
COLLECTED_ROOT = PROJECT_ROOT / "data" / "samples" / "collected"
DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class CollectorSource(BaseSchema):
    key: str
    label: str
    category: Category
    module: str
    compliance_note: str = Field(alias="complianceNote")
    input_hint: str = Field(alias="inputHint")


class CollectorSourcesData(BaseSchema):
    authorized: list[CollectorSource]
    public_osint: list[CollectorSource] = Field(alias="publicOsint")


class CollectorRunSummary(BaseSchema):
    date: str
    item_count: int = Field(alias="itemCount", ge=0)
    fallback_count: int = Field(alias="fallbackCount", ge=0)
    sources: dict[str, str]
    duration_ms: int | None = Field(default=None, alias="durationMs", ge=0)
    generated_at: str | None = Field(default=None, alias="generatedAt")


class CollectorRunsData(BaseSchema):
    runs: list[CollectorRunSummary]


class ItemCollectionMeta(BaseSchema):
    source_platform: str = Field(alias="sourcePlatform")
    source_url_masked: str = Field(alias="sourceUrlMasked")
    collected_at: str = Field(alias="collectedAt")
    collector_method: str = Field(alias="collectorMethod")
    compliance_ref: str = Field(alias="complianceRef")
    license_note: str = Field(alias="licenseNote")


class CollectorRunItem(BaseSchema):
    id: str
    content: str
    source_type: str = Field(alias="sourceType")
    created_at: str = Field(alias="createdAt")
    collection: ItemCollectionMeta


class CollectorRunDetailData(BaseSchema):
    date: str
    generated_at: str | None = Field(default=None, alias="generatedAt")
    items: list[CollectorRunItem]


AUTHORIZED_SOURCES = [
    CollectorSource(
        key="telegram_export",
        label="IM 授权导出 · Telegram Desktop",
        category="im",
        module="backend.collectors.telegram_export",
        complianceNote="用户授权导出 Telegram Desktop JSON；不登录、不绕过、不抓取非授权群组。",
        inputHint="data/imports/telegram/<授权导出文件>.json",
    ),
    CollectorSource(
        key="x_api",
        label="社交平台 · X Recent Search API",
        category="social",
        module="backend.collectors.x_api",
        complianceNote="X 官方 Recent Search API；bearer token 从环境读取（X_BEARER_TOKEN），不硬编码。",
        inputHint="ENV X_BEARER_TOKEN + 查询关键词",
    ),
    CollectorSource(
        key="forum_rss",
        label="论坛 · 标准 RSS 订阅",
        category="forum",
        module="backend.collectors.forum_rss",
        complianceNote="标准 RSS feed + precheck_robots() 校验；不绕过 robots.txt。",
        inputHint="feed URL（需通过 robots.txt 校验）",
    ),
]

PUBLIC_OSINT_SOURCES = [
    CollectorSource(
        key="urlhaus",
        label="URLhaus 恶意 URL 公开订阅",
        category="osint",
        module="backend.collectors.osint_feed",
        complianceNote="URLhaus 公开 CSV 订阅；只取 URL 元数据 + 脱敏存储。",
        inputHint="URLhaus recent CSV",
    ),
    CollectorSource(
        key="cert",
        label="CERT 漏洞通告订阅",
        category="osint",
        module="backend.collectors.osint_feed",
        complianceNote="CERT 公开通告；只保留标题与摘要。",
        inputHint="CERT advisory feed",
    ),
    CollectorSource(
        key="threathunter",
        label="ThreatHunter 公开研究 sitemap",
        category="osint",
        module="backend.collectors.sitemap",
        complianceNote="公开 sitemap.xml；只记录元数据可达性，不抓取正文。",
        inputHint="https://www.threathunter.cn/sitemap.xml",
    ),
]


def _read_json(path: Path) -> dict[str, object]:
    with path.open(encoding="utf-8") as file:
        data = json.load(file)
    if not isinstance(data, dict):
        raise ValueError(f"Expected object JSON at {path}")
    return data


def _run_dirs() -> list[Path]:
    if not COLLECTED_ROOT.exists():
        return []
    return sorted(
        (
            path
            for path in COLLECTED_ROOT.iterdir()
            if path.is_dir() and not path.name.endswith("_cleaned")
        ),
        key=lambda path: path.name,
        reverse=True,
    )


def _index_for(run_dir: Path) -> dict[str, object]:
    return _read_json(run_dir / "_index.json")


def _item_path_for(run_dir: Path, item_file: str) -> Path:
    if Path(item_file).name != item_file:
        raise HTTPException(status_code=422, detail="collector item file must be a file name")

    run_dir_resolved = run_dir.resolve()
    item_path = (run_dir / item_file).resolve()
    if item_path.parent != run_dir_resolved:
        raise HTTPException(status_code=422, detail="collector item file outside run directory")
    return item_path


@router.get(
    "/sources",
    response_model=OkResponse[CollectorSourcesData],
    response_model_by_alias=True,
)
def list_sources() -> OkResponse[CollectorSourcesData]:
    return OkResponse(
        data=CollectorSourcesData(
            authorized=AUTHORIZED_SOURCES,
            publicOsint=PUBLIC_OSINT_SOURCES,
        )
    )


@router.get(
    "/runs",
    response_model=OkResponse[CollectorRunsData],
    response_model_by_alias=True,
)
def list_runs() -> OkResponse[CollectorRunsData]:
    runs = []
    for run_dir in _run_dirs():
        try:
            index = _index_for(run_dir)
        except (OSError, ValueError, json.JSONDecodeError):
            continue
        runs.append(
            CollectorRunSummary(
                date=str(index.get("date", run_dir.name)),
                itemCount=int(index.get("itemCount", 0)),
                fallbackCount=int(index.get("fallbackCount", 0)),
                sources=dict(index.get("sources", {})),
                durationMs=index.get("durationMs"),
                generatedAt=index.get("generatedAt"),
            )
        )
    return OkResponse(data=CollectorRunsData(runs=runs))


@router.get(
    "/runs/{date:path}",
    response_model=OkResponse[CollectorRunDetailData],
    response_model_by_alias=True,
)
def get_run(
    date: str,
) -> OkResponse[CollectorRunDetailData]:
    if not DATE_PATTERN.fullmatch(date):
        raise HTTPException(status_code=422, detail="date must be YYYY-MM-DD")

    run_dir = COLLECTED_ROOT / date
    if not run_dir.exists() or not run_dir.is_dir():
        raise HTTPException(status_code=404, detail="collector run not found")

    index = _index_for(run_dir)
    items = []
    for item_ref in index.get("items", []):
        if not isinstance(item_ref, dict):
            continue
        item_file = item_ref.get("file")
        if not isinstance(item_file, str):
            continue
        item_path = _item_path_for(run_dir, item_file)
        item = _read_json(item_path)
        collection = item.get("_collection", {})
        if not isinstance(collection, dict):
            collection = {}
        items.append(
            CollectorRunItem(
                id=str(item["id"]),
                content=mask_sensitive_text(str(item["content"])),
                sourceType=str(item["sourceType"]),
                createdAt=str(item["createdAt"]),
                collection=ItemCollectionMeta(**collection),
            )
        )

    return OkResponse(
        data=CollectorRunDetailData(
            date=str(index.get("date", date)),
            generatedAt=index.get("generatedAt"),
            items=items,
        )
    )
