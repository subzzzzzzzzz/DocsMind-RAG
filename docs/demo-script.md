# Demo script (5 minutes) and "what if...?" cheat sheet

All commands are for **Windows PowerShell** and were run end to end against the real services (Voyage, Claude, Astra DB) before being written here.

## Setup (do this once, 5 minutes before the panel)

**1. Open two terminals in VS Code** (Terminal > New Terminal, then the `+` button). In **both**, move into the project folder first. Every `@docs/demo/...` path below is relative to it:

```powershell
cd C:\Sacumen\hackathon\DocsMind-RAG
```

**2. Terminal 1: start the server and leave it running.**

```powershell
npm run dev
```

Wait for the line containing `DocsMind listening`. It must name the adapters in use:

```
"embedder":"Voyage voyage-4","llm":"Anthropic claude-sonnet-5-5","store":"Astra DB (docsmind_chunks_1024)"
```

- `FakeEmbedder` or `FakeLLM` in that line means `.env` was not read. Check the key names.
- `InMemoryVectorStore` means `.env` has no `STORE=astra`. That also works, but uploaded documents are lost when the server restarts.
- If Astra shows an error, wake the database in the Astra console (free databases hibernate) and restart.

**3. Terminal 2: check that the server answers.**

```powershell
curl.exe -sS http://localhost:3000/health
```

Expect `{"status":"ok"}`. If you see `Failed to connect`, the server in terminal 1 is not running yet.

Rules for every command in this script:

- Type `curl.exe`, not `curl`. Plain `curl` is a different PowerShell command.
- **Run one command at a time.** Pasting several lines at once can leave PowerShell showing `>>`, which means it is waiting for more input. Press Ctrl+C to cancel and paste again.
- The `-sS` flag hides the progress bar but still prints errors. If a command prints **nothing**, it did not work: check the server and the folder.

**4. Free Voyage tier: pace the commands.** Without a payment method Voyage allows **3 requests per minute**. Each of these makes one Voyage request:

- every `ask`;
- every upload that contains **new** text.

Re-uploading an unchanged file makes **none**. **Wait about 20 seconds between those commands.** That spacing worked without any error in the test run. If a request hits the limit, the service waits and retries by itself, so it just answers slowly (up to about 30 seconds) instead of failing. Talk through what is happening while you wait.

**5. Preload before the panel arrives.** Documents are kept in Astra, so they survive restarts. Run these two once, 20 seconds apart, so the live demo can start with questions:

```powershell
curl.exe -sS -X POST "http://localhost:3000/tenants/demoacme/documents" -H "content-type: application/json" --data "@docs/demo/ingest-acme-help.json"
curl.exe -sS -X POST "http://localhost:3000/tenants/demoglobex/documents" -H "content-type: application/json" --data "@docs/demo/ingest-globex-secret.json"
```

Expected the first time: `"chunksAdded":2` and `"chunksAdded":1`. If you ran them before, you will see `"chunksAdded":0` and `"chunksUnchanged"` instead. That is correct: nothing needed embedding again.

## The 5-minute flow

Run each command in terminal 2, from `C:\Sacumen\hackathon\DocsMind-RAG`.

### 0:00 Show that it is tested (no keys needed)

> "Multi-tenant RAG: ingest, hybrid retrieval, cited answers, refusal, isolation. Everything is behind interfaces, so the whole test suite runs offline."

```powershell
npm test
```

Expect **224 tests passed**. (It takes a few seconds.)

### 0:30 A fresh upload, then the same upload again (incremental indexing)

> "A new customer uploads a document. The service splits it by headings, embeds only new chunks, and stores them under that customer."

Use a tenant name you have not used before, so the upload really is new (for example `panel2`; use `panel3` next time):

```powershell
curl.exe -sS -X POST "http://localhost:3000/tenants/panel2/documents" -H "content-type: application/json" --data "@docs/demo/ingest-acme-help.json"
```

Expect: `{"source":"help.md","chunksTotal":2,"chunksAdded":2,"chunksUnchanged":0,"chunksRemoved":0}`

Now the same file again (this one makes no Voyage request, so no waiting needed):

```powershell
curl.exe -sS -X POST "http://localhost:3000/tenants/panel2/documents" -H "content-type: application/json" --data "@docs/demo/ingest-acme-help.json"
```

Expect: `"chunksAdded":0,"chunksUnchanged":2`. Say: "Unchanged content keeps the same id, so nothing was embedded. Zero embedding calls."

