# Reprise

Reprise is a local research chat that recalls past conversations and checks current web evidence. It resolves dates such as “last Tuesday” in your timezone, then uses SQLite full-text search and local dates to find the original messages. Fresh search results and earlier sources appear as separately dated observations.

**Status:** Complete at v1.1.0. No active maintenance planned.

[Quickstart](#quickstart) · [Try the demo](#try-the-demo) · [Architecture](#architecture) · [Verification](#verify) · [Privacy and limits](#privacy-and-limits)

## Reprise in action

[![Reprise desktop walkthrough poster showing a dated question and its demo source labels](docs/assets/reprise-demo-poster.jpg)](https://github.com/marsh15/Reprise/releases/download/v1.0.0/reprise-demo.mp4)

The silent walkthrough opens a saved demo conversation, inspects its source labels and research ledger, and switches to dark mode. All examples are fictional. [Download the MP4](docs/assets/reprise-demo.mp4?raw=true)

<details>
<summary>Desktop and mobile screenshots</summary>

![Reprise desktop in light mode](docs/assets/reprise-desktop-light.png)

![Reprise desktop in dark mode](docs/assets/reprise-desktop-dark.png)

<img src="docs/assets/reprise-mobile.png" alt="Reprise mobile conversation in light mode" width="390">

</details>

## Quickstart

Use Node.js 24 or newer with built-in SQLite and FTS5. The repository pins Node 24 for local setup.

```bash
git clone https://github.com/marsh15/Reprise.git
cd Reprise
nvm install && nvm use
npm ci
cp .env.example .env
```

Set `LLM_API_KEY` and `TAVILY_API_KEY` in `.env`, then run `npm run dev` and open [localhost:5173](http://localhost:5173). Preflight checks the Node version, SQLite, FTS5 and required configuration. `/api/health` reports app readiness. Run `npm run smoke:llm` to verify model compatibility with your account.

To inspect seeded history offline, use non-empty placeholder keys and follow [Try the demo](#try-the-demo). New answers require valid provider credentials. The offline test suite, mock evaluations and seed command work without keys.

### Configuration

Shell environment variables override `.env`. Keep provider keys server-side and out of Git. [.env.example](.env.example)

| Variable | Default | Purpose |
| --- | --- | --- |
| `LLM_API_KEY` | Required | Model endpoint credentials |
| `TAVILY_API_KEY` | Required | Web search credentials |
| `LLM_BASE_URL` | `https://api.openai.com/v1` | OpenAI-compatible Chat Completions endpoint. Remote providers require HTTPS. HTTP is allowed on localhost, 127.x.x.x and [::1]. |
| `LLM_MODEL` | `gpt-6-luna` | Chat model with streaming and function calling |
| `LLM_REASONING_EFFORT` | Provider-dependent | Optional `none`, `low`, `medium` or `high`. OpenAI's Luna and Sol use `none` for this tool path. |
| `PORT` | `5173` | Loopback server port |
| `REPRISE_DB_PATH` | `./data/reprise.db` | SQLite file. Run one server per file. |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` |
| `REPRISE_NOW` | System clock | Test-only ISO timestamp with offset. A banner appears when active. |
| `OPENROUTER_API_KEY` | Unset | Optional evaluation credential. See the [evaluation guide](evals/README.md). |

For production mode, run `npm run build` followed by `npm start`. Keep dev dependencies installed because the server entry runs through `tsx`. The server binds to `127.0.0.1` in both modes.

## Try the demo

Seed the four `[Demo]` conversations before you start the server. Change the timezone to your own IANA timezone.

```bash
npm run seed:demo -- --tz Asia/Kolkata
npm run dev
```

1. Open a demo conversation to inspect its original messages and source observations.
2. With a working model key, ask “What did we talk about yesterday?” Follow a recall chip to the original message.
3. With both keys configured, ask “On Monday we shortlisted five CRM tools. Has pricing changed since?” Expand the research summary and inspect a citation. A hollow ring marks a preserved observation, and a filled dot marks a search from this answer. Demo figures illustrate the workflow and carry a fixture label.

Enter sends, Shift+Enter adds a line, and Stop or Esc interrupts generation. Retry reuses the latest question if its answer is incomplete and preserves previous attempts. Switching conversations or reloading disconnects the active stream. `npm run seed:demo -- --reset-fixtures` replaces entire demo conversations, including any messages added to them.

Conversations initially show the latest 40 messages. Use **Load older messages** for earlier history or follow a recall chip directly to its original message. **Back to latest** returns to the current end of an older conversation view.

## Architecture

![Excalidraw diagram showing the React client, Node request admission and Hono API, turn orchestration, SQLite recall and evidence, and model and Tavily boundaries](docs/assets/reprise-architecture.svg)

[Open the full-size diagram](docs/assets/reprise-architecture.svg) · [PNG](docs/assets/reprise-architecture.png) · [Editable Excalidraw scene](docs/diagrams/reprise-architecture.excalidraw). Import the scene into [Excalidraw](https://excalidraw.com), or update the [scene definition](docs/diagrams/architecture.scene.mjs) and regenerate the exports with the [diagram build script](docs/diagrams/build.mjs).

1. A loopback Node listener checks requests before dispatching to the Hono API or to the UI. Vite serves the UI in development, and `dist/` serves it in production.
2. The turn service saves the user message before calling the model. It allows one active turn per conversation and uses request IDs to replay saved attempts.
3. Code resolves supported English dates and builds a recall packet from SQLite. The packet carries recent messages, relevant past turns and historical sources into the model call.
4. The model can call `web_search`, which sends queries to Tavily. The server registers each retrieval as a source observation with its own ID and citation marker, including repeat visits to the same URL.
5. The server checks citation markers, figures, and publication or retrieval dates. A buffered correction can replace a draft when the check and remaining budget permit it. The assistant answer and its evidence commit together before the terminal SSE event.

### Repository layout

| Path | Responsibility |
| --- | --- |
| [`src/client/`](src/client/) | React conversation UI, streaming client and evidence presentation |
| [`src/server/`](src/server/) | Node listener, Hono API, request policy, configuration and clock |
| [`src/server/turns/`](src/server/turns/) | Turn lifecycle, retry, replay and cancellation |
| [`src/server/agent/`](src/server/agent/) | Model loop, search budget, observation registry and citation checks |
| [`src/server/memory/`](src/server/memory/) and [`time/`](src/server/time/) | Local recall and timezone-aware date resolution |
| [`src/server/db/`](src/server/db/) | SQLite schema, FTS5 and storage transactions |
| [`src/server/llm/`](src/server/llm/) and [`search/`](src/server/search/) | Chat Completions and Tavily adapters |
| [`src/shared/`](src/shared/) | Zod schemas and browser/server contracts |
| [`tests/`](tests/) and [`evals/`](evals/) | Unit and integration tests, fixtures, scenario replays and model comparison |
| [`scripts/`](scripts/) and [`docs/`](docs/) | Preflight, demo seed, provider smoke, architecture and design history |

## Verify

```bash
npm run typecheck
npm test
npm run build
REPRISE_TEST_PRODUCTION=1 npx vitest run tests/integration/server.test.ts
npm run eval -- --mock
npm run eval -- --mock --only R1,R2,R3
```

These checks run offline and use deterministic model and search fixtures. Mock results measure the harness and orchestration. CI runs the same checks on Node 24 and 26. [CI workflow](.github/workflows/verify.yml)

The 23 December 2026 check of v1.1.0 plus the unreleased fixes passed type checking, all 925 tests across 50 files, the production build and server smoke, all 23 mock scenarios, and the three targeted recall scenarios on Node 26.10.0. The production dependency audit reported zero vulnerabilities.

For provider checks, use the following commands with valid credentials. They consume provider credits.

```bash
npm run smoke:llm
npm run eval -- --max-completion-tokens 1600
npm run eval -- --live --only C1,D1,F1 --max-completion-tokens 1600
```

The 28 November 2026 release verification recorded a 3/3 live smoke and a live-model replay of checked-in synthetic search fixtures at 11/11 P0 and 10/12 P1. Rescoring those saved answers after correcting two assertions yielded 11/11 P0 and 12/12 P1. See the evaluation guide for modes, acceptance criteria and generated reports. [Evaluation guide](evals/README.md) · [Release and verification history](docs/FINAL-RELEASE.md)

## Privacy and limits

- **Local storage.** Reprise saves history and evidence in SQLite. The browser temporarily keeps each conversation's unacknowledged request in session storage. The loopback server is single-user and unauthenticated. Request admission protects against cross-origin browser access. Other local processes can reach the server. [Security design](docs/SECURITY-HARDENING.md)
- **Provider data.** Generation sends the current question, recent messages, recalled context and excerpts to the model endpoint. Tavily receives model-generated search queries. Assistant Markdown does not fetch remote images automatically.
- **Research budgets.** Up to three search rounds, five requests per round, ten distinct query and freshness pairs per turn and eight seconds per search. The research phase has a 25-second deadline, which ends searching but not an answer already being written. Each answer stream has its own 60-second limit. A turn uses up to four model calls, including any citation correction.
- **Evidence quality.** Citation checks look for textual tokens and explicit date roles. Citation cards show the stored excerpt and observation dates. Readers judge meaning, source quality and comparability. An observed difference between retrievals may leave the actual change date and cause unknown. Topic recall can miss paraphrases, and the provisional model can omit source qualifiers or demo disclosure. [Acceptance findings](docs/history/FINAL-ACCEPTANCE.md)

## Further reading

- [Technical design](DESIGN.md), [engineering walkthrough](docs/ENGINEERING-WALKTHROUGH.md) and [architecture decisions](docs/adr/)
- [Product brief](PRODUCT.md), [UI specification](DESIGN-UI.md) and [glossary](GLOSSARY.md)
- [v1.0 release summary](docs/FINAL-RELEASE.md), [development history](docs/history/) and [MIT license](LICENSE)
