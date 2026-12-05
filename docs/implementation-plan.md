# DocsMind implementation plan

Hackathon Problem 6: a multi-tenant RAG service with citations, refusal, tenant isolation and evaluation, built in TypeScript in nine reviewed phases (0 to 8). This document describes what was actually built, phase by phase. `CLAUDE.md` holds the detailed build log and decisions.

## Stack

TypeScript (strict, ESM), Node 20+, Express 5, zod, pino, Vitest + supertest, ESLint + Prettier.
Real services, each behind an interface with an offline fake: **Astra DB** (vector store), **Voyage AI** `voyage-4` (embeddings), **Anthropic** `claude-sonnet-5-5` (answers). With no keys everything runs offline.

## Working rules applied to every phase

1. Cover every problem-statement item; one phase at a time, reviewed before the next.
2. No over-engineering and no stretch items (no reranking, MCP, streaming or caching).
3. Strict TypeScript, no `any`; every file has a header comment and every exported item has TSDoc; relative imports use `.ts` extensions (the build rewrites them to `.js`).
4. `CLAUDE.md` updated at the end of each phase; `README.md` built up and finalised in Phase 8.
5. Production-ready basics: validated environment configuration, structured logs without secrets or document text, input validation, consistent JSON errors, `.env` gitignored.
6. Each phase ends with `npm test`, lint, typecheck and build green, and one commit.

## Architecture

```
src/config/      environment validation, logger
src/domain/      pure logic: types, tokenizer, hashing, cosine, chunker, bm25, rrf, groundedness
src/ports/       Embedder, VectorStore (tenantId always first), LLMClient
src/adapters/    fake/ (offline), voyage/, astra/, anthropic/, factory.ts
src/services/    IngestService, RetrievalService, AskService, BudgetService, prompt builder
src/http/        Express app, documents and ask routes, tenant gate, error handler, request context
eval/            corpus, questions, metrics, bootstrap, runner
test/            offline unit and HTTP tests
test-real/       live tests against the real services
docs/            design note, demo script, Claude Code usage, demo request files, this plan
```

Key design choices:

- **Tenant id is the first argument of every store method** and is applied inside the query (Astra filter, in-memory map per tenant). The prompt is never trusted for isolation.
- **The tenant comes from the URL path** (`/tenants/:tenantId/...`); authentication is outside the problem statement.
- **Ports and adapters** so tests run offline, real services are chosen by configuration, and the same contract tests run against both stores.

## Requirement coverage

| Requirement                                                                                         | Where                        |
| --------------------------------------------------------------------------------------------------- | ---------------------------- |
| Ingest per tenant; chunk by headings with overlap; metadata (tenant, source, section, content hash) | Phase 2                      |
| Embeddings behind an interface; offline fake plus a real provider                                   | Phases 1 and 7               |
| Hybrid retrieval: vector + BM25, merged by reciprocal rank fusion                                   | Phase 3                      |
| `/ask` with citations or "Not found in the documents" when evidence is weak                         | Phase 4                      |
| Tenant isolation in the retrieval filter, not the prompt                                            | Phases 1, 3 and 7            |
| Incremental indexing (unchanged documents are not re-embedded)                                      | Phase 2                      |
| Retrieved text is untrusted (injection must not work)                                               | Phase 4                      |
| Per-tenant request and token budgets                                                                | Phase 5                      |
| Evaluation: 25+ questions, recall@k and MRR for vector / keyword / hybrid, groundedness             | Phase 6                      |
| Lead deliverable: design note (scaling, cost per tenant, drift detection)                           | Phase 8                      |
| Panel question "is hybrid better, or is it noise?"                                                  | Phase 6 (bootstrap interval) |

## Phases

### Phase 0: Scaffold

`package.json`, strict `tsconfig`, Vitest, ESLint, Prettier, `.gitignore`, `.env.example`, validated config module, pino logger, `GET /health`, `CLAUDE.md` and a README skeleton.

### Phase 1: Domain types and ports

`Chunk` and metadata types, the `Embedder`, `VectorStore` and `LLMClient` interfaces, a shared tokenizer and cosine function, and offline fakes: `FakeEmbedder` (word hashing), `InMemoryVectorStore` (one map per tenant), `FakeLLM`. A reusable vector-store contract test suite.

