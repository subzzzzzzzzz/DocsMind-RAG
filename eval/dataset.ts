/**
 * Loads the evaluation dataset from disk.
 *
 * Layout:
 *   eval/corpus/<tenantId>/<file>.md   the documents of each synthetic tenant
 *   eval/questions.json                questions with the expected source section
 *
 * A question with `"expected": null` is deliberately unanswerable: the correct
 * behaviour is to refuse.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/** One document to ingest. */
export interface EvalDocument {
  readonly source: string;
  readonly content: string;
}

/** Schema of one entry in `questions.json`. */
const questionSchema = z.object({
  id: z.string().min(1),
  tenantId: z.string().min(1),
  question: z.string().min(1),
  expected: z.object({ source: z.string().min(1), section: z.string().min(1) }).nullable(),
});

/** One evaluation question. */
export type EvalQuestion = z.infer<typeof questionSchema>;

/** The whole dataset. */
export interface Dataset {
  /** tenantId -> its documents. */
  readonly tenants: ReadonlyMap<string, readonly EvalDocument[]>;
  readonly questions: readonly EvalQuestion[];
}

/** Folder containing this file (the `eval/` directory). */
const EVAL_DIR = fileURLToPath(new URL('./', import.meta.url));

/**
 * Reads and validates the dataset.
 *
 * @param directory - Folder holding `corpus/` and `questions.json` (default: `eval/`).
 * @returns The dataset.
 * @throws Error if the files are malformed, ids repeat, or a question names an unknown tenant.
 */
export function loadDataset(directory: string = EVAL_DIR): Dataset {
  const corpusDir = path.join(directory, 'corpus');
  const tenants = new Map<string, EvalDocument[]>();
  for (const tenantEntry of readdirSync(corpusDir, { withFileTypes: true })) {
    if (!tenantEntry.isDirectory()) continue;
    const tenantDir = path.join(corpusDir, tenantEntry.name);
    const documents = readdirSync(tenantDir)
      .filter((file) => file.endsWith('.md'))
      .sort()
      .map((file) => ({ source: file, content: readFileSync(path.join(tenantDir, file), 'utf8') }));
    tenants.set(tenantEntry.name, documents);
  }

  const raw: unknown = JSON.parse(readFileSync(path.join(directory, 'questions.json'), 'utf8'));
  const questions = z.array(questionSchema).parse(raw);

  const ids = new Set<string>();
  for (const question of questions) {
    if (ids.has(question.id)) throw new Error(`Duplicate question id: ${question.id}`);
    ids.add(question.id);
    if (!tenants.has(question.tenantId)) {
      throw new Error(`Question ${question.id} uses unknown tenant ${question.tenantId}`);
    }
  }
  return { tenants, questions };
}
