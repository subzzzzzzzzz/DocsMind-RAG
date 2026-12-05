import { describe, expect, it } from 'vitest';
import { chunkDocument } from '../src/domain/chunker.ts';

const OPTIONS = { maxChars: 200, overlapChars: 40 };
const chunk = (content: string, source = 'doc.md', tenant = 't1') =>
  chunkDocument(tenant, source, content, OPTIONS);

describe('chunkDocument: sections', () => {
  it('creates one chunk per heading section with the heading path', () => {
    const chunks = chunk('# Guide\n\nIntro text.\n\n## Install\n\nRun the installer.');
    expect(chunks.map((c) => c.metadata.section)).toEqual(['Guide', 'Guide > Install']);
    expect(chunks[1]!.text).toContain('Run the installer.');
  });

  it('builds nested paths and resets deeper levels on a new heading', () => {
    const chunks = chunk('# A\n\n## B\n\nb text\n\n### C\n\nc text\n\n## D\n\nd text');
    expect(chunks.map((c) => c.metadata.section)).toEqual(['A > B', 'A > B > C', 'A > D']);
  });

  it('puts text before the first heading in a "(no heading)" section', () => {
    const chunks = chunk('Just some plain text.');
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.metadata.section).toBe('(no heading)');
    expect(chunks[0]!.text).toBe('Just some plain text.');
  });

  it('does not treat # lines inside code fences as headings', () => {
    const chunks = chunk('# Setup\n\n```bash\n# not a heading\nnpm ci\n```');
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.text).toContain('# not a heading');
  });

  it('skips sections that have no body text', () => {
    const chunks = chunk('# Parent\n\n## Child\n\nchild text');
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.metadata.section).toBe('Parent > Child');
  });

  it('returns no chunks for empty or whitespace-only input', () => {
    expect(chunk('')).toEqual([]);
    expect(chunk('   \n\n  ')).toEqual([]);
  });

  it('handles Windows line endings', () => {
    const chunks = chunk('# A\r\n\r\ntext a\r\n\r\n# B\r\n\r\ntext b');
    expect(chunks.map((c) => c.metadata.section)).toEqual(['A', 'B']);
  });
});

describe('chunkDocument: long sections', () => {
  const words = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ');

  it('splits an oversized section into several chunks', () => {
    const chunks = chunk(`# Long\n\n${words}`);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((c) => c.metadata.section === 'Long')).toBe(true);
  });

  it('keeps each chunk body within the size limit', () => {
    const prefix = 'Long\n\n'.length;
    for (const c of chunk(`# Long\n\n${words}`)) {
      expect(c.text.length - prefix).toBeLessThanOrEqual(OPTIONS.maxChars);
    }
  });

  it('repeats text between consecutive chunks (overlap)', () => {
    const chunks = chunk(`# Long\n\n${words}`);
    const first = chunks[0]!.text.split(/\s+/);
    const second = new Set(chunks[1]!.text.split(/\s+/));
    // The last words of chunk 1 reappear at the start of chunk 2.
    expect(first.slice(-3).some((w) => second.has(w))).toBe(true);
  });

  it('never loses a word: every word appears in some chunk', () => {
    const all = chunk(`# Long\n\n${words}`)
      .map((c) => c.text)
      .join(' ');
    for (let i = 0; i < 120; i++) expect(all).toContain(`word${i}`);
  });

  it('never cuts a word in half', () => {
    for (const c of chunk(`# Long\n\n${words}`)) {
      for (const token of c.text.split(/\s+/).filter((t) => t.startsWith('word'))) {
        expect(token).toMatch(/^word\d+$/);
      }
    }
  });

  it('terminates on a long text without spaces', () => {
    // Digits make every window different (identical windows would be de-duplicated).
    const chunks = chunk(Array.from({ length: 300 }, (_, i) => i).join(''));
    expect(chunks.length).toBeGreaterThan(1);
  });
});

describe('chunkDocument: metadata and ids', () => {
  it('records tenant, source, section and content hash', () => {
    const [c] = chunk('# A\n\ntext', 'a.md', 'tenantX');
    expect(c!.metadata).toMatchObject({ tenantId: 'tenantX', source: 'a.md', section: 'A' });
    expect(c!.metadata.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('gives the same ids for the same input (deterministic)', () => {
    expect(chunk('# A\n\ntext').map((c) => c.id)).toEqual(chunk('# A\n\ntext').map((c) => c.id));
  });

  it('keeps the id of an unchanged chunk when another section is edited', () => {
    const before = chunk('# A\n\nalpha\n\n# B\n\nbeta');
    const after = chunk('# A\n\nalpha\n\n# B\n\nbeta CHANGED');
    expect(after[0]!.id).toBe(before[0]!.id);
    expect(after[1]!.id).not.toBe(before[1]!.id);
  });

  it('gives different ids to the same text in different sources', () => {
    expect(chunk('# A\n\ntext', 'one.md')[0]!.id).not.toBe(chunk('# A\n\ntext', 'two.md')[0]!.id);
  });

  it('keeps a duplicated section only once', () => {
    expect(chunk('# A\n\nsame\n\n# A\n\nsame')).toHaveLength(1);
  });
});

describe('chunkDocument: option validation', () => {
  it('rejects overlap >= maxChars', () => {
    expect(() => chunkDocument('t', 's', 'x', { maxChars: 50, overlapChars: 50 })).toThrow();
  });

  it('rejects a non-positive maxChars', () => {
    expect(() => chunkDocument('t', 's', 'x', { maxChars: 0, overlapChars: 0 })).toThrow();
  });
});