### Phase 2: Ingestion and incremental indexing

Heading-based chunker with overlap that ignores `#` inside code fences. Chunk id = hash of (source, section, text), so unchanged text keeps its id. `IngestService` embeds only new chunks, writes them, then deletes stale ones (a crash leaves duplicates, never lost data). `POST /tenants/:tenantId/documents`. Acceptance: re-uploading an unchanged file makes zero embedding calls.

### Phase 3: Hybrid retrieval and tenant isolation

BM25 over one tenant's chunks, reciprocal rank fusion (k = 60), `RetrievalService` with vector, keyword and hybrid modes. Isolation tests run ten crafted queries (other tenant's id and words, injection-style strings, a copy of its document) and fail on any foreign chunk. Checked by deliberately breaking isolation and confirming the tests fail.

### Phase 4: Ask endpoint, citations, refusal, injection defence

`POST /tenants/:tenantId/ask`. Chunks with vector similarity below `MIN_VECTOR_SCORE` are not evidence; with no evidence the service refuses without calling the model. Otherwise the model receives escaped, tagged `<document>` blocks and a system prompt that treats them as data; only cited ids that were actually sent count, and an answer with no valid citation is refused.

### Phase 5: Budgets and HTTP hardening

Per-tenant requests-per-minute and daily model-token budgets (`429` with `Retry-After`; refusals cost no tokens). A tenant gate validates the tenant id before anything else. Central error handler (one JSON error shape, generic `500`), request ids, and one access-log line per request with no bodies, headers, questions or keys.

### Phase 6: Evaluation

Three synthetic tenants (24 sections), 36 questions (30 answerable with the expected section, 6 unanswerable). `npm run eval` prints recall@1/3/5 and MRR for vector, keyword and hybrid, a seeded paired-bootstrap 95% interval for hybrid vs vector and vs keyword, answer outcomes (correct, wrong source, wrongly refused, correctly refused, invented), score ranges that guide `MIN_VECTOR_SCORE`, and a groundedness check (each sentence must cite a known chunk and be supported by it). The evaluation led to stop-word removal in the tokenizer and added `npm run typecheck`.

### Phase 7: Real adapters

Checked against the SDK typings and Voyage's reference before coding.

- `VoyageEmbedder`: plain `fetch`, batches of 128, validated responses, retries 429/5xx and network errors with backoff, keys never in errors. `embed(texts, purpose)` distinguishes documents from queries.
- `AstraVectorStore`: collection `<name>_<dimensions>`, tenant filter on every query, Astra's `(1 + cos) / 2` score converted back to plain cosine.
- `AnthropicLLM`: Messages API with real token usage for the budgets.
- `factory.ts` picks real or fake by configuration; `npm run eval -- --real`; live tests in `test-real/` (`npm run test:real`).

### Phase 8: Documentation and demo preparation

Final `README.md` (architecture diagram, coverage table, configuration, endpoints, results, limitations), `docs/design-note.md`, `docs/demo-script.md` with demo request files and a "what if...?" cheat sheet, `docs/claude-code-usage.md`, and a clean-checkout verification.

## Results

- 224 offline tests pass; the live tests, evaluation and a real-server run were executed against Astra DB, Voyage AI and Anthropic.
- Real-service evaluation (36 questions): vector MRR 0.983, hybrid 0.983, keyword 0.867. Hybrid vs vector: no difference (0 wins, 30 ties, 0 losses); hybrid vs keyword: +0.117 MRR, 95% CI [+0.017, +0.233].
- `/ask`: 30 of 30 answerable questions answered with the right citation, 6 of 6 unanswerable refused. `MIN_VECTOR_SCORE` default 0.4 (answerable scored at least 0.44, unanswerable at most 0.35).
- Groundedness: 92% of claims.

## Known limitations

No authentication (tenant from the URL); budgets are in memory with a fixed one-minute window; the keyword search scores all of a tenant's chunks per query; groundedness is a word-overlap check; no delete-document endpoint; a provider outage returns a generic `500`; the evaluation set is small; Voyage accounts without a payment method are limited to 3 requests per minute. The scaling plan, cost model and drift detection are in `docs/design-note.md`.
