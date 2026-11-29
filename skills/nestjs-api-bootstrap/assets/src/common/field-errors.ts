import { HttpStatus, UnprocessableEntityException, ValidationPipe, type ArgumentMetadata, type PipeTransform, type ValidationError } from '@nestjs/common';

export interface FieldError {
  /** Dotted path from the root of the input. */
  path: string;
  message: string;
}

const MAX_FIELDS = 100;
const MAX_TEXT = 200;
const MAX_DEPTH = 64;
const MAX_MESSAGE = 1000;
/** List items and object properties of one body. Nest validates every item before a maximum length counts, so 1 MB can fill a heap. */
const MAX_VALUES = 10_000;
/** All names from the root to a value together. */
const MAX_NAMES = 1000;

/** Rejects unknown fields and reports `{path, message}` per failed rule; ErrorFilter puts them into `details.fields`. */
export const validationPipe = (): ValidationPipe =>
  new StrictValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
    // The whole input is needed to recognise a message that repeats a part of it. It never leaves this file.
    validationError: { target: true, value: true },
    exceptionFactory: (errors) => invalid(fieldErrors(errors, new InputTexts(errors[0]?.target))),
  });

const invalid = (fields: FieldError[]) => new UnprocessableEntityException({ message: fields });

/** Nest turns a text parameter into NaN (or 0 for an empty one) when its type is number. This also answers before ParseIntPipe. */
class StrictValidationPipe extends ValidationPipe {
  override async transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    const { type, metatype, data } = metadata;
    if (metatype === Number && data && (type === 'param' || type === 'query') && value !== undefined && !isNumeric(value)) {
      throw invalid([{ path: cut(data), message: 'must be a number' }]);
    }
    return (await super.transform(value, metadata)) as unknown;
  }
}

const isNumeric = (value: unknown): boolean =>
  (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) || (typeof value === 'number' && Number.isFinite(value));

/** Comes before every other pipe: ValidationPipe drops `__proto__` silently and answers 500 to a deeply nested body. */
export class HostileKeysPipe implements PipeTransform {
  private readonly maxValues: number;

  /** Raise `maxValues` only together with the body size limit, and measure the memory. */
  constructor({ maxValues = MAX_VALUES }: { maxValues?: number } = {}) {
    if (!Number.isSafeInteger(maxValues) || maxValues < 1) throw new RangeError('maxValues must be a positive whole number');
    this.maxValues = maxValues;
  }

  transform(value: unknown, { type }: ArgumentMetadata): unknown {
    if (type === 'body') rejectHostileInput(value, this.maxValues);
    return value;
  }
}

/** Recursion goes MAX_DEPTH deep at most, and the one path array is shared. */
function rejectHostileInput(input: unknown, maxValues: number): void {
  const tooMany = `has more than ${String(maxValues)} values`;
  const path: string[] = [];
  let values = 0;
  const reject = (message: string, at: readonly string[] = []): never => {
    throw invalid([{ path: cut(at.map(cut).join('.')), message }]);
  };
  const visit = (value: unknown, names: number): void => {
    if (!isPlain(value)) return;
    if (path.length > MAX_DEPTH) reject('is nested too deeply');
    // Before the keys are listed: they would be a second copy of a long list.
    if (Array.isArray(value) && values + value.length > maxValues) reject(tooMany);
    const keys = Object.keys(value);
    values += keys.length;
    if (values > maxValues) reject(tooMany);
    for (const key of keys) {
      const child = value[key];
      if (key === '__proto__' || (key === 'constructor' && isPlain(child) && Object.hasOwn(child, 'prototype'))) {
        reject('is not allowed', [...path, key]);
      }
      if (names + key.length > MAX_NAMES) reject('has a name that is too long');
      path.push(key);
      visit(child, names + key.length);
      path.pop();
    }
  };
  visit(input, 0);
}

const cut = (text: string) => text.slice(0, MAX_TEXT);

function isPlain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return Array.isArray(value) || proto === null || proto === Object.prototype;
}

function fieldErrors(errors: readonly ValidationError[], input: InputTexts, parent = ''): FieldError[] {
  const fields: FieldError[] = [];
  for (const error of errors) {
    if (fields.length >= MAX_FIELDS) break;
    const path = parent + cut(error.property);
    for (const [rule, message] of Object.entries(error.constraints ?? {})) {
      const unknown = rule === 'whitelistValidation';
      fields.push({ path: cut(path), message: unknown ? 'is not allowed' : input.isRepeatedIn(message, error.value) ? 'is not valid' : cut(message) });
    }
    fields.push(...fieldErrors(error.children ?? [], input, `${path}.`));
  }
  return fields.slice(0, MAX_FIELDS);
}

/**
 * Messages written in a DTO can hold `$value`, or call a function with the whole object. Found: a value of the input as it is, also
 * inside a JSON string. Not found: part of a value, a transformed value, a value under 4 characters of another field.
 * Fail closed: too many values to compare count as repeated.
 */
class InputTexts {
  private readonly cache = new Map<unknown, Set<string> | undefined>();
  private readonly root: unknown;

  constructor(root: unknown) {
    this.root = root;
  }

  isRepeatedIn(message: string, own: unknown): boolean {
    if (message.length > MAX_MESSAGE) return true;
    const text = message.toLowerCase();
    const words = new Set(text.split(/[^\p{L}\p{N}]+/u));
    const all = this.textsOf(this.root);
    const mine = this.textsOf(own);
    if (!all || !mine) return true;
    // Short values match as whole words only and only for the field itself, otherwise "a" or 1 would hide every message.
    for (const needle of mine) if (words.has(needle)) return true;
    for (const set of [mine, all]) for (const needle of set) if (needle.length >= 4 && text.includes(needle)) return true;
    return false;
  }

  private textsOf(value: unknown): Set<string> | undefined {
    if (!this.cache.has(value)) this.cache.set(value, texts(value));
    return this.cache.get(value);
  }
}

/** Every string and number in the value, lower case; undefined when there are too many to compare. */
function texts(value: unknown): Set<string> | undefined {
  const found = new Set<string>();
  const pending = [value];
  for (let seen = 0; pending.length > 0; seen += 1) {
    if (seen + pending.length > MAX_VALUES * 2) return undefined;
    const next = pending.pop();
    if (typeof next === 'object' && next !== null) {
      const children: unknown[] = Object.values(next);
      if (children.length > MAX_VALUES) return undefined;
      pending.push(...children);
    } else if (typeof next === 'string' || typeof next === 'number') {
      const text = String(next).trim();
      if (text === '') continue;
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
