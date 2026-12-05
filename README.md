# DocsMind

Multi-tenant RAG service: customers upload documentation, ask questions, and get answers with citations. One tenant's data is never visible to another.

> Status: **Phase 6 (evaluation) complete.** This README grows with each phase and is finalised in Phase 8.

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
| `npm run eval`                | Run the evaluation             |
| `npm run lint`                | ESLint                         |
| `npm run typecheck`           | TypeScript check (incl. tests) |
| `npm run format:check`        | Prettier check                 |

## Configuration

See `.env.example`. Variables are validated at startup (`src/config/env.ts`); invalid configuration stops the process with a clear message.

## Endpoints (so far)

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

Offline runs use the fake embedder, which only matches shared words. Its vector numbers prove the pipeline works but say little about semantic quality; run the evaluation with the real embedder (Phase 7) for meaningful numbers.

## Project layout

See `CLAUDE.md`. Detailed architecture, endpoint reference, eval instructions and design trade-offs are added in later phases.
