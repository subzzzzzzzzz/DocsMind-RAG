# DocsMind design note

## What it is

A multi-tenant RAG service. A tenant uploads markdown or text, then asks questions through `POST /tenants/:tenantId/ask` and gets an answer with citations, or `Not found in the documents.` when the evidence is weak. One tenant must never see another's data.

## Key decisions and why

| Decision                                                                                                                                                                                                                                           | Why                                                                                                                                                                      | Trade-off                                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Isolation lives in the data access, not the prompt.** Every store method takes `tenantId` first and applies it inside the query (Astra filter `{tenantId}`, in-memory map per tenant). The keyword index is built from one tenant's chunks only. | A prompt can be talked out of a rule; a query that never returns foreign rows cannot. A successful prompt injection therefore has nothing to leak.                       | A shared collection relies on the filter being present on every query. This is why `tenantId` is a required argument and the store contract tests check it (also against real Astra).                              |
| **Ports and adapters** (`Embedder`, `VectorStore`, `LLMClient`) with offline fakes.                                                                                                                                                                | `npm test` needs no keys or network; real services are swapped in by configuration; the same contract tests run on both stores.                                          | A little more structure than a single file, and the fakes can hide real-service behaviour (we found Astra's `(1+cos)/2` scores only by running the contract against it).                                           |
| **Hybrid retrieval with reciprocal rank fusion.**                                                                                                                                                                                                  | Vector search finds meaning; BM25 finds exact terms (`E-4821`). RRF uses ranks only, so cosine and BM25 scores never have to be compared.                                | Measured with Voyage on 36 questions, hybrid equals vector (0 wins, 30 ties, 0 losses) and beats keyword (+0.117 MRR, CI [+0.017, +0.233]). Hybrid is insurance on exact terms; this set barely tests that.        |
| **Refuse before the model.** A chunk is evidence only if its cosine similarity is at least `MIN_VECTOR_SCORE` (0.4). No evidence: no model call.                                                                                                   | Cheaper, and the model cannot invent an answer it never gets to write. Chosen from the evaluation: answerable questions scored at least 0.44, unanswerable at most 0.35. | The margin is small, and a question that matches only on an exact keyword but is semantically far will be refused. Must be re-tuned when the embedding model changes (`npm run eval -- --real` prints the ranges). |
| **Answers must cite, and citations are checked.** The model cites chunk ids; only ids we actually sent count; an answer with no valid citation is refused.                                                                                         | An unverifiable answer is treated as no answer.                                                                                                                          | A correct answer with a missing citation is refused (seen once in a first prompt version; the stronger citation rule removed it).                                                                                  |
| **Incremental indexing by content-derived chunk ids.** Id = hash of (source, section, text). Unchanged text keeps its id, so only new chunks are embedded; old ones are deleted after the new ones are written.                                    | Re-uploading an unchanged file costs zero embedding calls, and a crash leaves duplicates, never lost data.                                                               | Editing one chunk re-embeds that chunk only; a heading rename changes the id of every chunk under it.                                                                                                              |
| **Per-tenant budgets** (requests per minute, model tokens per day).                                                                                                                                                                                | One noisy tenant cannot exhaust shared capacity or the model bill. Refusals cost zero tokens.                                                                            | In memory, fixed one-minute window (allows up to 2x the limit around a boundary); see scaling.                                                                                                                     |

## Prompt injection

Retrieved text and the question are untrusted. Defence in layers: (1) isolation, as above; (2) every document is wrapped in a tagged block with `<`, `>`, `&`, `"` escaped, so text cannot close the block; (3) the system prompt states that block content is data; (4) the answer is plain text and never executed. Offline tests assert on the exact prompt sent; a live test confirms Claude ignores an instruction hidden in a document.

## Scaling plan (millions of chunks)

Current design is correct but sized for thousands of chunks per tenant. What changes, in order of pain:

1. **Keyword search is the first bottleneck.** `searchKeyword` loads all of a tenant's chunks and scores them per query: O(chunks per tenant). Replace it with a persisted inverted index per tenant (term to postings, document frequencies updated on ingest), or a managed lexical/full-text engine. Same `VectorStore`-style port, so the retrieval code does not change.
2. **Vector search** is already an approximate-nearest-neighbour query in Astra with a `tenantId` filter. For a few very large tenants, give each its own collection so the filter does not touch a shared index; keep small tenants together. The collection name already includes the vector size, so a model change is a new collection plus a background re-embed, then a switch.
3. **Ingestion** becomes a queue with workers: batch embedding (Voyage accepts up to 1000 texts per request; we send 128), rate-limit aware retries (already exponential backoff), idempotent by chunk id (already), progress per document.
4. **State** moves out of the process: budgets to Redis (atomic counters, sliding window); several instances behind a load balancer.
5. **Identity**: the tenant should come from an authenticated token, not the URL. Authentication is outside the problem statement, so the URL path is used and documented as a limit.

## Cost model per tenant

Variables: `C` chunks stored, `t_c` average tokens per chunk (about 250 for 1000 characters), `Q` questions per day, `K` chunks sent to the model (5), `t_s` system-prompt tokens (about 200), `t_o` answer tokens (about 100). Use your current provider prices `p_embed`, `p_in`, `p_out`.

- **Ingest (one-off per chunk, free on unchanged re-uploads):** `C × t_c × p_embed`.
- **Per question:** query embedding (a few tokens × `p_embed`) + model input `(K × t_c + t_s + question) × p_in` + output `t_o × p_out`. With the figures above that is roughly 1.5K input and 100 output tokens per answered question; refused questions cost only the query embedding.
- **Daily ceiling per tenant** is enforced by `DAILY_TOKEN_BUDGET` (model tokens) and `REQUESTS_PER_MINUTE`, so cost is bounded by configuration. Per-tenant token usage is already counted, so a usage report is a small addition.
- Voyage currently advertises free tokens per account; check the current pricing page before quoting numbers.

## Detecting quality drift

Quality can fall without any error: documents change, the model or embedding version changes, users ask new kinds of questions.

- **Golden-set evaluation on a schedule** (`npm run eval -- --real`, extended with real customer questions the tenant approves): alert when MRR or recall@3 falls, when correct-refusal or false-refusal counts move, or when groundedness drops.
- **Watch the top-score distribution** of live queries (the best vector similarity per question). A shift in its median or in the share of questions below the threshold signals new content, a different embedding model, or a broken index, before users complain.
- **Track the refusal rate and the share of answers with a missing or invalid citation** per tenant.
- **Pin versions** (embedding model, answer model, prompt text) and record them with every evaluation so a regression points to a change.
- A user "was this helpful" signal feeds new questions into the golden set.

## Known limitations

- Small evaluation set: 36 questions on synthetic documents. The bootstrap shows hybrid vs vector is undecided; a larger, real set is needed to claim more.
- Groundedness is a lexical-overlap check, not entailment; it can miss a reversed meaning and wrongly flags word-form differences. An LLM judge calibrated on a few human labels is the upgrade.
- No authentication (tenant from the URL), in-memory budgets, no delete-document endpoint, and a provider outage returns the generic 500.
- Voyage accounts without a payment method are limited to 3 requests per minute, which is too slow for a live demo.

## What I would do next

Real tenant questions for the evaluation set; the persisted keyword index; token authentication with the tenant in the token; Redis budgets; a delete-document endpoint; a second prompt version compared on the golden set; map provider failures to 502/503 with `Retry-After`.
