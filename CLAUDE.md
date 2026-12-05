# CLAUDE.md - DocsMind

Guidance for Claude Code working in this repo. **Update the "Phase status" and "Decisions" sections at the end of every phase.**

## What this is

DocsMind: a multi-tenant RAG service (Hackathon Problem 6). Tenants upload markdown/text, ask questions via `POST /ask`, and get answers with citations or "not found in the documents". Tenant data must never leak across tenants.

## Stack

TypeScript (strict, ESM/NodeNext), Node >= 20.6, Express 5, zod, pino, Vitest + supertest, ESLint + Prettier.
External services (all behind interfaces with offline fakes): Astra DB (vector store), Voyage AI (embeddings), Anthropic (answers).

## Commands

- `npm run dev` - run with reload (reads `.env` if present)
- `npm run build` / `npm start` - compile to `dist/` and run
- `npm test` - Vitest (must pass offline with no env vars)
- `npm run lint` / `npm run typecheck` / `npm run format:check`
- `npm run eval` - retrieval, answer and groundedness evaluation (offline, no keys); `npm run eval -- --real` uses Voyage + Claude
- `npm run test:real` - LIVE tests against real Voyage, Astra and Anthropic (needs `.env`; not part of `npm test`)

## Rules (strict)

1. Cover every problem-statement item. One phase at a time; stop after each phase for review.
2. No over-engineering, no stretch items (no reranking, MCP, streaming, caching), no invented features.
3. Strict TypeScript, no `any`. Every file has a header comment; every exported function/class/type has TSDoc. Non-obvious logic gets a "why" comment. Relative imports use `.ts` extensions (`allowImportingTsExtensions` + `rewriteRelativeImportExtensions`; `tsc` rewrites them to `.js` in `dist/`).
4. Tenant id is the required first argument of every store/service method. Isolation is enforced in the retrieval filter, never in the prompt.
5. Never log secrets or document text. Config only from validated env vars. Never commit `.env`.
6. Verify third-party SDK APIs against official docs before using them (Phase 7); do not guess.
7. Keep code simple enough for the owner to explain to a jury.

## Definition of done (per phase)

Tests for the phase pass, `npm test && npm run lint && npm run typecheck && npm run build` are green, docs/TSDoc written, this file updated, one commit.

## Layout

```
src/config      env + logger
src/domain      pure logic: types, text, vector (chunker, bm25, rrf, groundedness in later phases)
src/ports       Embedder, VectorStore, LLMClient interfaces
src/adapters    fake/, voyage/, astra/, anthropic/, factory.ts (picks real or fake from config)
src/services    Ingest, Retrieval, Ask, Budget                        [Phase 2-5]
src/http        Express app, routes, middleware
eval/           dataset + runner                                      [Phase 6]
test/           unit + HTTP tests
docs/           design-note.md, claude-code-usage.md, demo-script.md, demo/ (request files)
test-real/      live tests against the real services (npm run test:real)
```

## Phase status

- [x] Phase 0: Scaffold (config, logger, `/health`, tooling, docs skeleton)
- [x] Phase 1: Domain types and ports (+ fakes)
- [x] Phase 2: Ingestion and incremental indexing
- [x] Phase 3: Hybrid retrieval and tenant isolation
- [x] Phase 4: Ask endpoint, citations, refusal, injection defence
- [x] Phase 5: Per-tenant budgets and HTTP hardening
- [x] Phase 6: Evaluation
- [x] Phase 7: Real adapters (Voyage, Astra, Anthropic)
- [x] Phase 8: Docs, design note, demo prep

## Decisions

- ESM + NodeNext so output runs directly on Node; source imports use `.ts` extensions and the build rewrites them to `.js`; `.env` loaded via Node's `--env-file-if-exists` (no dotenv dependency).
- `createApp()` factory so tests get isolated app instances.
- Default store is in-memory so the demo works offline; `STORE=astra` switches to Astra (config validates its credentials).
- `VectorStore.listChunks(tenantId, source?)` exists because BM25 (Phase 3) and incremental indexing (Phase 2) need a tenant's chunks. `upsert` also rejects chunks whose metadata tenant differs from the caller's (defence in depth).
- Tenant identity: ingestion takes it from the URL path (`/tenants/:tenantId/...`). The ask endpoint's tenant source is decided in Phase 4 (auth is out of scope for the problem statement).

## Phase 1 summary (what exists)

