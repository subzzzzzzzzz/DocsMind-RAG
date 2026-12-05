import { InMemoryVectorStore } from '../src/adapters/fake/inMemoryVectorStore.js';
import { runVectorStoreContract } from './contracts/vectorStore.contract.js';

runVectorStoreContract('InMemoryVectorStore', () => new InMemoryVectorStore());
