# Engineering walkthrough

How Reprise works, for an engineer who will change it. [DESIGN.md](../DESIGN.md) gives the short design argument and [adr/](adr/) the individual decisions. This page follows the code.

## Startup

`npm run dev` first runs `scripts/preflight.ts` (Node version, SQLite, FTS5, required configuration), then `src/server/main.ts`. `main()`:

1. validates the environment (`config.ts`) and builds the clock (`clock.ts`; `REPRISE_NOW` freezes it for tests);
2. opens SQLite and applies migrations (`db/db.ts`, `db/schema.ts`). `PRAGMA user_version` counts applied migrations, and a database newer than the code is refused;
3. builds the repository, the turn runner and the turn service by passing dependencies as arguments. There is no container and no global state;
4. starts one HTTP server on `127.0.0.1`. `createGuard` (`requestPolicy.ts`) sees every request before Hono or Vite, checking Host, Origin, `Sec-Fetch-Site` and content type. The API and the client share the port: Vite middleware in development, static files from `dist/` with a content security policy in production.

On SIGINT or SIGTERM the server stops accepting requests, cancels running turns, waits until they are saved, and closes the database.

## One question, end to end

1. **Send.** `Thread.send()` creates a `clientMessageId`, saves the request in session storage (`pendingTurn.ts`) and posts it to `/api/turns`.
2. **Admit.** `app.ts` limits the body to 64 KiB and validates it with zod. `prepare()` in `turns/service.ts` decides whether this is a new message, a retry or a replay of a known id. One conversation runs one turn at a time. The user message is saved before any model call, so a crash cannot lose the question.
3. **Resolve dates.** `resolveDates()` (`time/resolve.ts`) turns phrases such as "last Tuesday" or "in October 2025" into calendar dates in the asker's timezone. An ambiguous phrase yields several candidates, newest first.
4. **Recall.** `recall()` (`memory/recall.ts`) looks up those dates through `messages.local_date` and the topic through FTS5. A topic match decides between ambiguous dates, and the assumption is recorded. `boundRecallPacket()` (`memory/context.ts`) then trims to about 24,000 characters in a fixed order, noting every omission.
5. **Research loop.** `createRunTurn()` (`agent/runTurn.ts`) calls the model up to four times. `modelStep.ts` reads one streamed response. `researchRound.ts` runs its `web_search` calls in parallel inside the limits in `budget.ts`.
6. **Register evidence.** `sourceRegistry.ts` gives every result its own marker, `[1]`, `[2]` and so on. The same URL retrieved twice is two observations.
7. **Check citations.** `citations.ts` compares numbers and dates in each cited sentence with the cited excerpts. If something fails and time remains, the model gets one chance to revise. The revision is used only if it passes and keeps every verified reference.
8. **Commit.** `repo.insertAssistantTurn()` writes the answer, searches, sources and citations in one transaction. Only then does the browser receive `turn.completed`.
9. **Reconcile.** The client applies server-sent events through `chatReducer` (`client/state.ts`), then reloads from SQLite. The stream is a preview; the database is the truth.

## Where the logic lives

| Concern | File |
| --- | --- |
| Date phrases | `src/server/time/resolve.ts` |
| What is remembered for a question | `src/server/memory/recall.ts`, `context.ts` |
| Model loop, deadlines, cancellation | `src/server/agent/runTurn.ts`, `modelStep.ts` |
| Search limits and tool results | `src/server/agent/researchRound.ts`, `budget.ts` |
| Citation checks | `src/server/agent/citations.ts` |
| Idempotency, retries, deletion | `src/server/turns/service.ts` |
| SQL | `src/server/db/repo.ts` |
| Contracts shared by both sides | `src/shared/` |

## Persistence

`messages` stores the UTC instant, the timezone and the local date at the time of writing. Storing `local_date` makes "what did I ask on 3 November" an index lookup, and keeps old answers on their original day after the user travels. `messages_fts` is an external-content FTS5 table kept current by triggers. `searches`, `sources` and `citations` form the evidence ledger; a source's `excerpt` is exactly what the model saw. Deleting a conversation cascades through all of them.

