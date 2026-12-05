import { InMemoryVectorStore } from '../src/adapters/fake/inMemoryVectorStore.ts';
import { runVectorStoreContract } from './contracts/vectorStore.contract.ts';

runVectorStoreContract('InMemoryVectorStore', () => new InMemoryVectorStore());
