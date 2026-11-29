import type { StandardSchemaV1 } from '@standard-schema/spec';

import { type FieldError, ValidationError } from './validation-error.js';

const MAX_DEPTH = 64;
const MAX_FIELDS = 100;
const MAX_TEXT = 200;
const MAX_LEAVES = 1000;
const GENERIC = 'is not valid';

/**
 * The part of each library's message that never holds the input. Valibot, ArkType and Yup print the received value, Joi
 * prints it for patterns. A library without an entry works too, with a generic message. Keep it fail-closed.
 */
const SAFE_PART: Readonly<Partial<Record<string, RegExp>>> = {
  zod: /^.*?(?=, received '|$)/s, // Zod 3 enums
  joi: /^(?!.* (?:with value|because) ).*$/s,
  valibot: /^.*?(?=:? (?:but r|R)eceived |$)/s,
  arktype: /^[^("]* must (?:be|not) [^("]*(?= \(|$)/,
};

/** Validates untrusted input once, at the boundary. The result is the only value the rest of the code uses. */
export function parse<S extends StandardSchemaV1>(schema: S, input: unknown): StandardSchemaV1.InferOutput<S> {
  rejectHostileKeys(input);
  const result = schema['~standard'].validate(input);
  if (result instanceof Promise) {
    result.catch(() => undefined);
    throw new TypeError('This schema is asynchronous, or one of its checks threw; use parseAsync');
  }
  return unwrap(schema, result, input);
}

export async function parseAsync<S extends StandardSchemaV1>(schema: S, input: unknown): Promise<StandardSchemaV1.InferOutput<S>> {
  rejectHostileKeys(input);
  return unwrap(schema, await schema['~standard'].validate(input), input);
}

function unwrap<S extends StandardSchemaV1>(schema: S, result: StandardSchemaV1.Result<unknown>, input: unknown) {
  if (!result.issues) return result.value as StandardSchemaV1.InferOutput<S>;
  const safePart = SAFE_PART[schema['~standard'].vendor];
  const fields: FieldError[] = [];
  for (const issue of result.issues) {
    if (fields.length >= MAX_FIELDS) break;
    const path = (issue.path ?? []).map((s) => (typeof s === 'object' ? s.key : s));
    const unknown = unknownKeys(issue);
    if (unknown) fields.push(...unknown.slice(0, MAX_FIELDS).map((key) => field([...path, key], 'is not allowed')));
    else fields.push(field(path, safeMessage(issue.message, safePart, valueAt(input, path))));
  }
  throw new ValidationError(fields.slice(0, MAX_FIELDS));
}

const field = (path: readonly PropertyKey[], message: string): FieldError => ({ path: path.map(String).join('.').slice(0, MAX_TEXT), message });

/** Zod reports unknown keys in one issue on the parent; the others report one issue per key. */
function unknownKeys(issue: StandardSchemaV1.Issue): string[] | undefined {
  const { code, keys } = issue as { code?: unknown; keys?: unknown };
  return code === 'unrecognized_keys' && Array.isArray(keys) ? keys.map(String) : undefined;
}

function safeMessage(message: string, safePart: RegExp | undefined, value: unknown): string {
  const kept = safePart?.exec(message)?.[0].trim();
  // Second line of defence: a message written in the schema may interpolate the input.
  return kept && !echoes(kept.toLowerCase(), value) ? kept.slice(0, MAX_TEXT) : GENERIC;
}

function echoes(text: string, value: unknown): boolean {
  const words = new Set(text.split(/[^\p{L}\p{N}]+/u));
  const pending = [value];
  for (let seen = 0; pending.length > 0; seen += 1) {
    if (seen > MAX_LEAVES) return true;
    const next = pending.pop();
    if (typeof next === 'object' && next !== null) pending.push(...(Object.values(next) as unknown[]).slice(0, MAX_LEAVES + 1));
    else if (typeof next === 'string' || typeof next === 'number' || typeof next === 'bigint') {
      const needle = String(next).trim().toLowerCase();
      // Short values match as whole words only, otherwise "a" would hide every message.
      if (needle.length < 4) {
        if (needle !== '' && words.has(needle)) return true;
      } else if (text.includes(needle) || text.includes(JSON.stringify(needle).slice(1, -1))) return true;
    }
  }
  return false;
}

function valueAt(input: unknown, path: readonly PropertyKey[]): unknown {
  let value = input;
  for (const key of path) {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<PropertyKey, unknown>)[key];
  }
  return value;
}

/**
 * JSON.parse makes __proto__ an own key. Libraries differ (Joi drops it and accepts the input), and a later merge would
 * write to the prototype, so the port rejects it. The depth limit keeps recursive schemas from exhausting the stack.
 */
function rejectHostileKeys(input: unknown): void {
  const pending: { value: unknown; path: readonly string[] }[] = [{ value: input, path: [] }];
  const seen = new Set<object>();
  for (let next = pending.pop(); next; next = pending.pop()) {
    const { value, path } = next;
    if (!isPlain(value) || seen.has(value)) continue;
    seen.add(value);
    if (path.length > MAX_DEPTH) throw new ValidationError([{ path: '', message: 'is nested too deeply' }]);
    for (const key of Object.keys(value)) {
      const child = (value as Record<string, unknown>)[key];
      if (key === '__proto__' || (key === 'constructor' && isPlain(child) && Object.hasOwn(child, 'prototype'))) {
        throw new ValidationError([field([...path, key], 'is not allowed')]);
      }
      if (typeof child === 'object') pending.push({ value: child, path: [...path, key] });
    }
  }
}

function isPlain(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) return false;
  if (Array.isArray(value)) return true;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === null || Object.getPrototypeOf(proto) === null;
}