- `src/domain/types.ts`: TenantId, ChunkMetadata (tenantId, source, section, contentHash), Chunk, EmbeddedChunk, SearchHit.
- `src/domain/text.ts` `tokenize` (shared by the fake embedder and later BM25); `src/domain/vector.ts` `cosineSimilarity`.
- Ports: `Embedder` (dimensions, embed), `VectorStore` (upsert, search, listChunks, deleteChunks; tenantId always first), `LLMClient` (generate -> text + token usage).
- Fakes: `FakeEmbedder` (feature hashing; `embeddedTextCount` for zero-embed-call tests), `InMemoryVectorStore` (one Map per tenant), `FakeLLM` (records `requests`).
- `test/contracts/vectorStore.contract.ts`: reusable contract; Phase 7 runs it against Astra too.

## Phase 2 summary (what exists)

- `src/domain/chunker.ts` `chunkDocument(tenantId, source, content, options)`: splits at markdown headings (ignores `#` inside code fences), records the heading path (`A > B`) as `section`, cuts oversized sections into overlapping windows at word boundaries, prefixes each chunk with its heading path. Text before the first heading gets section `(no heading)`.
- Chunk id = first 16 hex chars of sha256(source, section, text); `contentHash` = sha256(text). Same text => same id, which drives incremental indexing. Identical chunks within one document are kept once.
- `src/services/ingestService.ts` `IngestService.ingestDocument`: lists the source's existing chunks, embeds only chunks whose id is new, upserts them, THEN deletes stale ids (crash-safe order: duplicates possible, loss not). Returns `{chunksTotal, chunksAdded, chunksUnchanged, chunksRemoved}`.
- `POST /tenants/:tenantId/documents` with `{source, content}` (zod-validated, tenant id regex `[A-Za-z0-9_-]{1,64}`); errors use `{error:{code,message,details}}` via `src/http/errors.ts`. Tenant comes from the URL only; a `tenantId` in the body is ignored.
- Config: `CHUNK_MAX_CHARS` (default 1000), `CHUNK_OVERLAP_CHARS` (default 200, must be smaller).
- `createApp(deps)` now takes `{ ingestService }`; `test/helpers.ts` `createTestContext()` builds the app with fakes.
- There is no document-level hash table: chunk-level ids are enough to prove "unchanged document => zero embed calls".
- Not done on purpose: central error middleware and request logging (Phase 5), delete-document endpoint (not in the problem statement), embedder batching limits (Voyage adapter, Phase 7).

## Phase 3 summary (what exists)

- `src/domain/bm25.ts` `bm25Rank(chunks, query, topK)`: BM25 (k1=1.2, b=0.75). Statistics come only from the chunks passed in, and callers pass one tenant's chunks. Returns only chunks sharing a query word; ties broken by chunk id.
- `src/domain/rrf.ts` `reciprocalRankFusion(rankings, k=60)`: merges ranked id lists using ranks only (so cosine and BM25 scales never get compared).
- `src/services/retrievalService.ts` `RetrievalService`: `searchVector`, `searchKeyword`, `searchHybrid` (each leg fetches `max(topK, 20)` candidates, then RRF). `HybridHit` carries the fused `score` plus raw `vectorScore` / `keywordScore`. Phase 4 uses the raw scores for the "evidence is weak" threshold, because RRF scores only order results.
- Isolation: vector leg uses `store.search(tenantId, ...)`, keyword leg uses `store.listChunks(tenantId)`. The query text is never used as a filter. Empty query returns `[]`; `topK` must be a positive integer.
- Tests: BM25 and RRF unit tests; isolation tests run 10 crafted queries (secret words, the whole secret document, tenant ids, JSON/SQL/Mongo-style injection strings, `*`) through all three modes; keyword statistics are proven per tenant. Mutation-checked: deliberately making the in-memory `search` read all tenants made 11 tests fail, then restored.
- BM25 is computed per query over the tenant's chunks (simple and explainable). The scaling trade-off belongs in the design note (Phase 8).
- No HTTP endpoint yet: retrieval is exposed through `/ask` in Phase 4, where the HTTP-level cross-tenant check is added.

## Phase 4 summary (what exists)

