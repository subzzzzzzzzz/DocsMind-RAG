import { describe, expect, it } from 'vitest';
import {
  findExpectedRank,
  meanReciprocalRank,
  median,
  recallAtK,
  reciprocalRank,
} from '../eval/metrics.ts';
import type { Chunk } from '../src/domain/types.ts';

/** A chunk from `source` and `section`. */
const hit = (source: string, section: string, id = `${source}/${section}`): { chunk: Chunk } => ({
  chunk: { id, text: 'x', metadata: { tenantId: 't', source, section, contentHash: id } },
});

describe('findExpectedRank', () => {
  const hits = [hit('a.md', 'One'), hit('a.md', 'Two'), hit('b.md', 'Two')];

  it('returns the 1-based rank of the expected section', () => {
    expect(findExpectedRank(hits, { source: 'a.md', section: 'Two' })).toBe(2);
  });

  it('matches on source AND section (same section name in another file is different)', () => {
    expect(findExpectedRank(hits, { source: 'b.md', section: 'Two' })).toBe(3);
  });

  it('returns null when the expected section is not in the list', () => {
    expect(findExpectedRank(hits, { source: 'c.md', section: 'Nope' })).toBeNull();
  });

  it('uses the best rank when a section is split into several chunks', () => {
    const split = [hit('a.md', 'One', 'x1'), hit('a.md', 'Two', 'y1'), hit('a.md', 'Two', 'y2')];
    expect(findExpectedRank(split, { source: 'a.md', section: 'Two' })).toBe(2);
  });
});

describe('reciprocalRank, recallAtK, meanReciprocalRank', () => {
  it('computes reciprocal rank', () => {
    expect(reciprocalRank(1)).toBe(1);
    expect(reciprocalRank(4)).toBe(0.25);
    expect(reciprocalRank(null)).toBe(0);
  });

  it('computes recall@k', () => {
    const ranks = [1, 3, null, 6];
    expect(recallAtK(ranks, 1)).toBe(0.25);
    expect(recallAtK(ranks, 3)).toBe(0.5);
    expect(recallAtK(ranks, 5)).toBe(0.5);
    expect(recallAtK(ranks, 10)).toBe(0.75);
  });

  it('computes MRR', () => {
    expect(meanReciprocalRank([1, 2, null, 4])).toBeCloseTo((1 + 0.5 + 0 + 0.25) / 4);
  });

  it('returns 0 for empty input', () => {
    expect(recallAtK([], 3)).toBe(0);
    expect(meanReciprocalRank([])).toBe(0);
  });
});

describe('median', () => {
  it('handles odd, even and empty lists', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});
