from __future__ import annotations

import traceback
from pathlib import Path


def where_it_broke(error: Exception) -> str:
    """错误的种类和位置，写日志用。错误信息不要：里面可能带着消息原文。"""
    at = traceback.extract_tb(error.__traceback__)[-1]
    return f"{type(error).__name__} at {Path(at.filename).name}:{at.lineno}"
