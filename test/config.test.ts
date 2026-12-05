import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env.ts';

describe('loadConfig', () => {
  it('applies defaults when no variables are set', () => {
    const config = loadConfig({});
    expect(config.PORT).toBe(3000);
    expect(config.STORE).toBe('memory');
    expect(config.LOG_LEVEL).toBe('info');
  });

  it('treats empty strings as unset', () => {
    const config = loadConfig({ VOYAGE_API_KEY: '', ANTHROPIC_API_KEY: '' });
    expect(config.VOYAGE_API_KEY).toBeUndefined();
    expect(config.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it('rejects an invalid port', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/Invalid environment configuration/);
  });

  it('rejects STORE=astra without Astra credentials', () => {
    expect(() => loadConfig({ STORE: 'astra' })).toThrow(/ASTRA_DB_API_ENDPOINT/);
  });

  it('accepts STORE=astra with credentials', () => {
    const config = loadConfig({
      STORE: 'astra',
      ASTRA_DB_API_ENDPOINT: 'https://example.apps.astra.datastax.com',
      ASTRA_DB_APPLICATION_TOKEN: 'AstraCS:test',
    });
    expect(config.STORE).toBe('astra');
  });
});

describe('loadConfig chunk settings', () => {
  it('has chunk defaults', () => {
    const config = loadConfig({});
    expect(config.CHUNK_MAX_CHARS).toBe(1000);
    expect(config.CHUNK_OVERLAP_CHARS).toBe(200);
  });

  it('rejects an overlap that is not smaller than the chunk size', () => {
    expect(() => loadConfig({ CHUNK_MAX_CHARS: '300', CHUNK_OVERLAP_CHARS: '300' })).toThrow(
      /CHUNK_OVERLAP_CHARS/,
    );
  });
});

describe('loadConfig evidence threshold', () => {
  it('defaults MIN_VECTOR_SCORE to 0.4', () => {
    expect(loadConfig({}).MIN_VECTOR_SCORE).toBe(0.4);
  });

  it('rejects a value outside 0-1', () => {
    expect(() => loadConfig({ MIN_VECTOR_SCORE: '1.5' })).toThrow(/MIN_VECTOR_SCORE/);
  });
});

describe('loadConfig budgets', () => {
  it('has budget defaults', () => {
    const config = loadConfig({});
    expect(config.REQUESTS_PER_MINUTE).toBe(60);
    expect(config.DAILY_TOKEN_BUDGET).toBe(200000);
  });

  it('rejects non-positive budgets', () => {
    expect(() => loadConfig({ REQUESTS_PER_MINUTE: '0' })).toThrow(/REQUESTS_PER_MINUTE/);
    expect(() => loadConfig({ DAILY_TOKEN_BUDGET: '-5' })).toThrow(/DAILY_TOKEN_BUDGET/);
  });
});

describe('loadConfig real-service settings', () => {
  it('has model and collection defaults', () => {
    const config = loadConfig({});
    expect(config.VOYAGE_MODEL).toBe('voyage-4');
    expect(config.ANTHROPIC_MODEL).toBe('claude-sonnet-5-5');
    expect(config.ASTRA_COLLECTION).toBe('docsmind_chunks');
  });

  it('rejects an invalid collection name', () => {
    expect(() => loadConfig({ ASTRA_COLLECTION: 'bad name!' })).toThrow(/ASTRA_COLLECTION/);
  });
});
