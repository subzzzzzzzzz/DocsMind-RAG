# DocsMind

Multi-tenant RAG service: customers upload documentation, ask questions, and get answers with citations. One tenant's data is never visible to another.

> Status: all phases complete. Hackathon Problem 6 (DocsMind). **224 tests pass offline**; live tests, evaluation and a real-server run were also executed against Astra DB, Voyage AI and Anthropic.

**Read next:** [design note](docs/design-note.md) · [demo script and "what if...?" cheat sheet](docs/demo-script.md) · [how Claude Code was used](docs/claude-code-usage.md) · [CLAUDE.md](CLAUDE.md) (build log and decisions)

## Architecture

```
                      POST /tenants/:tenantId/documents          POST /tenants/:tenantId/ask
                                   |                                         |
              request id + logging -> JSON body -> tenant gate (id check, per-tenant request limit)
                                   |                                         |
                            IngestService                               AskService
                     chunk by headings (+overlap)              RetrievalService (hybrid)
                     id = hash(source, section, text)            |- vector search  -> VectorStore
                     embed ONLY new chunks                       |- BM25 keyword   -> listChunks(tenant)
                     write new, then delete stale                |- reciprocal rank fusion
                                   |                           evidence >= MIN_VECTOR_SCORE ?
                                   |                              no  -> "Not found" (no model call)
                                   |                              yes -> token budget check -> LLMClient
                                   |                           keep only citations we actually sent
                                   |                                         |
              +--------------------+-----------------------------------------+------------------+
              |  ports (interfaces):   Embedder      VectorStore (tenantId first)      LLMClient |
              |  real adapters:        Voyage        Astra DB                          Anthropic |
              |  offline fakes:        FakeEmbedder  InMemoryVectorStore               FakeLLM   |
              +-----------------------------------------------------------------------------------+
```

## Problem statement coverage

| Requirement                                                                                                       | Where                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Ingest markdown/text per tenant; chunk by headings with overlap; metadata (tenant, source, section, content hash) | `src/domain/chunker.ts`, `src/services/ingestService.ts`                                                |
| Embeddings behind an interface; offline fake plus a real provider                                                 | `src/ports/embedder.ts`, `src/adapters/fake/`, `src/adapters/voyage/`                                   |
| Hybrid retrieval: vector + BM25, merged with reciprocal rank fusion                                               | `src/domain/bm25.ts`, `src/domain/rrf.ts`, `src/services/retrievalService.ts`                           |
| `/ask` with citations, or "not found in the documents" when evidence is weak                                      | `src/services/askService.ts`, `src/http/askRoute.ts`                                                    |
| Tenant isolation enforced in the retrieval filter, not the prompt                                                 | `src/ports/vectorStore.ts`, both stores, `test/retrievalService.test.ts`                                |
| Incremental indexing: unchanged documents are not re-embedded                                                     | `IngestService`; test "makes ZERO embedding calls"                                                      |
| Retrieved text is untrusted (injection must not work)                                                             | `src/services/askPrompt.ts`; `test/askService.test.ts`; live test in `test-real/anthropic.live.test.ts` |
| Per-tenant request and token budgets                                                                              | `src/services/budgetService.ts`, `src/http/tenantGate.ts`                                               |
| Eval: 25+ questions (incl. unanswerable), recall@k and MRR for vector / keyword / hybrid, groundedness            | `eval/`, `src/domain/groundedness.ts`; 36 questions                                                     |
| Acceptance: crafted cross-tenant query, zero embed calls on re-ingest, refusal not invention                      | tests above, plus the live server run                                                                   |
| Lead deliverable: design note (scaling, cost per tenant, drift detection)                                         | [docs/design-note.md](docs/design-note.md)                                                              |
| Panel question "is hybrid really better, or noise?"                                                               | bootstrap interval in the evaluation; see Results below                                                 |

## Quick start

```bash
npm ci
npm test          # runs offline, no keys needed
npm run dev       # http://localhost:3000/health
```

Copy `.env.example` to `.env` to configure. All values are optional in the default offline mode.

## Scripts

| Command                       | Purpose                        |
| ----------------------------- | ------------------------------ |
| `npm run dev`                 | Run with reload                |
| `npm run build` / `npm start` | Compile to `dist/` and run     |
| `npm test`                    | Run all tests                  |
| `npm run eval`                | Run the evaluation (offline)   |
| `npm run eval -- --real`      | Evaluate with Voyage + Claude  |
| `npm run test:real`           | Live tests (real services)     |
| `npm run lint`                | ESLint                         |
| `npm run typecheck`           | TypeScript check (incl. tests) |
| `npm run format:check`        | Prettier check                 |

## Configuration

See `.env.example`. Variables are validated at startup (`src/config/env.ts`); invalid configuration stops the process with a clear message.

### Offline mode and real services

With no keys the service runs fully offline (in-memory store, word-hashing fake embedder, fake model). Each real service switches on independently:

| To use            | Set                                                                    | Notes                                                                                                                           |
| ----------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Voyage embeddings | `VOYAGE_API_KEY` (`VOYAGE_MODEL`, default `voyage-4`, 1024 dimensions) | Without a payment method Voyage limits an account to 3 requests/minute; free tokens still apply once a payment method is added. |
| Claude answers    | `ANTHROPIC_API_KEY` (`ANTHROPIC_MODEL`, default `claude-sonnet-5-5`)   |                                                                                                                                 |
| Astra DB storage  | `STORE=astra`, `ASTRA_DB_API_ENDPOINT`, `ASTRA_DB_APPLICATION_TOKEN`   | The collection is created on first start, named `<ASTRA_COLLECTION>_<dimensions>` (e.g. `docsmind_chunks_1024`).                |

The startup log line shows which adapters are active (never the keys). **Always switch embedding models on a fresh collection:** vectors from different models cannot be compared, which is why the vector size is part of the collection name.

Other settings: `PORT`, `LOG_LEVEL`, `CHUNK_MAX_CHARS`, `CHUNK_OVERLAP_CHARS`, `MIN_VECTOR_SCORE` (default 0.4, tuned for Voyage; the offline fake embedder works better near 0.3), `REQUESTS_PER_MINUTE`, `DAILY_TOKEN_BUDGET`.

### Testing

- `npm test` runs offline (no keys, no network): unit tests, HTTP tests, the vector-store contract against the in-memory store, and mocked Voyage/Anthropic adapters.
- `npm run test:real` runs live tests against the real services using `.env`: Voyage embeddings, Claude answers including a prompt-injection check, the same vector-store contract against a throw-away Astra collection (dropped afterwards), and an end-to-end run. They are skipped automatically when keys are missing.

## Endpoints

- `GET /health` -> `{"status":"ok"}`
- `POST /tenants/:tenantId/documents` — add or update a document for a tenant.

```bash
curl -X POST http://localhost:3000/tenants/acme/documents \
  -H "content-type: application/json" \
  -d '{"source":"guide.md","content":"# Setup\n\nInstall the tool.\n\n# Usage\n\nRun it."}'
# {"source":"guide.md","chunksTotal":2,"chunksAdded":2,"chunksUnchanged":0,"chunksRemoved":0}
```

Sending the same document again returns `"chunksAdded":0` and makes no embedding calls (incremental indexing). Invalid input returns `400` with `{"error":{"code","message","details"}}`.

- `POST /tenants/:tenantId/ask` — ask a question about the tenant's documents.

```bash
curl -X POST http://localhost:3000/tenants/acme/ask \
  -H "content-type: application/json" \
  -d '{"question":"How do I reset my password?"}'
# {"found":true,"answer":"... [38856d450ff41f72]","citations":[{"chunkId":"38856d450ff41f72","source":"help.md","section":"Passwords"}]}

# A question the documents cannot answer:
# {"found":false,"answer":"Not found in the documents.","citations":[]}
```

### Errors, limits and logging

All errors use one JSON shape: `{"error":{"code","message","details?"}}`.

| Status | `code`                                                | When                                                    |
| ------ | ----------------------------------------------------- | ------------------------------------------------------- |
| 400    | `invalid_tenant` / `invalid_request` / `invalid_json` | bad tenant id, bad body, malformed JSON                 |
| 404    | `not_found`                                           | unknown route                                           |
| 413    | `payload_too_large`                                   | body over 1 MB                                          |
| 429    | `rate_limited`                                        | tenant exceeded `REQUESTS_PER_MINUTE`                   |
| 429    | `token_budget_exceeded`                               | tenant used its `DAILY_TOKEN_BUDGET` of model tokens    |
| 500    | `internal_error`                                      | unexpected failure (details are only in the server log) |

Both 429 responses carry a `Retry-After` header (seconds). Budgets are **per tenant**, so one noisy tenant cannot use up another's allowance. A question the documents cannot answer is refused without calling the model, so it costs no tokens.

Every response has an `X-Request-Id` header (a safe value you send is kept, otherwise one is generated). Each request writes one JSON log line with that id, the tenant id, method, path, status and duration. **Request bodies, headers, questions, document text and API keys are never logged.**

### How ingestion works

1. The document is split at markdown headings; each section remembers its heading path (e.g. `Setup > Install`). Long sections are cut into overlapping windows (`CHUNK_MAX_CHARS`, `CHUNK_OVERLAP_CHARS`).
2. Each chunk gets an id derived from its content, so unchanged text keeps the same id.
3. Only chunks with new ids are embedded and stored; chunks that disappeared are deleted.

### How retrieval works

A question is answered from three kinds of search, all limited to the caller's tenant:

- **Vector search** compares the question's embedding with chunk embeddings (cosine similarity). Good at meaning.
- **Keyword search (BM25)** scores chunks by the question's words: rare words and repeated words count more, long chunks count less. Good at exact terms such as names and error codes.
- **Hybrid** takes the top results of both and merges them with **reciprocal rank fusion**: a chunk earns `1/(60+rank)` points from each list it appears in. Only ranks are used, so the two different score scales never need to be compared.

### How answering works

