import { describe, expect, it } from 'vitest';
import { pairedBootstrap } from '../eval/stats.ts';

describe('pairedBootstrap', () => {
  it('reports no difference for identical scores', () => {
    const scores = [1, 0.5, 0, 1, 0.25];
    const result = pairedBootstrap(scores, scores);
    expect(result).toMatchObject({ meanDifference: 0, lower: 0, upper: 0, significant: false });
    expect(result.ties).toBe(5);
  });

  it('finds a consistent improvement significant', () => {
    const better = Array.from({ length: 30 }, () => 1);
    const worse = Array.from({ length: 30 }, () => 0.5);
    const result = pairedBootstrap(better, worse);
    expect(result.significant).toBe(true);
    expect(result.lower).toBeGreaterThan(0);
    expect(result.wins).toBe(30);
  });

  it('finds a consistent decline significant (interval below zero)', () => {
    const result = pairedBootstrap(Array(30).fill(0.5), Array(30).fill(1));
    expect(result.significant).toBe(true);
    expect(result.upper).toBeLessThan(0);
    expect(result.losses).toBe(30);
  });

  it('does not call a mixed, noisy difference significant', () => {
    // Half the questions improve, half get worse by the same amount.
    const a = [1, 0, 1, 0, 1, 0, 1, 0];
    const b = [0, 1, 0, 1, 0, 1, 0, 1];
    const result = pairedBootstrap(a, b);
    expect(result.meanDifference).toBe(0);
    expect(result.significant).toBe(false);
    expect(result.lower).toBeLessThan(0);
    expect(result.upper).toBeGreaterThan(0);
  });

  it('counts wins, ties and losses', () => {
    const result = pairedBootstrap([1, 1, 0.5, 0], [0, 1, 1, 0]);
    expect(result).toMatchObject({ wins: 1, ties: 2, losses: 1 });
  });

  it('is repeatable for the same seed', () => {
    const a = [1, 0.5, 0, 1, 0.3, 0.8];
    const b = [0.5, 0.5, 0.2, 0, 0.3, 1];
    expect(pairedBootstrap(a, b, 2000, 7)).toEqual(pairedBootstrap(a, b, 2000, 7));
  });

  it('rejects empty or mismatched lists', () => {
    expect(() => pairedBootstrap([], [])).toThrow();
    expect(() => pairedBootstrap([1], [1, 2])).toThrow();
  });
});
