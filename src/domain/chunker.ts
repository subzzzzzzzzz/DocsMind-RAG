/**
 * Splits a markdown/text document into chunks.
 *
 * Strategy:
 *  1. Cut the document at headings (`#` to `######`). Each section remembers its
 *     heading path, for example `Setup > Install`.
 *  2. If a section is longer than `maxChars`, cut it into overlapping windows so
 *     that a sentence at a boundary appears in both neighbouring chunks.
 *  3. Prefix every chunk with its heading path so the heading words help both
 *     keyword and vector search.
 *
 * Chunk ids are derived from (source, section, text). Unchanged text therefore
 * keeps the same id, which is what lets incremental indexing skip it.
 */
import { sha256Hex } from './hash.ts';
import type { Chunk, TenantId } from './types.ts';

/** Size settings for the chunker. */
export interface ChunkOptions {
  /** Maximum characters of section text in one chunk (the heading prefix is extra). */
  readonly maxChars: number;
  /** Characters repeated between consecutive chunks of the same section. */
  readonly overlapChars: number;
}

/** Section label for text that appears before the first heading. */
const NO_HEADING = '(no heading)';

/** Matches a markdown heading line, e.g. `## Install`. Group 1 = hashes, 2 = title. */
const HEADING_LINE = /^(#{1,6})\s+(.+?)\s*$/;

/** Matches the start or end of a fenced code block (``` or ~~~). */
const FENCE_LINE = /^\s*(```|~~~)/;

/** A heading section: its path and its body text (heading line excluded). */
interface Section {
  readonly path: string;
  readonly body: string;
}

/**
 * Cuts a document into heading sections.
 *
 * Lines inside fenced code blocks are never treated as headings, because code
 * often contains `# comments`. Sections with no body text are dropped.
 *
 * @param content - Full document text.
 * @returns Sections in document order.
 */
function splitIntoSections(content: string): Section[] {
  const sections: Section[] = [];
  const headingStack: { level: number; title: string }[] = [];
  let currentPath = NO_HEADING;
  let currentLines: string[] = [];
  let insideFence = false;

  const finishSection = (): void => {
    sections.push({ path: currentPath, body: currentLines.join('\n').trim() });
    currentLines = [];
  };

  for (const line of content.split(/\r?\n/)) {
    if (FENCE_LINE.test(line)) {
      insideFence = !insideFence;
      currentLines.push(line);
      continue;
    }
    const heading = insideFence ? null : HEADING_LINE.exec(line);
    if (!heading) {
      currentLines.push(line);
      continue;
    }
    finishSection();
    const level = heading[1]!.length;
    // A heading closes every open heading of the same or deeper level.
    while (headingStack.length > 0 && headingStack[headingStack.length - 1]!.level >= level) {
      headingStack.pop();
    }
    headingStack.push({ level, title: heading[2]! });
    currentPath = headingStack.map((h) => h.title).join(' > ');
  }
  finishSection();

  return sections.filter((section) => section.body.length > 0);
}

/** True when the character is whitespace (or missing, i.e. past the end). */
function isWhitespace(char: string | undefined): boolean {
  return char === undefined || /\s/.test(char);
}

/**
 * Cuts a long text into overlapping windows without splitting words.
 *
 * @param body - Section text.
 * @param options - Window size and overlap.
 * @returns One piece if the text fits, otherwise several overlapping pieces.
 */
function splitWithOverlap(body: string, options: ChunkOptions): string[] {
  const { maxChars, overlapChars } = options;
  if (body.length <= maxChars) return [body];

  const pieces: string[] = [];
  let start = 0;
  while (start < body.length) {
    let end = Math.min(start + maxChars, body.length);
    if (end < body.length) {
      // Move the cut back to a word boundary, but never below half the window.
      const earliestEnd = start + Math.floor(maxChars / 2);
      for (let i = end; i > earliestEnd; i--) {
        if (isWhitespace(body[i])) {
          end = i;
          break;
        }
      }
    }
    const piece = body.slice(start, end).trim();
    if (piece.length > 0) pieces.push(piece);
    if (end >= body.length) break;

    // Next window starts `overlapChars` before this one ended (always moving forward).
    let nextStart = end - overlapChars > start ? end - overlapChars : end;
    // Do not start in the middle of a word.
    while (nextStart < end && !isWhitespace(body[nextStart - 1])) nextStart++;
    start = nextStart;
  }
  return pieces;
}

/**
 * Converts a document into chunks ready to embed and store.
 *
 * @param tenantId - Owner tenant, recorded in each chunk's metadata.
 * @param source - Document name (e.g. `guide.md`).
 * @param content - Document text.
 * @param options - Chunk size settings.
 * @returns Chunks in document order. Identical chunks (same section and text) are
 *   kept once, because a duplicate adds nothing to search.
 * @throws Error if the options are invalid.
 */
export function chunkDocument(
  tenantId: TenantId,
  source: string,
  content: string,
  options: ChunkOptions,
): Chunk[] {
  if (options.maxChars < 1) throw new Error('maxChars must be at least 1');
  if (options.overlapChars < 0 || options.overlapChars >= options.maxChars) {
    throw new Error('overlapChars must be >= 0 and smaller than maxChars');
  }

  const chunks: Chunk[] = [];
  const seenIds = new Set<string>();

  for (const section of splitIntoSections(content)) {
    for (const piece of splitWithOverlap(section.body, options)) {
      const text = section.path === NO_HEADING ? piece : `${section.path}\n\n${piece}`;
      const id = sha256Hex(`${source}\u0000${section.path}\u0000${text}`).slice(0, 16);
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      chunks.push({
        id,
        text,
        metadata: { tenantId, source, section: section.path, contentHash: sha256Hex(text) },
      });
    }
  }
  return chunks;
}