## Failures

| Failure | Behaviour |
| --- | --- |
| Research takes 25 seconds | Searching ends and the model answers with what it has. An answer already being written continues, up to its own 60 seconds. |
| One search fails or times out | The model is told. The research summary shows it even when collapsed. |
| User presses Stop, or the browser disconnects | The partial answer is saved as `interrupted` and can be retried. |
| Provider error, length limit or content filter | Saved as `failed`, with a specific reason (`shared/failure.ts`). |
| Response lost after sending | The request stays in session storage. Recovery sends the same id, so nothing is duplicated. |
| Recall query fails | The turn continues with "memory unavailable this turn", and no partial memory is shown. |
| Matching history too large | Topic matches, sources and long answers are trimmed first. For a question about the world, turns from a named period that do not mention its topic go next. If it still does not fit, Reprise asks the user to narrow the question. |

## Why it is built this way

- **Recall is code, not a tool.** The model cannot forget to look, and the same question finds the same records. Paraphrases can be missed. ([ADR 1](adr/0001-strict-one-tool-recall-in-code.md))
- **Raw records, no summaries.** Rechecking an old answer needs the original words and evidence. ([ADR 2](adr/0002-evidence-ledger-raw-records-authoritative.md))
- **Citation checks are deterministic.** They are quick and repeatable, but they show that a number appears in the source, not that the sentence is true. ([ADR 3](adr/0003-deterministic-citation-check.md))
- **Built-in SQLite, one process.** There is no service to run, and no scaling beyond one user. ([ADR 5](adr/0005-node-sqlite-node24.md))

Embeddings, a second verifying model, multi-agent pipelines, an agent framework and Next.js were considered and rejected; DESIGN.md gives the reasons.

## Limits

One user and one process, no authentication, English date phrases, keyword recall, excerpts rather than whole pages, and no resumable streams. Offline tests prove the mechanics, not the quality of a live model's answers.

## Changing it safely

- **A new date phrase:** add a row to `tests/unit/resolve.test.ts` first, plus a sentence that must *not* match. A false match makes Reprise look up the wrong day.
- **A schema change:** append a migration to the array in `db/schema.ts`. Never edit an existing one.
- **A new event:** extend `turnEventSchema` in `src/shared/types.ts`, then handle it in `client/state.ts`. The client parses events with the same schema.
- **A limit:** change `budget.ts` and the README paragraph that states it.
- **The turn loop:** test with `scriptedLlm` and `fakeSearch` (`tests/helpers/`). They exercise the real SDK stream parser without a network.

Run the commands under [Verify](../README.md#verify). They need no keys. `npx tsx tests/helpers/qualityPreview.ts` serves the real interface on port 5173 with scripted providers and an in-memory database.

## Changes made in the 23 December 2026 audit

[FINAL-RELEASE.md](FINAL-RELEASE.md) lists the user-visible effects. The reasons:

- **Deadline.** One signal ended both searching and writing, so an answer the reader was watching could be erased at 25 seconds and written again. `runTurn.ts` now tracks whether the step is writing.
- **Timezones.** Retrieval times went to the model and citation check in UTC while the interface used local time, so a correct local date could be flagged as wrong. `localInstant()` is now used in the context, tool results, source index and registry. Stored instants remain UTC.
- **Date phrases.** "In October" was ignored, so a question about a month recalled by keyword only. Adding months created two new risks: matching ordinary words, and guessing a year. Months therefore need a preposition, and a year Reprise cannot read leaves the phrase unresolved.
- **Period recall.** Unrelated long chats from a month could force a refusal. They are now dropped, with a note, when the question is about the world. Named days, and questions about the chats themselves (`asksAboutHistory()` in `recall.ts`), still ask for clarification.
- **Missing conversation.** A remembered conversation that no longer exists opens a new one, and `client/drafts.ts` moves unsent text there.
