from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path
from types import ModuleType

import pytest

from backend.lexicon import candidates, review


def _load_cli_module() -> ModuleType:
    script_path = Path(__file__).resolve().parents[2] / "scripts" / "review-lexicon.py"
    spec = importlib.util.spec_from_file_location("review_lexicon_cli", script_path)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_cli_script_imports_when_executed_from_scripts_path(
    tmp_path: Path,
) -> None:
    script_path = Path(__file__).resolve().parents[2] / "scripts" / "review-lexicon.py"
    probe = (
        "import pathlib, runpy, sys; "
        f"script = pathlib.Path({str(script_path)!r}); "
        "sys.path = [str(script.parent)] + "
        "[p for p in sys.path if 'Prompt2Insight' not in p and p != '']; "
        "runpy.run_path(str(script), run_name='review_lexicon_import_probe')"
    )

    result = subprocess.run(
        [sys.executable, "-c", probe],
        cwd=tmp_path,
        text=True,
        capture_output=True,
        check=False,
    )

    assert result.returncode == 0, result.stderr


def test_cli_accepts_candidate_through_shared_review_service(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    cli = _load_cli_module()
    pending = tmp_path / "_pending.json"
    rejected = tmp_path / "_rejected.json"
    version = tmp_path / "_version.json"
    main = tmp_path / "jargon_v0.json"

    pending.write_text(
        json.dumps(
            [
                {
                    "slang": "资料群",
                    "frequency": 2,
                    "source_intels": ["intel-1"],
                    "contexts": ["出现资料群"],
                    "first_seen": "2026-06-06T00:00:00+08:00",
                    "last_seen": "2026-06-06T00:00:00+08:00",
                }
            ],
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    main.write_text(
        json.dumps([{"word": "进群", "aliases": ["拉群"]}], ensure_ascii=False),
        encoding="utf-8",
    )
    version.write_text(json.dumps({"version": "v1"}), encoding="utf-8")

    monkeypatch.setattr(cli, "PENDING_PATH", pending)
    monkeypatch.setattr(cli, "VERSION_PATH", version)
    monkeypatch.setattr(cli, "MAIN_LEXICON_PATH", main)
    monkeypatch.setattr(candidates, "PENDING_PATH", pending)
    monkeypatch.setattr(candidates, "VERSION_PATH", version)
    monkeypatch.setattr(candidates, "MAIN_LEXICON_PATH", main)
    monkeypatch.setattr(review, "REJECTED_PATH", rejected)
    monkeypatch.setattr("builtins.input", lambda _: "a")

    assert cli.main() == 0

    assert json.loads(pending.read_text(encoding="utf-8")) == []
    assert json.loads(version.read_text(encoding="utf-8")) == {"version": "v2"}
    assert {"word": "资料群", "aliases": [], "confirmed": ["资料群"]} in json.loads(
        main.read_text(encoding="utf-8")
    )
