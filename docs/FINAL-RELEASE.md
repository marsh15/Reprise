# Reprise v1.1.0

Reprise is a finished portfolio project for local use. It retrieves prior messages by date and topic, searches the web for fresh observations, and shows the publication and retrieval dates behind each citation. The demo uses labelled fictional records and opens without provider calls.

## Unreleased fixes (after v1.1.0)

- An answer that is already being written is no longer erased and generated again when the 25-second research deadline passes. The deadline still ends searching, and still applies if the model turns to another search.
- Retrieval dates in answers use your timezone, matching the interface. Before, an answer written after midnight in India, or in the evening in the Americas, named the UTC day, and the citation check marked your correct local date as not found.
- "Published" shows the day the provider stated in every timezone. It could show the day before or after.
- Recall understands "the 3rd of November" and whole months after a preposition: "in October", "during October 2025", "since October". Years can be written "of 2025", "last year" or "this year". A year it cannot read, such as "in October two years ago", leaves the date unresolved instead of guessing. "1.5 weeks ago" is no longer read as five weeks ago.
- An answer cut off by the model's length limit or stopped by a content filter says so, instead of "the model didn't respond".
- A question about the world that names a period, such as "Which React version was released in October?", is no longer refused because of long unrelated chats from that period. Questions about the chats themselves, and named days, still ask you to narrow the request.
- If the conversation you last had open no longer exists, Reprise opens a new one instead of an error that retrying cannot fix. Unsent text moves there.
- The research summary says when searches failed or timed out, without being expanded.
- Retrieval times next to an answer use the timezone in which the question was asked.
- "More sources below" no longer stays under an answer whose sources are all visible.

## v1.1.0 changes

- Recall understands more date phrases: spelled-out counts ("two days ago", "a week ago"), months ("a month ago", read as that calendar month), "last night", "this evening", "tonight" and ISO dates such as 2026-11-03.
- An answer that groups citations, such as [1, 2], now shows its source labels. The citation check, the inline markers and the labels share one marker definition.
- Unsent text stays with its conversation when you open another one. It is kept in memory until the page closes.
- Deleting a conversation that is already gone succeeds, and an older list refresh can no longer bring a deleted conversation back.
- Blank failed attempts are left out of the next model request, because some compatible endpoints reject blank messages.
- Internal failures are logged as `request.failed`, `turn.internal_error` and `recall.failed`, with an error code and no message text. A database error is no longer hidden by a failed rollback.
- Tavily's pay-as-you-go limit (HTTP 433) is reported as a quota problem. Links with an address Reprise will not open render as text. Enter no longer sends while Safari confirms an input-method composition.
- Earlier answers are not rendered again for each streamed token or keystroke.
- A search in progress has its own `pending` status. Conversation loading is one state instead of three flags, the sidebar menu is one state instead of two, and the answer-only step after the research deadline has one code path.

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

See the [README](../README.md#verify) for the 23 December 2026 release checks and reproduction commands. Browser verification uses Chromium with an isolated demo database, and mock evaluations exercise the harness and orchestration. Prior provider results are documented separately. [Historical release report](history/2026-11-14-RELEASE.md) · [Evaluation guide](../evals/README.md)

## Scope and limits

The server is single-user and binds to loopback. New answers require model and search provider credentials. Keyword recall can miss paraphrases. Citation checks compare text in stored excerpts and explicit date roles. Readers assess source quality and decide whether two observations are comparable. [Security design](SECURITY-HARDENING.md) · [Acceptance findings](history/FINAL-ACCEPTANCE.md)
