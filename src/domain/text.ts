/**
 * Text helpers shared by the fake embedder (Phase 1) and the BM25 keyword
 * search (Phase 3). Using one tokenizer keeps both sides consistent.
 */

/**
 * Splits text into lowercase word tokens.
 *
 * Anything that is not a letter or a number is a separator, so punctuation and
 * markdown symbols are dropped.
 *
 * @param text - Any text.
 * @returns Tokens in order of appearance (duplicates kept, for term counts).
 */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0);
}
