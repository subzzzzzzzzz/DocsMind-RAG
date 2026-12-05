import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/http/app.ts';

describe('GET /health', () => {
  it('returns 200 and status ok', async () => {
    const response = await request(createApp()).get('/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });
});
