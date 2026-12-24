# Reprise: time, memory and evidence

Reprise is a local chat agent for past conversations and changing web information. Answers are dated observations: what was said and the evidence available then.

## Execution

```text
Browser -> validated turn -> SQLite user record -> date resolution + recall
        -> one model <-> web_search -> streamed answer -> citation checks
        -> atomic answer + evidence commit -> browser reconciles from SQLite
```

Code resolves supported English dates in the user's IANA timezone and retrieves raw turns through local-date indexes and FTS5. Topic-matching history selects ambiguous candidates with an explicit assumption. The model receives recent messages, bounded recalled turns and observations, a conversation index and history start. Missing history is explicit; the prompt forbids fabricated memories and searching for private conversations. Compliance remains probabilistic.

One model chooses searches, compares evidence and writes. Its only tool is `web_search`, with up to three search rounds, five queries per round and ten per turn. Searches have eight seconds each inside a 25-second research deadline. That deadline ends searching: an answer already streaming continues under the 60-second answer limit, unless the model turns to another tool call. The turn has up to four model calls. If a draft has citation issues and time and a call remain, the same model can revise the draft without tools. The revision replaces the draft only if it clears the mechanical checks and preserves verified references. Exhaustion permits an answer-only step with a separate provider timeout. Tool calls reset drafts. Cancellation persists interrupted attempts, request identities support replay, and retries reuse the user message. A transaction saves the answer and ledger before announcing completion.

## Consequential decisions

Calendar arithmetic and retrieval belong in code for reproducibility and inspection, though keyword recall can miss paraphrases. Original timestamped messages establish what was said; summaries never replace them. Fresh retrieval creates a distinct observation with its own identity, excerpt and retrieval time. Publication and effective dates remain separate facts.

Each immutable observation gets a citation marker, including repeated URLs. An explicit reference index helps the model preserve source identities. Code flags unknown markers, missing numerical/date tokens and explicit mismatches against known source subjects; table cells are checked separately. Publication/retrieval metadata supports only named date roles. Retrieval times are stored in UTC and given to the model and the check in the asker's timezone, so an answer names the same day the interface shows. Publication days are shown as the provider stated them. These warnings do not establish meaning, source quality, arithmetic or complete attribution. The UI discloses these limits.

Change classification remains a model judgment under explicit rules: a source establishing and dating a change supports **verified change**; differing past/current observations support **observed difference**. Matching observations establish only checked attributes; missing/conflicting evidence requires uncertainty. Prices require comparable tiers, units, seats, currencies and billing commitments.

## Alternatives and limits

Routers, multi-agent pipelines and a second-model verifier add calls and failure points without demonstrated benefit here. Embeddings add retrieval machinery; summaries lose provenance. Model-native search hides evidence needed for the ledger and replay. A framework would obscure the small bounded loop; Next.js adds conventions without a needed capability. Built-in SQLite avoids a database service and native npm addon.

Accepted limits: single user/process, no authentication, English date rules, bounded keyword recall, excerpt-only evidence, no resumable streams, and possible model mistakes. Offline tests and scripted scenarios validate mechanics, not conversational quality. Live providers work. The final one-run real-model evaluation did not pass every scenario, and the remaining limits are recorded in `docs/history/FINAL-ACCEPTANCE.md`. The runtime model is `gpt-6-luna`, a practical choice, not a benchmark winner.

With another week: first resolve live failures and complete human review, then prioritize structured price observations, archived evidence and paraphrase recall.
