/**
 * Text helpers shared by the fake embedder and the BM25 keyword search.
 * Using one tokenizer keeps both sides consistent.
 */

/**
 * Very common English words that carry no topic information. Removing them stops
 * questions like "What is the capital of France?" from looking similar to any
 * document that merely contains "the" and "of". Both the keyword search and the
 * offline fake embedder rely on this; real embedding models do not need it.
 */
const STOP_WORDS: ReadonlySet<string> = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'can',
  'do',
  'does',
  'for',
  'from',
  'how',
  'i',
  'if',
  'in',
  'is',
  'it',
  'its',
  'my',
  'of',
  'on',
  'or',
  'that',
  'the',
  'this',
  'to',
  'was',
  'what',
  'when',
  'where',
  'which',
  'who',
  'will',
  'with',
  'you',
  'your',
]);

/**
 * Splits text into lowercase word tokens, without stop words.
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
    .filter((token) => token.length > 0 && !STOP_WORDS.has(token));
}
