# DocsMind

Multi-tenant RAG service: customers upload documentation, ask questions, and get answers with citations. One tenant's data is never visible to another.

> Status: **Phase 1 (domain types, ports, offline fakes) complete.** This README grows with each phase and is finalised in Phase 8.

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

## Project layout

See `CLAUDE.md`. Detailed architecture, endpoint reference, eval instructions and design trade-offs are added in later phases.
