import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestContext } from './helpers.ts';

describe('HTTP hardening: error responses', () => {
  it('returns 400 invalid_json for malformed JSON', async () => {
    const response = await request(createTestContext().app)
      .post('/tenants/acme/ask')
      .set('content-type', 'application/json')
      .send('{"question": ');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('invalid_json');
  });

  it('returns 413 payload_too_large for a body over the limit', async () => {
    const response = await request(createTestContext().app)
      .post('/tenants/acme/documents')
      .send({ source: 'big.md', content: 'x'.repeat(1_100_000) });
    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('payload_too_large');
  });

  it('returns a JSON 404 for unknown routes', async () => {
    const response = await request(createTestContext().app).get('/nope');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });

  it('returns a generic 500 and never leaks the internal error message', async () => {
    const ctx = createTestContext({
      responder: () => {
        throw new Error('upstream failed, key sk-ant-SECRET123');
      },
    });
    await request(ctx.app)
      .post('/tenants/acme/documents')
      .send({ source: 'help.md', content: '# Passwords\n\nTo reset your password open Settings.' });

    const response = await request(ctx.app)
      .post('/tenants/acme/ask')
      .send({ question: 'how do I reset my password' });

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: { code: 'internal_error', message: 'Internal server error' },
    });
    expect(JSON.stringify(response.body)).not.toContain('SECRET123');
    // The details are in the server log, tagged with the request id.
    const errorLog = ctx.logLines.find((line) => line.includes('unhandled error'));
    expect(errorLog).toContain(response.headers['x-request-id']);
  });
});

describe('HTTP hardening: request ids and logging', () => {
  it('generates a request id and returns it in the response header', async () => {
    const response = await request(createTestContext().app).get('/health');
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('keeps a safe incoming request id', async () => {
    const response = await request(createTestContext().app)
      .get('/health')
      .set('X-Request-Id', 'trace-abc_123');
    expect(response.headers['x-request-id']).toBe('trace-abc_123');
  });

  it('replaces an unsafe incoming request id', async () => {
    const response = await request(createTestContext().app)
      .get('/health')
      .set('X-Request-Id', 'bad id with spaces!');
    expect(response.headers['x-request-id']).not.toBe('bad id with spaces!');
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('logs request metadata with the tenant id', async () => {
    const ctx = createTestContext();
    await request(ctx.app).post('/tenants/acme/ask').send({ question: 'hello there' });
    const entry = ctx.logLines.map((l) => JSON.parse(l)).find((l) => l.msg === 'request completed');
    expect(entry).toMatchObject({
      tenantId: 'acme',
      method: 'POST',
      path: '/tenants/acme/ask',
      status: 200,
    });
    expect(entry.requestId).toBeTruthy();
    expect(entry.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('never logs document text, questions, headers or query strings', async () => {
    const ctx = createTestContext();
    await request(ctx.app)
      .post('/tenants/acme/documents?token=QUERYSECRET')
      .set('Authorization', 'Bearer sk-test-HEADERSECRET')
      .send({ source: 'private.md', content: '# Plans\n\nTOPSECRETDOCUMENTTEXT is here.' });
    await request(ctx.app)
      .post('/tenants/acme/ask')
      .send({ question: 'TOPSECRETQUESTION about plans' });

    const logs = ctx.logLines.join('');
    expect(logs.length).toBeGreaterThan(0);
    for (const secret of [
      'TOPSECRETDOCUMENTTEXT',
      'TOPSECRETQUESTION',
      'HEADERSECRET',
      'QUERYSECRET',
    ]) {
      expect(logs).not.toContain(secret);
    }
  });

  it('does not log an invalid tenant id', async () => {
    const ctx = createTestContext();
    await request(ctx.app).post('/tenants/bad!id/ask').send({ question: 'hi' });
    const entry = ctx.logLines.map((l) => JSON.parse(l)).find((l) => l.msg === 'request completed');
    expect(entry.tenantId).toBeUndefined();
  });
});
