/**
 * Paired bootstrap: answers "is system A really better than system B, or is the
 * difference just noise from a small question set?".
 *
 * Idea: take the per-question score difference (A - B). Resample the questions
 * with replacement many times and average each resample. The middle 95% of those
 * averages is a confidence interval for the true difference. If the interval
 * contains 0, the data cannot tell A and B apart.
 */

/** Outcome of a paired bootstrap. */
export interface BootstrapResult {
  /** Average of (A - B) over the original questions. */
  readonly meanDifference: number;
  /** Lower end of the 95% interval. */
  readonly lower: number;
  /** Upper end of the 95% interval. */
  readonly upper: number;
  /** Questions where A scored higher / equal / lower than B. */
  readonly wins: number;
  readonly ties: number;
  readonly losses: number;
  /** True when the interval excludes 0. */
  readonly significant: boolean;
}

/**
 * Small deterministic random generator (mulberry32), so results are repeatable.
 *
 * @param seed - Any integer.
 * @returns A function returning numbers in [0, 1).
 */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Runs a paired bootstrap on per-question scores.
 *
 * @param a - Scores of system A, one per question.
 * @param b - Scores of system B, same questions in the same order.
 * @param iterations - Number of resamples (default 10000).
 * @param seed - Random seed (default 42) so the report is reproducible.
 * @returns Mean difference, 95% interval and win/tie/loss counts.
 * @throws Error if the lists are empty or have different lengths.
 */
export function pairedBootstrap(
  a: readonly number[],
  b: readonly number[],
  iterations = 10_000,
  seed = 42,
): BootstrapResult {
  if (a.length === 0 || a.length !== b.length) {
    throw new Error('pairedBootstrap needs two non-empty lists of the same length');
  }
  const differences = a.map((value, i) => value - b[i]!);
  const n = differences.length;
  const random = createRandom(seed);

  const means: number[] = [];
  for (let iteration = 0; iteration < iterations; iteration++) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += differences[Math.floor(random() * n)]!;
    means.push(sum / n);
  }
  means.sort((x, y) => x - y);

  const lower = means[Math.floor(0.025 * iterations)]!;
  const upper = means[Math.min(iterations - 1, Math.floor(0.975 * iterations))]!;
  // Tiny tolerance so floating-point noise is not counted as a win or loss.
  const epsilon = 1e-12;
  return {
    meanDifference: differences.reduce((sum, d) => sum + d, 0) / n,
    lower,
    upper,
    wins: differences.filter((d) => d > epsilon).length,
    ties: differences.filter((d) => Math.abs(d) <= epsilon).length,
    losses: differences.filter((d) => d < -epsilon).length,
    significant: lower > 0 || upper < 0,
  };
}
