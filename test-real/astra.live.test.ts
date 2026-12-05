import { afterAll } from 'vitest';
import { AstraVectorStore } from '../src/adapters/astra/astraVectorStore.ts';
import { runVectorStoreContract } from '../test/contracts/vectorStore.contract.ts';
import { config, hasAstra, temporaryCollectionName } from './helpers.ts';

/**
 * Runs the SAME contract tests as the in-memory store against real Astra, in a
 * throw-away collection that is dropped at the end. The tiny test vectors have 2
 * dimensions, so the collection is created with `dimensions: 2`.
 */
if (hasAstra) {
  let store: AstraVectorStore | undefined;
  const collectionName = temporaryCollectionName();

  runVectorStoreContract('AstraVectorStore (live)', async () => {
    store ??= await AstraVectorStore.create({
      endpoint: config.ASTRA_DB_API_ENDPOINT!,
      token: config.ASTRA_DB_APPLICATION_TOKEN!,
      collectionName,
      dimensions: 2,
    });
    // Each contract test starts from an empty collection.
    await store.collection.deleteMany({});
    return store;
  });

  afterAll(async () => {
    await store?.collection.drop();
  });
}
