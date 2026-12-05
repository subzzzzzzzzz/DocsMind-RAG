import { describe, expect, it } from 'vitest';
import { VoyageEmbedder } from '../src/adapters/voyage/voyageEmbedder.ts';
import { cosineSimilarity } from '../src/domain/vector.ts';
import { config, hasVoyage, patientVoyageOptions } from './helpers.ts';

describe.skipIf(!hasVoyage)('Voyage (live)', () => {
  const embedder = () =>
    new VoyageEmbedder({
      apiKey: config.VOYAGE_API_KEY!,
      model: config.VOYAGE_MODEL,
      ...patientVoyageOptions,
    });

  it('returns 1024-dimension vectors, one per text', async () => {
    const vectors = await embedder().embed(['reset my password', 'quarterly revenue report']);
    expect(vectors).toHaveLength(2);
    expect(vectors.every((v) => v.length === 1024)).toBe(true);
  });

  it('understands meaning: a paraphrase is closer than an unrelated text', async () => {
    const e = embedder();
    const [query] = await e.embed(['I forgot my login credentials'], 'query');
    const docs = await e.embed(
      [
        'To reset your password open Settings, choose Security and click Reset password.',
        'The sandbox data is wiped every Sunday.',
      ],
      'document',
    );
    expect(cosineSimilarity(query!, docs[0]!)).toBeGreaterThan(cosineSimilarity(query!, docs[1]!));
  });
});
