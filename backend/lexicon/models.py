from __future__ import annotations

from contracts.models import BaseSchema


class LexiconStats(BaseSchema):
    main_lexicon_size: int
    pending_count: int
    lexicon_version: str


class PendingCandidate(BaseSchema):
    slang: str
    frequency: int
    source_intels: list[str]
    contexts: list[str]
    first_seen: str
    last_seen: str


class MainTerm(BaseSchema):
    word: str
    aliases: list[str]


class MergeCandidateRequest(BaseSchema):
    target_word: str


class RejectCandidateRequest(BaseSchema):
    reason: str | None = None


class LexiconReviewResult(BaseSchema):
    action: str
    slang: str
    lexicon_version: str
    target_word: str | None = None
