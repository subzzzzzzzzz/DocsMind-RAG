/**
 * Groundedness check: does every claim in an answer map to a cited chunk?
 *
 * The answer is split into claims (sentences). A claim is GROUNDED when
 *  1. it cites at least one chunk id,
 *  2. at least one cited id belongs to a chunk we actually have, and
 *  3. most of the claim's content words appear in the cited chunk(s).
 *
 * LIMITATION: rule 3 is a lexical-overlap proxy, not a proof of meaning. It
 * catches invented facts and missing or fake citations, but a claim that reuses
 * the chunk's words while reversing its meaning would pass. An LLM judge is the
 * stretch-goal upgrade.
 */
import { tokenize } from './text.ts';
import type { Chunk } from './types.ts';

/** Words shorter than this are ignored when measuring support (the, of, is, ...). */
const MIN_WORD_LENGTH = 4;

/** Why a claim was or was not grounded. */
export type ClaimStatus = 'grounded' | 'no_citation' | 'unknown_citation' | 'unsupported';

/** Verdict for one claim. */
export interface ClaimCheck {
  readonly claim: string;
  readonly status: ClaimStatus;
}

/** Verdict for a whole answer. */
export interface GroundednessResult {
  readonly claims: ClaimCheck[];
  readonly groundedClaims: number;
  /** Fraction of claims that are grounded (1 when the answer has no claims). */
  readonly ratio: number;
}

/** Matches a 16-hex chunk id, the format produced by the chunker. */
const CHUNK_ID = /\b[0-9a-f]{16}\b/g;

/**
 * Splits an answer into claims. A fragment made only of citations (for example
 * `... text. [abc]`) is attached to the previous claim instead of standing alone.
 *
 * @param answer - Answer text.
 * @returns Claim strings (citations still included).
 */
function splitClaims(answer: string): string[] {
  const claims: string[] = [];
  // Split after a sentence end or after a citation, but NOT before a citation: models
  // often write "Sentence. [id] Next sentence. [id]", where [id] belongs to the sentence
  // before it.
  for (const piece of answer.split(/(?<=[.!?]|[0-9a-f]{16}\])\s+(?!\[)/)) {
    const withoutCitations = piece.replace(CHUNK_ID, '').replace(/[[\],.\s]/g, '');
    if (withoutCitations.length === 0 && claims.length > 0) {
      claims[claims.length - 1] += ` ${piece}`;
    } else if (piece.trim().length > 0) {
      claims.push(piece.trim());
    }
  }
  return claims;
}

/**
 * Checks every claim of an answer against the chunks it cites.
 *
 * @param answer - The generated answer, with `[chunk-id]` citations.
 * @param chunks - Chunks that were available to the model (any tenant-scoped set).
 * @param minSupport - Fraction of content words that must appear in the cited
 *   chunks for a claim to count as supported (default 0.6).
 * @returns Per-claim verdicts and the grounded ratio.
 */
export function checkGroundedness(
  answer: string,
  chunks: readonly Chunk[],
  minSupport = 0.6,
): GroundednessResult {
  const chunksById = new Map(chunks.map((chunk) => [chunk.id, chunk]));

  const claims: ClaimCheck[] = splitClaims(answer).map((claim) => {
    const citedIds = [...new Set(claim.match(CHUNK_ID) ?? [])];
    if (citedIds.length === 0) return { claim, status: 'no_citation' };

    const cited = citedIds
      .map((id) => chunksById.get(id))
      .filter((c): c is Chunk => c !== undefined);
    if (cited.length === 0) return { claim, status: 'unknown_citation' };

    const supportingWords = new Set(cited.flatMap((chunk) => tokenize(chunk.text)));
    const claimWords = tokenize(claim.replace(CHUNK_ID, '')).filter(
      (word) => word.length >= MIN_WORD_LENGTH,
    );
    const supported = claimWords.filter((word) => supportingWords.has(word)).length;
    const support = claimWords.length === 0 ? 1 : supported / claimWords.length;
    return { claim, status: support >= minSupport ? 'grounded' : 'unsupported' };
  });

  const groundedClaims = claims.filter((c) => c.status === 'grounded').length;
  return {
    claims,
    groundedClaims,
    ratio: claims.length === 0 ? 1 : groundedClaims / claims.length,
  };
}