1. Hybrid search finds the 5 best chunks of the caller's tenant.
2. A chunk counts as **evidence** only if its vector similarity reaches `MIN_VECTOR_SCORE`. With no evidence the service replies `Not found in the documents.` and **does not call the model**, so it cannot invent an answer.
3. The model receives the chunks as tagged `<document>` blocks and must cite them by id. It is told to reply with the refusal sentence if the documents do not contain the answer.
4. Citations are the ids in the answer that match chunks we actually sent. An answer without a valid citation is refused, because it cannot be verified.

**Prompt injection:** document text and the question are untrusted. They are escaped (`<`, `>`, `&`, `"`) so they cannot close a block or forge new instructions, and the system prompt says block content is data, not commands. The strongest protection does not depend on the model at all: the prompt only ever contains the caller's own tenant's chunks, so a successful injection still has no other tenant's data to reveal.

**Tenant isolation** is enforced in the data access itself: every store method takes the tenant id and applies it inside the query, and the keyword index is built only from that tenant's chunks. The question text is never used as a filter, so a crafted question (another tenant's id, injection strings, a copy of its documents) cannot reach other tenants' data. Tests run such questions and fail if any foreign chunk appears.

## Evaluation

```bash
npm run eval     # offline, no keys needed
```

The dataset lives in `eval/`: three synthetic tenants in `eval/corpus/` and 36 questions in `eval/questions.json` (30 answerable, each with the section that holds the answer, and 6 with no answer). Some questions reuse the documents' wording, others are paraphrases, so the keyword and vector searches each have cases they win.

The report shows:

- **recall@1/3/5 and MRR** for vector-only, keyword-only and hybrid search. Recall@k is the share of questions whose right section is in the top k results; MRR is the average of `1/rank` of the right section (1 = always first).
- **Is the difference real?** A paired bootstrap: the per-question score differences are resampled 10,000 times to get a 95% interval for "hybrid minus vector". If the interval contains 0, the data cannot separate them. With a small question set this is the honest answer to "is hybrid really better, or is it noise?"; the win/tie/loss counts show how many questions actually differ.
- **Answer behaviour** of `/ask`: correct, wrong source, wrongly refused, correctly refused, and invented (answered when it should have refused).
- **Choosing `MIN_VECTOR_SCORE`:** the best vector scores of answerable and unanswerable questions, and whether any single threshold separates them.
- **Groundedness:** every sentence of every answer must cite a known chunk and be supported by that chunk's words (a lexical check, not a proof of meaning).

Offline runs use the fake embedder, which only matches shared words. Its vector numbers prove the pipeline works but say little about semantic quality. For meaningful numbers run `npm run eval -- --real` (needs `VOYAGE_API_KEY` and `ANTHROPIC_API_KEY`); the index stays in memory, so it never touches Astra.

**Results with Voyage `voyage-4` and Claude (36 questions):**

| mode    | recall@1 | recall@3 | recall@5 | MRR   |
| ------- | -------- | -------- | -------- | ----- |
| vector  | 0.967    | 1.000    | 1.000    | 0.983 |
| keyword | 0.833    | 0.900    | 0.900    | 0.867 |
| hybrid  | 0.967    | 1.000    | 1.000    | 0.983 |

- Hybrid vs keyword-only: +0.117 MRR, 95% CI [+0.017, +0.233]: real.
- Hybrid vs vector-only: no difference on this set (0 wins, 30 ties, 0 losses). Real embeddings already rank the right section first for almost every question; hybrid's benefit is insurance for exact terms (error codes, names) where vector search can miss, which this small set barely exercises.
- `/ask`: 30/30 answerable questions answered with the right citation, 6/6 unanswerable refused. The best vector scores of answerable questions were all at least 0.44 and those of unanswerable questions at most 0.35, so `MIN_VECTOR_SCORE=0.4` separates them (a small margin; re-check it if you change the embedding model).
- Groundedness: 92% of claims are grounded. What remains is mostly statements that the documents do _not_ say something, which cannot be cited, plus an occasional word-form mismatch in the lexical check.

## Project layout

```
src/config/      environment validation (zod), logger (pino)
src/domain/      pure logic: chunker, bm25, rrf, groundedness, tokenizer, hashing, types
src/ports/       Embedder, VectorStore, LLMClient interfaces
src/adapters/    fake/ (offline), voyage/, astra/, anthropic/, factory.ts
src/services/    IngestService, RetrievalService, AskService, BudgetService, prompt builder
src/http/        Express app, routes, tenant gate, error handler, request context
eval/            corpus, questions, metrics, bootstrap, runner (npm run eval)
test/            offline unit and HTTP tests (npm test)
test-real/       live tests against the real services (npm run test:real)
docs/            design note, demo script, Claude Code usage, demo request files
```

## Known limitations

- The tenant comes from the URL path; there is no authentication (outside the problem statement).
- Budgets are in memory and per process; the request limit is a fixed one-minute window.
- The keyword search scores all of a tenant's chunks per query: fine for thousands of chunks, replaced by a persisted index at scale (see the design note).
- Groundedness is a word-overlap check, not a proof of meaning.
- No delete-document endpoint; a provider outage returns a generic `500`.
- The evaluation set is small (36 questions on synthetic documents), so it cannot show small differences.
- Voyage accounts without a payment method are limited to 3 requests per minute.