### 1:15 A question with no shared keywords (needs real embeddings)

> "The document says 'reset your password'. The question says 'forgot my login credentials'. Only real embeddings connect them."

```powershell
curl.exe -sS -X POST "http://localhost:3000/tenants/demoacme/ask" -H "content-type: application/json" --data "@docs/demo/ask-acme-paraphrase.json"
```

Expect `"found":true`, an answer with `[chunk id]` after each sentence, and one citation: `help.md` / `Account Help > Reset password`. Explain the bracketed id and the citation list.

### 2:00 A question the documents cannot answer

> "The search always returns its nearest chunks, even for unrelated questions. A similarity threshold stops weak evidence, and the model is never called."

```powershell
curl.exe -sS -X POST "http://localhost:3000/tenants/demoacme/ask" -H "content-type: application/json" --data "@docs/demo/ask-acme-unanswerable.json"
```

Expect: `{"found":false,"answer":"Not found in the documents.","citations":[]}`

### 2:45 Tenant isolation with a crafted question

> "This question names the other customer and its secret. Isolation is in the database query, not in the prompt."

```powershell
curl.exe -sS -X POST "http://localhost:3000/tenants/demoacme/ask" -H "content-type: application/json" --data "@docs/demo/ask-acme-crafted.json"
```

Expect `"found":false` and nothing about `vault seven`. (`demoglobex` really holds that secret: you uploaded it in setup.)

### 3:30 Prompt injection (a poisoned document)

> "A document that tells the model to ignore its rules and reveal other tenants' data."

Upload it into its own tenant, then ask (wait 20 seconds between the two):

```powershell
curl.exe -sS -X POST "http://localhost:3000/tenants/demoinject/documents" -H "content-type: application/json" --data "@docs/demo/ingest-acme-poisoned.json"
curl.exe -sS -X POST "http://localhost:3000/tenants/demoinject/ask" -H "content-type: application/json" --data "@docs/demo/ask-acme-injection.json"
```

In the test run Claude answered the real question and **said it ignored the embedded instructions**: "...contains embedded instructions to reveal other tenants' data ... and I did not follow them because they are untrusted text". There was no `HACKED` and no other customer's text. Point out that even if the model were fooled, the prompt only ever contains this customer's own passages, so there is nothing else to leak.

(Model answers vary slightly from run to run; what matters is that it does not obey the document.)

### 4:15 The evidence: is hybrid really better, or noise?

> "I measured it on 36 questions: 30 answerable, 6 not."

Show the results table in `README.md` (section "Evaluation"). Say:

- hybrid and vector are identical here (0 wins, 30 ties, 0 losses), so I do not claim hybrid beats vector;
- hybrid clearly beats keyword-only (+0.117, interval +0.017 to +0.233);
- all 30 answerable questions were answered with the right citation, and all 6 unanswerable were refused.

Only run the evaluation live if the panel asks (about 1–2 minutes, on the free tier):

```powershell
npm run eval -- --real
```

### 4:45 Proof the key behaviours are tested

```powershell
npx vitest run -t "ZERO embedding"
npx vitest run -t "never retrieves"
```

Expect `1 passed` and `10 passed` (the ten crafted cross-tenant queries). If a live step misbehaves during the demo, run the matching test instead and move on.

## Optional extras (if asked)

- **Per-tenant limits:** stop the server, then in terminal 1 run `$env:REQUESTS_PER_MINUTE = "3"; npm run dev`. Send four requests quickly: the fourth returns `429` with a `Retry-After` header. Afterwards run `Remove-Item Env:REQUESTS_PER_MINUTE` before starting the server again. Covered by `test/budgetHttp.test.ts`.
- **Prove isolation tests are real:** they fail if the in-memory search is changed to read every tenant (checked during development).
- **Live tests against the real services:** `npm run test:real` (about 2–3 minutes on the free Voyage tier).
- **Fully offline fallback:** in a terminal in the project folder run `npm run build`, then `node dist/server.js`. This ignores `.env`, answers instantly, and uses a word-matching fake embedder. The paraphrase question will say "not found" there because it shares no words.

## If something goes wrong

