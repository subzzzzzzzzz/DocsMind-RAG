import { describe, expect, it } from 'vitest';
import { bm25Rank } from '../src/domain/bm25.ts';
import type { Chunk } from '../src/domain/types.ts';

/** Builds a minimal chunk with the given text. */
const chunk = (id: string, text: string): Chunk => ({
  id,
  text,
  metadata: { tenantId: 't1', source: 'doc.md', section: 'S', contentHash: id },
});

describe('bm25Rank', () => {
  it('ranks the chunk that contains the query word first', () => {
    const hits = bm25Rank(
      [chunk('a', 'billing and invoices'), chunk('b', 'password reset steps')],
      'password',
      5,
    );
    expect(hits.map((h) => h.chunk.id)).toEqual(['b']);
  });

  it('prefers a rare word over a common one', () => {
    const chunks = [
      chunk('common1', 'the system is fast'),
      chunk('common2', 'the system is stable'),
      chunk('rare', 'the system uses kubernetes'),
    ];
    const hits = bm25Rank(chunks, 'system kubernetes', 3);
    expect(hits[0]!.chunk.id).toBe('rare');
  });

  it('scores more repetitions of a word higher', () => {
    const hits = bm25Rank(
      [chunk('once', 'token expires soon here'), chunk('thrice', 'token token token expires')],
      'token',
      2,
    );
    expect(hits[0]!.chunk.id).toBe('thrice');
  });

  it('prefers a shorter chunk when the word count is equal', () => {
    const filler = 'lorem ipsum dolor sit amet '.repeat(10);
    const hits = bm25Rank(
      [chunk('long', `refund ${filler}`), chunk('short', 'refund policy')],
      'refund',
      2,
    );
    expect(hits[0]!.chunk.id).toBe('short');
  });

  it('is case-insensitive', () => {
    expect(bm25Rank([chunk('a', 'Reset PASSWORD')], 'password', 1)).toHaveLength(1);
  });

  it('returns nothing when no chunk shares a word with the query', () => {
    expect(bm25Rank([chunk('a', 'billing')], 'password', 5)).toEqual([]);
  });

  it('returns nothing for an empty query or no chunks', () => {
    expect(bm25Rank([chunk('a', 'billing')], '  ?! ', 5)).toEqual([]);
    expect(bm25Rank([], 'billing', 5)).toEqual([]);
  });

  it('respects topK', () => {
    const chunks = ['a', 'b', 'c'].map((id) => chunk(id, 'shared word'));
    expect(bm25Rank(chunks, 'shared', 2)).toHaveLength(2);
  });

  it('breaks ties deterministically by chunk id', () => {
    const chunks = [chunk('b', 'same text'), chunk('a', 'same text')];
    expect(bm25Rank(chunks, 'same', 2).map((h) => h.chunk.id)).toEqual(['a', 'b']);
  });

  it('gives a positive score even when every chunk contains the word', () => {
    const hits = bm25Rank([chunk('a', 'common'), chunk('b', 'common')], 'common', 2);
    expect(hits.every((h) => h.score > 0)).toBe(true);
  });
});
