/**
 * Application logger (pino, structured JSON).
 *
 * Rule: never log API keys or document text. Log ids and counts only.
 */
import { pino, type Logger } from 'pino';

/**
 * Creates the application logger.
 *
 * @param level - Minimum level to emit (from `LOG_LEVEL`).
 * @returns A pino logger.
 */
export function createLogger(level: string): Logger {
  return pino({ level });
}
