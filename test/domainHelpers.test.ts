import { describe, expect, it } from 'vitest';
import { tokenize } from '../src/domain/text.ts';
import { cosineSimilarity } from '../src/domain/vector.ts';

describe('tokenize', () => {
  it('lowercases and splits on punctuation and markdown symbols', () => {
    expect(tokenize('## Reset-Password, Step 1!')).toEqual(['reset', 'password', 'step', '1']);
  });

  it('keeps duplicates so term frequency can be counted', () => {
    expect(tokenize('go go go')).toEqual(['go', 'go', 'go']);
  });

  it('handles non-Latin letters', () => {
    expect(tokenize('Größe 数据')).toEqual(['größe', '数据']);
  });

  it('removes common stop words but keeps topic words', () => {
    expect(tokenize('What is the capital of France?')).toEqual(['capital', 'france']);
  });

  it('returns an empty list for empty input', () => {
    expect(tokenize('')).toEqual([]);
  });
});

describe('cosineSimilarity', () => {
  it('is 1 for identical direction, 0 for orthogonal, -1 for opposite', () => {
    expect(cosineSimilarity([1, 2], [2, 4])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1);
  });

  it('is 0 when a vector is all zeros', () => {
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });

  it('throws on a dimension mismatch', () => {
    expect(() => cosineSimilarity([1], [1, 2])).toThrow(/dimension mismatch/);
  });
});
