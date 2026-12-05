import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestContext } from './helpers.ts';

const BODY = { source: 'guide.md', content: '# Setup\n\nInstall the tool.\n\n# Usage\n\nRun it.' };

describe('POST /tenants/:tenantId/documents', () => {
  it('ingests a document and returns the summary', async () => {
    const { app, store } = createTestContext();
    const response = await request(app).post('/tenants/acme/documents').send(BODY);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ source: 'guide.md', chunksTotal: 2, chunksAdded: 2 });
    expect(await store.listChunks('acme')).toHaveLength(2);
  });

  it('stores the document under the tenant from the URL only', async () => {
    const { app, store } = createTestContext();
    // A "tenantId" field in the body must be ignored.
    await request(app)
      .post('/tenants/acme/documents')
      .send({ ...BODY, tenantId: 'other' });
    expect(await store.listChunks('acme')).toHaveLength(2);
    expect(await store.listChunks('other')).toHaveLength(0);
  });

  it('re-posting the same file adds nothing and makes no embedding calls', async () => {
    const { app, embedder } = createTestContext();
    await request(app).post('/tenants/acme/documents').send(BODY);
    const calls = embedder.embeddedTextCount;

    const response = await request(app).post('/tenants/acme/documents').send(BODY);

    expect(response.body).toMatchObject({ chunksAdded: 0, chunksUnchanged: 2 });
    expect(embedder.embeddedTextCount).toBe(calls);
  });

  it('returns 400 for a missing source', async () => {
    const response = await request(createTestContext().app)
      .post('/tenants/acme/documents')
      .send({ content: 'text' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('invalid_request');
  });

  it('returns 400 for empty content', async () => {
    const response = await request(createTestContext().app)
      .post('/tenants/acme/documents')
      .send({ source: 'a.md', content: '   ' });
    expect(response.status).toBe(400);
  });

  it('returns 400 when there is no JSON body', async () => {
    const response = await request(createTestContext().app).post('/tenants/acme/documents');
    expect(response.status).toBe(400);
  });

  it('returns 400 for an invalid tenant id', async () => {
    const response = await request(createTestContext().app)
      .post('/tenants/bad%20tenant!/documents')
      .send(BODY);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('invalid_tenant');
  });
});
