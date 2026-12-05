import { describe, expect, it } from 'vitest';
import { reciprocalRankFusion } from '../src/domain/rrf.ts';

describe('reciprocalRankFusion', () => {
  it('scores rank 1 as 1/(k+1) and sums across lists', () => {
    const fused = reciprocalRankFusion([['a'], ['a']], 60);
    expect(fused).toEqual([{ id: 'a', score: 2 / 61 }]);
  });

  it('puts an item found by both lists above items found by one', () => {
    const fused = reciprocalRankFusion([
      ['x', 'both'],
      ['y', 'both'],
    ]);
    expect(fused[0]!.id).toBe('both');
  });

  it('keeps items that appear in only one list', () => {
    const fused = reciprocalRankFusion([['a', 'b'], ['c']]);
    expect(fused.map((f) => f.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('ranks higher positions above lower ones within a list', () => {
    const fused = reciprocalRankFusion([['first', 'second', 'third']]);
    expect(fused.map((f) => f.id)).toEqual(['first', 'second', 'third']);
  });

  it('breaks ties by first appearance', () => {
    // 'a' and 'b' each rank 1st in one list, so their scores are equal.
    expect(reciprocalRankFusion([['a'], ['b']]).map((f) => f.id)).toEqual(['a', 'b']);
  });

  it('returns an empty list for no input', () => {
    expect(reciprocalRankFusion([])).toEqual([]);
    expect(reciprocalRankFusion([[], []])).toEqual([]);
  });

  it('uses the k parameter: a larger k shrinks the score', () => {
    const small = reciprocalRankFusion([['a']], 1)[0]!.score;
    const large = reciprocalRankFusion([['a']], 100)[0]!.score;
    expect(small).toBeGreaterThan(large);
  });
});
