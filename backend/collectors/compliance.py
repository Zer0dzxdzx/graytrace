from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser

import httpx

USER_AGENT = "Prompt2InsightCollector/0.1"


class ComplianceViolation(RuntimeError):
    pass


@dataclass(frozen=True)
class ComplianceCheck:
    base_url: str
    target_path: str
    source_license: str


def _robots_url(base_url: str) -> str:
    parsed = urlparse(base_url)
    return f"{parsed.scheme}://{parsed.netloc}/robots.txt"


def _fetched_at() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def precheck_robots(client: httpx.Client, check: ComplianceCheck) -> str:
    robots_url = _robots_url(check.base_url)
    response = client.get(robots_url, timeout=5.0, headers={"User-Agent": USER_AGENT})
    if response.status_code == 404:
        robots_text = ""
    else:
        response.raise_for_status()
        robots_text = response.text

    parser = RobotFileParser()
    parser.parse(robots_text.splitlines())
    if not parser.can_fetch(USER_AGENT, check.target_path):
        raise ComplianceViolation(
            f"robots.txt disallows {check.target_path} for {USER_AGENT}"
        )

    fetched_at = _fetched_at()
    status_note = "not found, treated as empty policy" if response.status_code == 404 else "fetched"
    return (
        f"robots.txt {status_note} {fetched_at} 允许 {check.target_path}; "
        f"License: {check.source_license}"
    )
