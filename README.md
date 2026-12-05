# DocsMind

Multi-tenant RAG service: customers upload documentation, ask questions, and get answers with citations. One tenant's data is never visible to another.

> Status: **Phase 2 (ingestion and incremental indexing) complete.** This README grows with each phase and is finalised in Phase 8.

## Quick start

```bash
npm ci
npm test          # runs offline, no keys needed
npm run dev       # http://localhost:3000/health
```

Copy `.env.example` to `.env` to configure. All values are optional in the default offline mode.

## Scripts

| Command                       | Purpose                    |
| ----------------------------- | -------------------------- |
| `npm run dev`                 | Run with reload            |
| `npm run build` / `npm start` | Compile to `dist/` and run |
| `npm test`                    | Run all tests              |
| `npm run lint`                | ESLint                     |
| `npm run format:check`        | Prettier check             |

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

### How ingestion works

1. The document is split at markdown headings; each section remembers its heading path (e.g. `Setup > Install`). Long sections are cut into overlapping windows (`CHUNK_MAX_CHARS`, `CHUNK_OVERLAP_CHARS`).
2. Each chunk gets an id derived from its content, so unchanged text keeps the same id.
3. Only chunks with new ids are embedded and stored; chunks that disappeared are deleted.

## Project layout

See `CLAUDE.md`. Detailed architecture, endpoint reference, eval instructions and design trade-offs are added in later phases.
