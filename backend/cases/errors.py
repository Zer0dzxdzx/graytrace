"""案件里会出的错。文字直接给人看，接口层只负责换成对应的状态码。"""

from __future__ import annotations


class CaseError(Exception):
    status_code: int


class CaseNotFound(CaseError):
    """没有、删掉了、或者是别人的，回答都一样，不让人试出别人的编号。"""

    status_code = 404

    def __init__(self) -> None:
        super().__init__("没有这个案件")


class CaseConflict(CaseError):
    status_code = 409


class CaseTooLarge(CaseError):
    status_code = 413


class InvalidCase(CaseError):
    status_code = 422


class CaseBusy(CaseError):
    """同时在写的人太多，等了很久也没轮到。"""

    status_code = 503

    def __init__(self) -> None:
        super().__init__("现在用的人太多，没存上，请稍等一下再试")
