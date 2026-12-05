/**
 * Hashing helper used to identify chunks and detect content changes.
 */
import { createHash } from 'node:crypto';

/**
 * SHA-256 of a string as lowercase hex.
 *
 * @param value - Text to hash (UTF-8).
 * @returns 64-character hex digest; identical input always gives identical output.
 */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
