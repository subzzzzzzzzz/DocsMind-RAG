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
- `npm run lint` / `npm run format:check`

## Rules (strict)

1. Cover every problem-statement item. One phase at a time; stop after each phase for review.
2. No over-engineering, no stretch items (no reranking, MCP, streaming, caching), no invented features.
3. Strict TypeScript, no `any`. Every file has a header comment; every exported function/class/type has TSDoc. Non-obvious logic gets a "why" comment. Imports use `.js` extensions (NodeNext).
4. Tenant id is the required first argument of every store/service method. Isolation is enforced in the retrieval filter, never in the prompt.
5. Never log secrets or document text. Config only from validated env vars. Never commit `.env`.
6. Verify third-party SDK APIs against official docs before using them (Phase 7); do not guess.
7. Keep code simple enough for the owner to explain to a jury.

## Definition of done (per phase)

Tests for the phase pass, `npm test && npm run lint && npm run build` are green, docs/TSDoc written, this file updated, one commit.

## Layout

```
src/config      env + logger
src/domain      pure logic (chunker, bm25, rrf, groundedness)       [Phase 1-4]
src/ports       Embedder, VectorStore, LLMClient interfaces           [Phase 1]
src/adapters    fake/, voyage/, astra/, anthropic/                    [Phase 1, 7]
src/services    Ingest, Retrieval, Ask, Budget                        [Phase 2-5]
src/http        Express app, routes, middleware
eval/           dataset + runner                                      [Phase 6]
test/           unit + HTTP tests
docs/           design note, Claude Code usage, demo script           [Phase 8]
```

## Phase status

- [x] Phase 0: Scaffold (config, logger, `/health`, tooling, docs skeleton)
- [ ] Phase 1: Domain types and ports (+ fakes)
- [ ] Phase 2: Ingestion and incremental indexing
- [ ] Phase 3: Hybrid retrieval and tenant isolation
- [ ] Phase 4: Ask endpoint, citations, refusal, injection defence
- [ ] Phase 5: Per-tenant budgets and HTTP hardening
- [ ] Phase 6: Evaluation
- [ ] Phase 7: Real adapters (Voyage, Astra, Anthropic)
- [ ] Phase 8: Docs, design note, demo prep

## Decisions

- ESM + NodeNext so output runs directly on Node; `.env` loaded via Node's `--env-file-if-exists` (no dotenv dependency).
- `createApp()` factory so tests get isolated app instances.
- Default store is in-memory so the demo works offline; `STORE=astra` switches to Astra (config validates its credentials).
- Tenant identity will come from an `X-Tenant-Id` header (auth is out of scope for the problem statement).

## Next

Phase 1: domain types, `Embedder` / `VectorStore` / `LLMClient` ports, `FakeEmbedder`, `InMemoryVectorStore`, `FakeLLM`, with contract tests.
