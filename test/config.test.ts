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
