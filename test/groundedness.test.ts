import { describe, expect, it } from 'vitest';
import { checkGroundedness } from '../src/domain/groundedness.ts';
import type { Chunk } from '../src/domain/types.ts';

/** A chunk with a 16-hex id. */
const chunk = (id: string, text: string): Chunk => ({
  id,
  text,
  metadata: { tenantId: 't', source: 's.md', section: 'S', contentHash: id },
});

const REFUND = chunk(
  'aaaaaaaaaaaaaaaa',
  'Refunds are available within 30 days of purchase. Requests are reviewed in five business days.',
);
const PAYMENT = chunk(
  'bbbbbbbbbbbbbbbb',
  'We accept Visa, Mastercard and bank transfer. Bank transfer is only available on annual plans.',
);
const CHUNKS = [REFUND, PAYMENT];

describe('checkGroundedness', () => {
  it('accepts a claim that is cited and supported by the chunk', () => {
    const result = checkGroundedness(
      'Refunds are available within 30 days of purchase [aaaaaaaaaaaaaaaa].',
      CHUNKS,
    );
    expect(result.claims[0]!.status).toBe('grounded');
    expect(result.ratio).toBe(1);
  });

  it('flags a claim without any citation', () => {
    const result = checkGroundedness('Refunds are available within 30 days of purchase.', CHUNKS);
    expect(result.claims[0]!.status).toBe('no_citation');
    expect(result.ratio).toBe(0);
  });

  it('flags a citation of a chunk that does not exist', () => {
    const result = checkGroundedness('Refunds are fast [cccccccccccccccc].', CHUNKS);
    expect(result.claims[0]!.status).toBe('unknown_citation');
  });

  it('flags an invented claim that cites a real chunk (unsupported)', () => {
    const result = checkGroundedness(
      'Customers receive complimentary helicopter transportation worldwide [aaaaaaaaaaaaaaaa].',
      CHUNKS,
    );
    expect(result.claims[0]!.status).toBe('unsupported');
  });

  it('checks each claim separately and reports the ratio', () => {
    const answer =
      'Refunds are available within 30 days of purchase [aaaaaaaaaaaaaaaa]. ' +
      'Moreover everybody receives a free puppy [aaaaaaaaaaaaaaaa].';
    const result = checkGroundedness(answer, CHUNKS);
    expect(result.claims.map((c) => c.status)).toEqual(['grounded', 'unsupported']);
    expect(result.groundedClaims).toBe(1);
    expect(result.ratio).toBe(0.5);
  });

  it('attaches a citation that follows the full stop to the previous claim', () => {
    const result = checkGroundedness(
      'Refunds are available within 30 days of purchase. [aaaaaaaaaaaaaaaa]',
      CHUNKS,
    );
    expect(result.claims).toHaveLength(1);
    expect(result.claims[0]!.status).toBe('grounded');
  });

  it('handles the style "Sentence. [id] Next sentence. [id]" (citation after the full stop)', () => {
    const answer =
      'Refunds are available within 30 days of purchase. [aaaaaaaaaaaaaaaa] ' +
      'Requests are reviewed in five business days. [aaaaaaaaaaaaaaaa]';
    const result = checkGroundedness(answer, CHUNKS);
    expect(result.claims).toHaveLength(2);
    expect(result.claims.map((c) => c.status)).toEqual(['grounded', 'grounded']);
  });

  it('still flags an uncited sentence in that style', () => {
    const answer =
      'Refunds are available within 30 days of purchase. [aaaaaaaaaaaaaaaa] ' +
      'Everybody also receives a free puppy.';
    const result = checkGroundedness(answer, CHUNKS);
    expect(result.claims.map((c) => c.status)).toEqual(['grounded', 'no_citation']);
  });

  it('accepts a claim supported by one of several cited chunks', () => {
    const result = checkGroundedness(
      'Bank transfer is only available on annual plans [aaaaaaaaaaaaaaaa] [bbbbbbbbbbbbbbbb].',
      CHUNKS,
    );
    expect(result.claims[0]!.status).toBe('grounded');
  });

  it('treats an answer with no claims as fully grounded', () => {
    expect(checkGroundedness('', CHUNKS).ratio).toBe(1);
  });
});
