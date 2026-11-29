import type { StandardSchemaV1 } from '@standard-schema/spec';

import { type FieldError, ValidationError } from './validation-error.js';

const MAX_DEPTH = 64;
const MAX_FIELDS = 100;
const MAX_TEXT = 200;
/** Libraries report every failing value before they apply a maximum length, at up to 2 kB each, so 1 MB can fill a heap. */
const MAX_VALUES = 20_000;
/** Values that are compared with each message, see messageFilter. */
const MAX_COMPARED = 10_000;
/** All names from the root to a value together: some libraries copy them into each message. */
const MAX_NAMES = 1000;
const MAX_MESSAGE = 10_000;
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

export interface ParseOptions {
  /** Highest number of values (list items and object properties, nested ones too), 20,000 by default. Raise it for a route that needs more. */
  readonly maxValues?: number;
}

/** Validates untrusted input once, at the boundary. The result is the only value the rest of the code uses. */
export function parse<S extends StandardSchemaV1>(schema: S, input: unknown, options?: ParseOptions): StandardSchemaV1.InferOutput<S> {
  rejectHostileInput(input, options);
  const result = schema['~standard'].validate(input);
  if (isThenable(result)) {
    Promise.resolve(result).catch(() => undefined);
    throw new TypeError('This schema is asynchronous, or one of its checks threw; use parseAsync');
  }
  return unwrap(schema, result, input);
}

export async function parseAsync<S extends StandardSchemaV1>(
  schema: S,
  input: unknown,
  options?: ParseOptions,
): Promise<StandardSchemaV1.InferOutput<S>> {
  rejectHostileInput(input, options);
  return unwrap(schema, await schema['~standard'].validate(input), input);
}

/** Not only native promises: a thenable read as a result has no issues and would look valid. */
function isThenable(value: unknown): value is PromiseLike<unknown> {
  const isObject = (typeof value === 'object' && value !== null) || typeof value === 'function';
  return isObject && typeof (value as { then?: unknown }).then === 'function';
}

function unwrap<S extends StandardSchemaV1>(schema: S, result: StandardSchemaV1.Result<unknown>, input: unknown) {
  const { issues, value } = checked(result);
  if (!issues) return value as StandardSchemaV1.InferOutput<S>;
  const safeMessage = messageFilter(SAFE_PART[schema['~standard'].vendor], input);
  const fields: FieldError[] = [];
  for (const issue of issues) {
    if (fields.length >= MAX_FIELDS) break;
    const path = (issue.path ?? []).slice(0, MAX_DEPTH + 1).map((s) => (typeof s === 'object' ? s.key : s));
    const unknown = unknownKeys(issue);
    if (unknown) fields.push(...unknown.map((key) => field([...path, key], 'is not allowed')));
    else fields.push(field(path, safeMessage(issue.message, valueAt(input, path))));
  }
  throw new ValidationError(fields.slice(0, MAX_FIELDS));
}

/** Fails closed: a result with neither issues nor a value is not a success. */
function checked(result: StandardSchemaV1.Result<unknown>): { issues?: readonly StandardSchemaV1.Issue[] | undefined; value?: unknown } {
  if (typeof result !== 'object' || result === null || !(result.issues || 'value' in result)) {
    throw new TypeError('The schema returned something that is not a Standard Schema result');
  }
  return result;
}

const cut = (text: string) => text.slice(0, MAX_TEXT);
// Each part is cut before joining, so that no field holds on to a copy of a long name.
const field = (path: readonly PropertyKey[], message: string): FieldError => ({ path: cut(path.map((part) => cut(String(part))).join('.')), message });

/** Zod reports unknown keys in one issue on the parent; the others report one issue per key. */
function unknownKeys(issue: StandardSchemaV1.Issue): string[] | undefined {
  const { code, keys } = issue as { code?: unknown; keys?: unknown };
  return code === 'unrecognized_keys' && Array.isArray(keys) ? keys.slice(0, MAX_FIELDS).map(String) : undefined;
}

