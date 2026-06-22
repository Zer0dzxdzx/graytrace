from __future__ import annotations

from enum import StrEnum
from typing import Any, Generic, Literal, TypeVar

from pydantic import Field

from .models import BaseSchema

T = TypeVar("T")


class ErrorCode(StrEnum):
    """Stable API error codes."""

    INVALID_INPUT = "INVALID_INPUT"
    UNAUTHORIZED_SOURCE = "UNAUTHORIZED_SOURCE"
    REDACTION_REQUIRED = "REDACTION_REQUIRED"
    NOT_FOUND = "NOT_FOUND"
    INTERNAL_ERROR = "INTERNAL_ERROR"


INVALID_INPUT = ErrorCode.INVALID_INPUT.value
UNAUTHORIZED_SOURCE = ErrorCode.UNAUTHORIZED_SOURCE.value
REDACTION_REQUIRED = ErrorCode.REDACTION_REQUIRED.value
NOT_FOUND = ErrorCode.NOT_FOUND.value
INTERNAL_ERROR = ErrorCode.INTERNAL_ERROR.value


class ErrorDetail(BaseSchema):
    """Machine-readable API error detail."""

    code: ErrorCode
    message: str = Field(min_length=1)
    details: dict[str, Any] | None = None


class OkResponse(BaseSchema, Generic[T]):
    """Successful API envelope."""

    ok: Literal[True] = True
    data: T
    error: None = None


class ErrResponse(BaseSchema):
    """Failed API envelope."""

    ok: Literal[False] = False
    data: None = None
    error: ErrorDetail
