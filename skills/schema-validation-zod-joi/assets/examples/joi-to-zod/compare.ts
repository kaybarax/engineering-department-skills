import type { StandardSchemaV1 } from '@standard-schema/spec';

import { parseAsync } from '../../../src/validation/parse.js';
import { ValidationError } from '../../../src/validation/validation-error.js';

export interface Difference {
  input: string;
  before: unknown;
  after: unknown;
}

async function outcome(schema: StandardSchemaV1, input: unknown): Promise<unknown> {
  try {
    return { accepted: await parseAsync(schema, input) };
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    return { rejected: [...new Set(error.fields.map((f) => f.path))].sort() };
  }
}

/** Runs both schemas over named inputs. Compares acceptance, the parsed value and the failing paths, not the wording. */
export async function compareSchemas(before: StandardSchemaV1, after: StandardSchemaV1, inputs: Record<string, unknown>): Promise<Difference[]> {
  const differences: Difference[] = [];
  for (const [input, value] of Object.entries(inputs)) {
    const [b, a] = [await outcome(before, value), await outcome(after, value)];
    if (JSON.stringify(b) !== JSON.stringify(a)) differences.push({ input, before: b, after: a });
  }
  return differences;
}