/**
 * Second line of defence: a message written in the schema may hold input, also of another field. Found: a value of the input
 * as it is, also inside a JSON string. Not found: part of a value, a transformed value, a value under 4 characters of another field.
 */
function messageFilter(safePart: RegExp | undefined, input: unknown): (message: string, own: unknown) => string {
  const cache = new Map<unknown, Set<string> | undefined>();
  const textsOf = (value: unknown) => {
    if (!cache.has(value)) cache.set(value, texts(value));
    return cache.get(value);
  };
  return (message, own) => {
    const kept = message.length > MAX_MESSAGE ? undefined : safePart?.exec(message)?.[0].trim();
    if (!kept || kept.length > MAX_TEXT * 5) return GENERIC;
    const text = kept.toLowerCase();
    const words = new Set(text.split(/[^\p{L}\p{N}]+/u));
    const all = textsOf(input);
    const mine = textsOf(own);
    if (!all || !mine) return GENERIC;
    // Short values match as whole words only and only for the field itself, otherwise "a" or 1 would hide every message.
    for (const needle of mine) if (words.has(needle)) return GENERIC;
    for (const set of [mine, all]) for (const needle of set) if (needle.length >= 4 && text.includes(needle)) return GENERIC;
    return cut(kept);
  };
}

/** Every string and number in the value, lower case; undefined when there are too many to compare. */
function texts(value: unknown): Set<string> | undefined {
  const found = new Set<string>();
  const pending = [value];
  for (let seen = 0; pending.length > 0; seen += 1) {
    if (seen + pending.length > MAX_COMPARED * 2) return undefined;
    const next = pending.pop();
    if (typeof next === 'object' && next !== null) {
      const children: unknown[] = Object.values(next);
      if (children.length > MAX_COMPARED) return undefined;
      pending.push(...children);
    } else if (typeof next === 'string' || typeof next === 'number' || typeof next === 'bigint') {
      const text = String(next).trim();
      if (text === '') continue;
      // Longer than any message that is compared.
      if (text.length <= MAX_MESSAGE) found.add(text.toLowerCase()).add(JSON.stringify(text.toLowerCase()).slice(1, -1));
      if (/^[[{"]/.test(text)) pending.push(parsedJson(text));
    }
  }
  return found;
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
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
 * write to the prototype, so the port rejects it. The limits keep the library from exhausting the stack or the heap.
 * Recursion goes MAX_DEPTH deep at most, and the one path array is shared.
 */
function rejectHostileInput(input: unknown, { maxValues = MAX_VALUES }: ParseOptions = {}): void {
  if (!(typeof maxValues === 'number' && maxValues >= 0)) throw new TypeError('maxValues must be a number'); // NaN would switch the limit off
  const path: string[] = [];
  const seen = new Set<object>();
  let values = 0;
  const tooMany = `has too many values (limit ${maxValues})`;
  const reject = (message: string, at: readonly string[] = []): never => {
    throw new ValidationError([field(at, message)]);
  };
  const visit = (value: unknown, names: number): void => {
    if (!isPlain(value) || seen.has(value)) return;
    if (path.length > MAX_DEPTH) reject(`is nested too deeply (limit ${MAX_DEPTH})`);
    // Before the keys are listed: they would be a second copy of a long list.
    if (Array.isArray(value) && values + value.length > maxValues) reject(tooMany);
    const keys = Object.keys(value);
    if (keys.length === 0) return;
    values += keys.length;
    if (values > maxValues) reject(tooMany);
    seen.add(value);
    for (const key of keys) {
      const child = (value as Record<string, unknown>)[key];
      if (key === '__proto__' || (key === 'constructor' && isPlain(child) && Object.hasOwn(child, 'prototype'))) {
        reject('is not allowed', [...path, key]);
      }
      if (names + key.length > MAX_NAMES) reject(`has names that are too long (limit ${MAX_NAMES})`);
      path.push(key);
      visit(child, names + key.length);
      path.pop();
    }
  };
  visit(input, 0);
}

function isPlain(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) return false;
  if (Array.isArray(value)) return true;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === null || Object.getPrototypeOf(proto) === null;
}
