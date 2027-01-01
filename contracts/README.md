# Contracts v0

`contracts/` holds the core models (intel, evidence, entities, relations, risk
findings, report) shared by backend, frontend, demo data, and acceptance tests.
Payloads that belong to a single endpoint, such as the analysis result, cases,
and the slang lexicon, are defined next to the code that serves them
(`backend/api/`, `backend/cases/`, `backend/lexicon/`) and written by hand on
the frontend, mostly in `frontend/src/api/`.

## Version

Current frozen version: `0.1.0`.

Breaking contract changes must bump `CONTRACT_VERSION` in both
`contracts/__init__.py` and `contracts/generated/types.ts`.

## Security Rules

Intel text is untrusted input.

1. Never place intel text in a system prompt.
2. Never auto-visit URLs found in intel text; extract and redact them as strings.
3. Never render LLM output directly as HTML.
4. Bind every generated conclusion to `EvidenceItem`.
5. Treat prompt-injection phrases as source text only.
6. Redact accounts, group IDs, phone numbers, emails, and URLs before display.
7. Do not output reusable abuse tutorials, attack steps, bypass methods, or tool links.

## RawIntel Layers

`RawIntelImportRequest` is the public ingestion request and may contain raw
`content`. It does not accept `sourcePolicy`; the backend must assign that after
compliance checks.

`RawIntelCreate` is a backend create payload after the compliance step has
assigned `sourcePolicy`. Do not use it as the public ingestion request shape.

`RawIntelInternal` is backend-only and may temporarily hold raw `content` while
the compliance-cleaning step runs. Do not export this model to frontend code or
return it from public API handlers.

`RawIntelPublic` is the only safe API response shape for imported raw intel. It
contains `contentSummaryMasked` and intentionally has no `content` field.

## API Envelope

Successful response:

```json
{
  "ok": true,
  "data": {
    "id": "intel-001",
    "contentSummaryMasked": "账号与链接已脱敏",
    "sourceType": "public_sample",
    "sourcePolicy": "allowed",
    "createdAt": "2026-05-20T10:00:00Z"
  },
  "error": null
}
```

Failed response:

```json
{
  "ok": false,
  "data": null,
  "error": {
    "code": "INVALID_INPUT",
    "message": "bad input",
    "details": null
  }
}
```

## TypeScript Types

Frontend code should import public API types from `contracts/generated/types.ts`.
Internal-only Python models such as `RawIntelInternal` are intentionally omitted.

The v0 artifact was generated with explicit public exports from the Pydantic
models. Re-run generation after any Python contract change:

```bash
uvx pydantic-to-typescript \
  --module contracts.models \
  --module contracts.errors \
  --exclude RawIntelInternal \
  --output contracts/generated/types.ts
```

Then run:

```bash
uv run pytest backend/tests/test_contracts_v0.py
```

If the generator CLI changes its flags, keep the same rule: export public
camelCase contracts and response envelopes, and do not export `RawIntelInternal`.

## Mock Data

`contracts/mock/AnalysisResponse.json` is safe frontend fixture data. It uses
camelCase fields and masked source snippets only.
