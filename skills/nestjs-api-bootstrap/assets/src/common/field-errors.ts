import { HttpStatus, UnprocessableEntityException, ValidationPipe, type ArgumentMetadata, type PipeTransform, type ValidationError } from '@nestjs/common';

export interface FieldError {
  /** Dotted path from the root of the input. */
  path: string;
  message: string;
}

const MAX_FIELDS = 100;
const MAX_TEXT = 200;
const MAX_VALUES = 1000;
const MAX_DEPTH = 64;

/** Rejects unknown fields and reports `{path, message}` per failed rule; ErrorFilter puts them into `details.fields`. */
export const validationPipe = (): ValidationPipe =>
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
    // The value is needed to recognise a message that repeats it. It never leaves this file.
    validationError: { target: false, value: true },
    exceptionFactory: (errors) => invalid(fieldErrors(errors)),
  });

const invalid = (fields: FieldError[]) => new UnprocessableEntityException({ message: fields });

/** Comes before every other pipe: ValidationPipe drops `__proto__` silently and answers 500 to a deeply nested body. */
export class HostileKeysPipe implements PipeTransform {
  transform(value: unknown, { type }: ArgumentMetadata): unknown {
    const pending = type === 'body' ? [{ value, path: '', depth: 0 }] : [];
    for (let next = pending.pop(); next; next = pending.pop()) {
      const { path, depth } = next;
      if (!isPlain(next.value)) continue;
      if (depth > MAX_DEPTH) throw invalid([{ path: '', message: 'is nested too deeply' }]);
      for (const [key, child] of Object.entries(next.value)) {
        if (key === '__proto__' || (key === 'constructor' && isPlain(child) && Object.hasOwn(child, 'prototype'))) {
          throw invalid([{ path: (path + key).slice(0, MAX_TEXT), message: 'is not allowed' }]);
        }
        pending.push({ value: child, path: `${path}${key}.`, depth: depth + 1 });
      }
    }
    return value;
  }
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return Array.isArray(value) || proto === null || proto === Object.prototype;
}

function fieldErrors(errors: readonly ValidationError[], parent = ''): FieldError[] {
  const fields: FieldError[] = [];
  for (const error of errors) {
    if (fields.length >= MAX_FIELDS) break;
    const path = parent + error.property;
    for (const [rule, message] of Object.entries(error.constraints ?? {})) {
      const unknown = rule === 'whitelistValidation';
      fields.push({
        path: path.slice(0, MAX_TEXT),
        message: unknown ? 'is not allowed' : repeats(message.toLowerCase(), error.value) ? 'is not valid' : message.slice(0, MAX_TEXT),
      });
    }
    fields.push(...fieldErrors(error.children ?? [], `${path}.`));
  }
  return fields.slice(0, MAX_FIELDS);
}

/** Messages written in a DTO can hold `$value` or call a function with it. Fail closed: too many values count as repeated. */
function repeats(text: string, value: unknown): boolean {
  const words = new Set(text.split(/[^\p{L}\p{N}]+/u));
  const pending = [value];
  for (let seen = 0; pending.length > 0; seen += 1) {
    if (seen > MAX_VALUES) return true;
    const next = pending.pop();
    if (typeof next === 'object' && next !== null) pending.push(...(Object.values(next) as unknown[]).slice(0, MAX_VALUES + 1));
    else if (typeof next === 'string' || typeof next === 'number') {
      const needle = String(next).trim().toLowerCase();
      // Short values match as whole words only, otherwise "a" would hide every message.
      if (needle.length < 4 ? words.has(needle) && needle !== '' : text.includes(needle)) return true;
    }
  }
  return false;
}