- `POST /tenants/:tenantId/ask` with `{question}` (1-1000 chars) -> `{found, answer, citations:[{chunkId, source, section}]}`. Tenant comes from the URL path (same as ingestion); a `tenantId` in the body is ignored.
- `src/services/askService.ts` flow: hybrid retrieval (top 5) -> keep chunks whose `vectorScore >= MIN_VECTOR_SCORE` (evidence) -> if none, refuse WITHOUT calling the model -> call the model -> refuse if it says "Not found in the documents." -> keep only cited ids that were in the prompt -> refuse if nothing valid is cited (unverifiable answer).
- `src/services/askPrompt.ts`: trusted `SYSTEM_PROMPT` (data-not-instructions rule, cite by id, exact refusal sentence); `buildPrompt` wraps chunks as `<document id source section>` and the question as `<question>`, with `& < > "` escaped so text cannot close a block.
- Three injection layers: (1) isolation never depends on the prompt (only the caller's chunks are retrieved), (2) escaped delimited blocks, (3) system rule. Offline tests assert on the exact prompt the `FakeLLM` received; they cannot prove how a real model behaves, so Phase 7 adds an env-gated real-model check.
- Config: `MIN_VECTOR_SCORE` (default 0.3, cosine). It is embedding-model dependent; tune it with the Phase 6 eval and Voyage.
- `FakeLLM` default responder is now extractive (first sentence of the first `<document>` + its id), so the offline demo gives cited answers. `test/helpers.ts` `createTestContext(responder?)` exposes embedder, store, llm and all services.
- Known trade-off: refusal uses vector similarity only, so a query that matches purely on an exact rare keyword but is semantically far will be refused. Hybrid ordering still uses both signals. Mention in the design note.
- Token usage is not returned yet; Phase 5 budgets will charge it.
- Not done on purpose: central error middleware and request logging (Phase 5). Until then an LLM failure returns Express's default 500.

## Phase 5 summary (what exists)

- `src/services/budgetService.ts` `BudgetService(options, now)`: `consumeRequest(tenant)` (fixed one-minute window, `REQUESTS_PER_MINUTE`), `assertTokensAvailable(tenant)` BEFORE a model call and `recordTokens(tenant, n)` AFTER it (UTC-day budget, `DAILY_TOKEN_BUDGET`). Over a limit it throws `BudgetExceededError(kind, retryAfterSeconds)`. Counters are per tenant and in memory; the clock is injectable for tests.
- `AskService` now takes the budget as its 3rd constructor argument. A refusal (no evidence) makes no model call, so it costs no tokens and still works when the token budget is used up. The call that crosses the limit is allowed to finish (cost unknown in advance); the next one gets 429.
- `src/http/tenantGate.ts`: mounted at `/tenants/:tenantId`; validates the tenant id FIRST (junk ids never become budget keys or log fields), then counts the request. Routes no longer validate the tenant themselves and read `req.params.tenantId`. Both ingest and ask count against the request limit.
- `src/http/errorHandler.ts`: `BudgetExceededError` -> 429 + `Retry-After` (`rate_limited` / `token_budget_exceeded`); bad JSON -> 400 `invalid_json`; body over 1 MB -> 413 `payload_too_large`; unknown route -> JSON 404; anything else -> generic 500 `internal_error` (details only in the server log, tagged with the request id).
- `src/http/requestContext.ts`: request id (safe incoming `X-Request-Id` or a generated UUID, echoed in the response) and one access-log line per request: requestId, tenantId (validated only), method, path without query string, status, durationMs. Bodies, headers, questions and document text are never logged (tested).
- `createApp` deps are now `{ingestService, askService, budgetService, logger}`. `createTestContext({responder, requestsPerMinute, dailyTokens, now})` returns `logLines` (captured JSON logs) and `budgetService`.
- Config: `REQUESTS_PER_MINUTE` (default 60), `DAILY_TOKEN_BUDGET` (default 200000).
- Known limits (design note): fixed window allows a burst of up to 2x the limit around a boundary; counters live in one process (a multi-instance deployment needs a shared store such as Redis); query-embedding and ingest-embedding tokens are not charged (only LLM tokens); with no authentication, an attacker could mint many tenant ids and grow the in-memory counters (auth is out of scope for the problem statement).

## Phase 6 summary (what exists)

- Dataset: `eval/corpus/<tenant>/*.md` (3 synthetic tenants: acme help center, globex HR policy, initech API docs; 24 sections) and `eval/questions.json` (36 questions: 30 answerable with the expected `{source, section}`, 6 unanswerable with `expected: null`). 24 questions reuse the documents' wording; 6 are deliberate paraphrases ("Can I get my money back?"). The loader (`eval/dataset.ts`) validates ids and tenants; `runEvaluation` fails if an expected section is not in the index.
- `npm run eval` (`eval/run.ts`) prints: recall@1/3/5 and MRR for vector, keyword and hybrid; paired-bootstrap 95% intervals for hybrid-vs-vector and hybrid-vs-keyword; `/ask` outcomes (correct, wrong source, wrongly refused, correctly refused, invented); score ranges that guide `MIN_VECTOR_SCORE`; groundedness; hybrid misses. Chunk size and threshold come from the same env vars as the service.
- `eval/metrics.ts` (rank lookup by source+section, recall@k, MRR, median), `eval/stats.ts` (seeded paired bootstrap, 10000 resamples, wins/ties/losses), `eval/evaluate.ts` (embedder and LLM are parameters, so Phase 7 can run the same evaluation on the real services), `eval/report.ts`.
- `src/domain/groundedness.ts` `checkGroundedness(answer, chunks)`: splits the answer into claims; a claim is grounded when it cites a known chunk id and at least 60% of its content words (4+ letters) appear in the cited chunk(s). Statuses: grounded / no_citation / unknown_citation / unsupported. It is a lexical-overlap proxy, not entailment (documented limitation; LLM judge is the stretch upgrade).
- Change made because of the eval: `tokenize` now drops common English stop words. Without it "What is the capital of France?" scored 0.32 against an unrelated chunk because of "the" and "of", and the keyword search matched on them too.
- New script `npm run typecheck` (also type-checks `test/` and `eval/`, which `npm run build` does not). Include it in the definition of done from now on.
- Offline results (FakeEmbedder, threshold 0.3): hybrid MRR 0.890 vs vector 0.869 vs keyword 0.867. Hybrid vs vector: +0.021, CI [0.000, +0.059], 2 wins / 28 ties / 0 losses, so it is NOT distinguishable from noise. Honest answer to the panel question: with 30 questions only 2 differ, and the fake vector search is word-based, so this does not show semantic gains. Real numbers need Voyage (Phase 7).
- Offline `/ask`: 22 correct, 8 wrongly refused (paraphrases and low-overlap questions), 4 of 6 unanswerable refused, 2 invented. The best-vector-score ranges of answerable (min 0.000, median 0.391) and unanswerable (median 0.218, max 0.488) questions overlap, so no single `MIN_VECTOR_SCORE` separates them with the lexical fake. Re-measure with Voyage in Phase 7 and set the threshold from the printed ranges.
- Tests: metrics, bootstrap (identical, consistently better/worse, noisy, seeded), groundedness (all four statuses), dataset requirements (25+ questions, 5+ unanswerable, 2+ tenants), determinism, missing-section failure, loader validation, report content.

## Phase 7 summary (what exists)

- APIs were checked against the SDK typings in `node_modules` (Astra `@datastax/astra-db-ts` 2.3.0, Anthropic `@anthropic-ai/sdk`) and the official Voyage docs (https://docs.voyageai.com/reference/embeddings-api) before coding. Nothing was guessed.
- `src/adapters/voyage/voyageEmbedder.ts`: plain `fetch` to `POST https://api.voyageai.com/v1/embeddings` (Bearer auth, `input`, `model`, `input_type`), 128 texts per request, response validated with zod (count, order by `index`, 1024 dimensions), retries 429/5xx and network errors with exponential backoff (default 5 attempts, 2 s base), 30 s timeout, errors carry the HTTP status and Voyage's `detail` but never the key. Default model `voyage-4` (`VOYAGE_MODEL`).
- `Embedder.embed(texts, purpose)`: `purpose` is `'document'` (ingest, default) or `'query'` (search question); Voyage recommends `input_type` for retrieval. `FakeEmbedder` ignores it.
- `src/adapters/anthropic/anthropicLLM.ts`: `client.messages.create({model, max_tokens: 1024, system, messages})`; text blocks joined; token usage from `usage.input_tokens/output_tokens`; client timeout 60 s, 2 SDK retries. Default model `claude-sonnet-5-5` (`ANTHROPIC_MODEL`). Provider errors currently surface as the generic 500.
- `src/adapters/astra/astraVectorStore.ts`: one collection `<ASTRA_COLLECTION>_<dimensions>` (e.g. `docsmind_chunks_1024`; size is fixed at creation so changing model never mixes vectors), cosine metric, `text` excluded from the index. Every query filters `{tenantId}`; document `_id` is `<tenantId>:<chunkId>`; `upsert` = delete then insert; `$in` deletes are batched by 100. Astra's `$similarity` is `(1 + cos) / 2`, so it is converted back to plain cosine (verified live by a new contract test: identical 1, orthogonal 0, opposite -1).
- `src/adapters/factory.ts`: `createEmbedder`, `createLLM`, `createStore` choose real or fake from config (`VOYAGE_API_KEY`, `ANTHROPIC_API_KEY`, `STORE=astra`); `server.ts` logs the adapter labels (never keys).
- `npm run eval -- --real` evaluates with Voyage + Claude. The index stays in memory so it never writes to Astra. `eval/cachingEmbedder.ts` plus pre-embedding of all chunks and questions (2 requests) keeps it inside rate limits.
- Live tests live in `test-real/` and run with `npm run test:real` (separate vitest config, loads `.env`, skipped when keys are missing, never part of `npm test`): Voyage (dimensions, paraphrase closer than unrelated), Anthropic (cited answer with usage, refusal, a prompt-injection check against the real model), the full `VectorStore` contract against a throw-away Astra collection, and an end-to-end run (paraphrase answered with a citation, cross-tenant question unanswered, re-ingest makes zero embed calls). All passed. The server was also run with `STORE=astra` and answered correctly (data persisted across a restart).
- Real-service evaluation (36 questions): vector MRR 0.983, hybrid 0.983, keyword 0.867; recall@3 1.000 for vector and hybrid. Hybrid vs vector: +0.000, CI [0, 0], 0 wins / 30 ties / 0 losses, so they are indistinguishable on this set (honest panel answer: hybrid did not beat vector here, it helps by covering exact-term cases like `E-4821` and wins significantly over keyword-only: +0.117, CI [+0.017, +0.233]). `/ask`: 30 correct, 0 wrongly refused, 6/6 unanswerable refused. Best vector scores: answerable min 0.441, unanswerable max 0.349, so `MIN_VECTOR_SCORE` default is now 0.4 (the fake embedder needs about 0.3; the offline eval is less accurate at 0.4).
- Groundedness with the real model: 92.2% of claims (47/51). The remainder are statements that the documents do NOT say something (cannot be cited) and one lexical-overlap false negative ("sent" vs "send"). To get there: the system prompt rule 3 now says "End EVERY sentence ... with the id of its supporting document", and `checkGroundedness` now treats a citation that follows the full stop (`Sentence. [id]`) as belonging to the sentence before it (it was 64-73% before).
- Voyage account note: without a payment method Voyage limits an account to 3 requests per minute and 10K tokens per minute (HTTP 429 with an explanatory message); free tokens still apply after adding a payment method. Live tests use patient retries (`patientVoyageOptions`). For a smooth demo, add a payment method in the Voyage dashboard.
- Security notes: `.env` is gitignored; keys never appear in logs, labels or error messages (tested for Voyage).

## Phase 8 summary (what exists)

- `README.md` finalised: status, architecture diagram, problem-statement coverage table, quick start, scripts, configuration (offline vs real services), endpoints, errors/limits/logging, how ingestion/retrieval/answering work, evaluation and measured results, project layout, known limitations.
- `docs/design-note.md`: decisions and trade-offs, prompt-injection layers, scaling plan to millions of chunks (persisted keyword index first, per-tenant collections for huge tenants, ingestion queue, Redis budgets, token auth), per-tenant cost model (formula with variables, no invented prices), drift detection, limitations, next steps.
- `docs/demo-script.md`: pre-demo checklist (including the Voyage payment-method warning), a 5-minute flow mapped to the acceptance checks using the request files in `docs/demo/`, optional extras, and a "what if...?" cheat sheet. On Windows PowerShell use `curl.exe`.
- `docs/claude-code-usage.md`: what was delegated and what was corrected (with how each was caught), written for the panel; the owner must add personal review notes where marked.
- Small change: `FakeLLM`'s default answer unescapes `&gt;`/`&lt;`/`&amp;`/`&quot;` so the offline demo reads naturally (test added; 224 tests).
- Verification: clean-checkout run (`git clone` then `npm ci && npm test && npm run lint && npm run typecheck && npm run build`) is recorded in the final hand-off message.

## Next

Nothing planned. Possible follow-ups are listed under "What I would do next" in `docs/design-note.md`.