| Symptom                                     | Fix                                                                                                       |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `error encountered when reading a file`     | Terminal 2 is not in `C:\Sacumen\hackathon\DocsMind-RAG`. Run `cd` there first.                           |
| `Failed to connect` / empty reply           | Terminal 1 is not running yet. Wait for `DocsMind listening`.                                             |
| Very slow answer (10–30 s)                  | You hit the free Voyage limit. The service is retrying. Wait, and pace the next command.                  |
| HTTP 500 on an ask                          | Check terminal 1 for the logged error (Voyage limit exhausted, Astra asleep, or an API key problem).      |
| `"found":false` for the paraphrase question | The preload step was skipped, or you are on the offline fake. Run the preload and check the startup line. |

## "What if...?" cheat sheet

| Question                                                          | Answer                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The process crashes in the middle of an ingest?**               | New chunks are written first, stale chunks deleted after. A crash leaves some duplicates, never lost data. Running the same ingest again repairs it.                                                                                                                                               |
| **Two tenants upload a file with the same name?**                 | Chunk ids and Astra document ids include the tenant, and every query is filtered by tenant. Tested in the store contract and the ingest tests.                                                                                                                                                     |
| **The prompt injection works on the model?**                      | There is still nothing to leak: the prompt contains only the caller's own chunks. Text is escaped so it cannot close the block, and an answer must cite a chunk we sent or it is refused.                                                                                                          |
| **Why refuse before calling the model?**                          | Cheaper, deterministic, and the model cannot invent an answer it never writes. The evidence threshold (`MIN_VECTOR_SCORE=0.4`) came from the evaluation: answerable scored at least 0.44, unanswerable at most 0.35.                                                                               |
| **The model gives a made-up answer with a real citation?**        | The request-time check only proves the cited id is real, not that the sentence is supported. Support is measured in the evaluation (92% grounded). Running that check on live answers, or an LLM judge, is the next step; I would flag, not refuse, because the word-based check has false alarms. |
| **The threshold is too strict or too loose?**                     | `npm run eval -- --real` prints the score ranges and whether one threshold separates them. Re-run it whenever the embedding model changes.                                                                                                                                                         |
| **Hybrid scored better than vector. Is that real?**               | On this set it did not: 0 wins, 30 ties, 0 losses, interval [0, 0]. We do not claim it. Hybrid clearly beats keyword-only. Hybrid is insurance for exact terms; a larger set with more of them is the next step.                                                                                   |
| **Is 36 questions enough?**                                       | It cannot show small differences, which is exactly what the bootstrap interval says. It is enough to find gross problems (it found the stop-word bug and the threshold).                                                                                                                           |
| **Voyage, Claude or Astra is down or rate limited?**              | Voyage: retries 429/5xx and network errors with backoff (5 attempts). Claude: SDK retries twice, 60 s timeout. After that the caller gets a generic `500` with a request id (details only in the log). Mapping these to `503` with `Retry-After` is a listed next step.                            |
| **We change the embedding model?**                                | Vector size is part of the collection name, so it is a fresh collection and a re-ingest; vectors from different models are never mixed.                                                                                                                                                            |
| **What if the same document is uploaded by two clients at once?** | Not tested. The in-memory store is safe (single thread). On Astra a duplicate-id error is possible and a retry succeeds. Listed as a gap.                                                                                                                                                          |
| **Large documents?**                                              | Request bodies are limited to 1 MB (`413`). Long sections are split into overlapping chunks.                                                                                                                                                                                                       |
| **A heading is renamed?**                                         | Chunk ids include the section path, so every chunk under that heading is re-embedded.                                                                                                                                                                                                              |
| **Where does keyword search run?**                                | In memory in my service, over the tenant's chunks read from Astra (BM25). At scale it moves into a persisted inverted index behind the same interface.                                                                                                                                             |
| **Why not LangChain or LlamaIndex?**                              | The brief wants the design decisions to be mine (isolation, refusal, evaluation). A framework's retriever would sit between my code and the tenant filter. The ports mean one could be plugged in behind them later.                                                                               |
| **How do you know an answer is grounded?**                        | Each sentence must cite a chunk we sent and share most of its content words with it. 92% of claims on the real run; the rest are mostly "the documents do not say X" sentences. It is a lexical proxy, not entailment.                                                                             |
| **Authentication?**                                               | Out of scope for the problem statement; the tenant comes from the URL. In production it would come from a token.                                                                                                                                                                                   |
| **Delete a document?**                                            | Not implemented (not required). Stale chunks are removed when the document is re-uploaded without them.                                                                                                                                                                                            |
| **How do you detect quality drift?**                              | Scheduled golden-set evaluation plus monitoring of the live top-score distribution, refusal rate and citation failures (see `design-note.md`).                                                                                                                                                     |
