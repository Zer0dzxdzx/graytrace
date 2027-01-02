"""案件是大家共用一份，还是每个访客各看各的。"""

from __future__ import annotations

import os


def shared_cases() -> bool:
    """设了 P2I_SHARED_CASES=1 才共用：一个团队在自己的电脑上用。"""
    return os.environ.get("P2I_SHARED_CASES") == "1"
