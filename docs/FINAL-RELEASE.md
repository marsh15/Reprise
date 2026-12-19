# Reprise v1.0.4

Reprise is a finished portfolio project for local use. It retrieves prior messages by date and topic, searches the web for fresh observations, and shows the publication and retrieval dates behind each citation. The demo uses labelled fictional records and opens without provider calls.

## v1.0.4 fixes

- Remote model endpoints now require HTTPS. If your provider uses a remote HTTP URL, change `LLM_BASE_URL` to its HTTPS endpoint before starting Reprise. Local HTTP endpoints on localhost, 127.x.x.x and [::1] still work.
- Both server modes set `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `X-Frame-Options: DENY` before request admission. Integration checks cover the page, API and a rejected request.

## v1.0.3 fixes

- Recall keeps contractions and accented words whole. Topic words used to be split on every character outside ASCII letters, digits and underscore, so "don't" became the search term "don" and could pick the wrong dated conversation, and "café" became "caf" and never matched stored history. Topic words are now runs of letters in any script with inner apostrophes kept and a trailing possessive "'s" dropped.
- Dependencies were refreshed within their existing version ranges.

## v1.0.2 fixes

- A refusal reason survives a reload. The classified failure code is saved with the attempt, so reopening a conversation or replaying a request shows the specific message again. Answers that failed before this release keep the generic fallback.
- Dependencies were refreshed within their existing version ranges.

## v1.0.1 fixes

- A refused answer now says why. A rejected API key, a missing model, rate limiting and other provider refusals each get their own message instead of "the model didn't respond", and the server logs a `turn.failed` warning with the error code.
- Sidebar previews show plain text, without Markdown syntax or citation markers.
- The composer shows a character count from 7,000 characters and says when the 8,000-character limit cuts off pasted text.
- The page has a favicon and a description, and the Content Security Policy hashes the built page's inline script at startup instead of using a fixed hash.

## v1.0 release changes

- The conversation header shows the latest visible question date. Wide source rails show when more labels are above or below. Offline demo records display fixture labels without placeholder timings.
- The production server restricts script execution and framing through a Content Security Policy. Both server modes deny framing and cap turn submissions at 64 KiB.
- The repository includes a current walkthrough, desktop and mobile captures, and an MIT license. [Development history](history/)

## Verification

See the [README](../README.md#verify) for the 19 December 2026 release checks and reproduction commands. Browser verification uses Chromium with an isolated demo database, and mock evaluations exercise the harness and orchestration. Prior provider results are documented separately. [Historical release report](history/2026-11-14-RELEASE.md) · [Evaluation guide](../evals/README.md)

## Scope and limits

The server is single-user and binds to loopback. New answers require model and search provider credentials. Keyword recall can miss paraphrases. Citation checks compare text in stored excerpts and explicit date roles. Readers assess source quality and decide whether two observations are comparable. [Security design](SECURITY-HARDENING.md) · [Acceptance findings](history/FINAL-ACCEPTANCE.md)
