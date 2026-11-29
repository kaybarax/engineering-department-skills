import { inspect } from 'node:util';

import type { StandardSchemaV1 } from '@standard-schema/spec';
import { afterEach, describe, expect, it } from 'vitest';

import { validationBody, validationFailure } from '../../src/validation/http-error.js';
import { parse, parseAsync } from '../../src/validation/parse.js';
import { ValidationError } from '../../src/validation/validation-error.js';
import { libraries } from './libraries.js';

const valid = () => ({
  email: 'ada@example.com',
  password: 'long-enough-1',
  age: 36,
  tags: ['maths', 'engines'],
  address: { city: 'London', country: 'GB' },
});

function failure(schema: StandardSchemaV1, input: unknown): ValidationError {
  try {
    parse(schema, input);
  } catch (error) {
    if (error instanceof ValidationError) return error;
    throw error;
  }
  throw new Error('the input was accepted');
}
const paths = (error: ValidationError) => error.fields.map((f) => f.path).sort();

/** Raw JSON text: only JSON.parse makes __proto__ an own key. A literal would set the prototype and test nothing. */
const withJson = (text: string): unknown => JSON.parse(JSON.stringify(valid()).replace(/\}$/, `,${text}}`));

/** Everything a logger or an error handler could print. */
function everythingPrintable(error: ValidationError): string {
  const mapped = validationFailure(error);
  return [
    error.message,
    String(error),
    error.stack,
    JSON.stringify(error),
    JSON.stringify(Object.entries(error)),
    inspect(error, { depth: null, showHidden: true }),
    mapped && JSON.stringify(validationBody(mapped, 'request-1')),
  ].join('\n');
}

afterEach(() => {
  expect(Object.getOwnPropertyNames(Object.prototype)).not.toContain('polluted');
});

describe.each(libraries)('parse with $name', ({ schema }) => {
  it('returns the typed value', async () => {
    expect(parse(schema, valid())).toEqual(valid());
    await expect(parseAsync(schema, valid())).resolves.toEqual(valid());
  });

  it('rejects an unknown key, also in a nested object', () => {
    expect(paths(failure(schema, { ...valid(), isAdmin: true }))).toEqual(['isAdmin']);
    expect(paths(failure(schema, { ...valid(), address: { ...valid().address, isAdmin: true } }))).toEqual(['address.isAdmin']);
  });

  it.each([
    ['"__proto__":{"polluted":true}', '__proto__'],
    ['"address":{"city":"London","country":"GB","__proto__":{"polluted":true}}', 'address.__proto__'],
    ['"tags":["a",{"__proto__":{"polluted":true}}]', 'tags.1.__proto__'],
    ['"constructor":{"prototype":{"polluted":true}}', 'constructor'],
    ['"constructor":1', 'constructor'],
    ['"address":{"city":"London","country":"GB","constructor":"x"}', 'address.constructor'],
    ['"toString":"x"', 'toString'],
  ])('rejects %s', (json, path) => {
    expect(paths(failure(schema, withJson(json)))).toContain(path);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('does not coerce', () => {
    expect(paths(failure(schema, { ...valid(), age: '36' }))).toEqual(['age']);
    expect(paths(failure(schema, { ...valid(), tags: 'maths' }))).toEqual(['tags']);
    expect(paths(failure(schema, { ...valid(), address: { city: 1, country: 'GB' } }))).toEqual(['address.city']);
    expect(paths(failure(schema, { ...valid(), address: JSON.stringify(valid().address) }))).toEqual(['address']);
  });

  it('rejects an over-long string and an over-long array', () => {
    expect(paths(failure(schema, { ...valid(), password: `1${'x'.repeat(128)}` }))).toEqual(['password']);
    expect(paths(failure(schema, { ...valid(), tags: Array.from({ length: 11 }, () => 'a') }))).toEqual(['tags']);
  });

  it('rejects input that is not an object', () => {
    for (const input of [undefined, null, 'text', 1, []]) expect(failure(schema, input).fields.length).toBeGreaterThan(0);
  });

  it('lists every failing field with a dotted path', () => {
    const error = failure(schema, { email: 'x', password: 'long-enough-1', age: -1, tags: ['ok', ''], address: { city: '', country: 'gb' } });
    expect(new Set(paths(error))).toEqual(new Set(['address.city', 'address.country', 'age', 'email', 'tags.1']));
    expect(error.fields.filter((f) => f.message === '')).toEqual([]);
  });

  it.each<{ password: unknown; rule: string }>([
    { password: 'hunter2', rule: 'too short' },
    { password: 'Correct-Horse-Battery', rule: 'pattern' },
    { password: '  Padded-Horse-Battery  ', rule: 'pattern, padded' },
    { password: 'quote"d (horse) because with value received', rule: 'pattern, punctuation' },
    { password: '9'.repeat(200), rule: 'too long' },
    { password: 987654321, rule: 'wrong type' },
    { password: ['Secret-In-Array'], rule: 'wrong type' },
    { password: { secret: 'Secret-In-Object' }, rule: 'wrong type' },
  ])('does not leak a rejected password ($rule)', ({ password }) => {
    const error = failure(schema, { ...valid(), password, age: 'Secret-Age', address: { city: 'London', country: 'Secret-Country' } });
    expect(new Set(paths(error))).toContain('password');
    const text = everythingPrintable(error).toLowerCase();
    const secrets = [password, 'Secret-Age', 'Secret-Country'].flatMap((s): unknown[] => (typeof s === 'object' && s ? Object.values(s) : [s])).map(String);
    expect(secrets.filter((s) => text.includes(s.trim().toLowerCase()))).toEqual([]);
    // Bun adds the place where the error was made.
    const place = ['column', 'line', 'originalColumn', 'originalLine', 'sourceURL'];
    expect(Reflect.ownKeys(error).map(String).filter((key) => !place.includes(key)).sort()).toEqual(['fields', 'message', 'name', 'stack']);
    expect(error.fields.flatMap((f) => Object.keys(f)).filter((k) => k !== 'path' && k !== 'message')).toEqual([]);
  });

  it('rejects deep nesting without exhausting the stack', () => {
    const deep: unknown = JSON.parse(`${'['.repeat(5000)}${']'.repeat(5000)}`);
    expect(failure(schema, { ...valid(), tags: deep }).fields).toEqual([{ path: '', message: 'is nested too deeply (limit 64)' }]);
  });
});

/** A schema of a library nobody has heard of, with full control over the issues. */
const fake = (vendor: string, issues: readonly StandardSchemaV1.Issue[]): StandardSchemaV1 => ({
  '~standard': { version: 1, vendor, validate: () => ({ issues }) },
});

describe('parse with any library', () => {
  it('uses a generic message when the library is unknown', () => {
    const error = failure(fake('other', [{ message: 'got Tr0ub4dor', path: ['password'] }]), { password: 'Tr0ub4dor' });
    expect(error.fields).toEqual([{ path: 'password', message: 'is not valid' }]);
  });

  it('drops a schema message that interpolates the input', () => {
    const schema = fake('zod', [
      { message: 'Tr0ub4dor is too weak', path: ['password'] },
      { message: 'pin 42 is taken', path: ['pin'] },
      { message: 'got "a\\"quote"', path: ['quoted'] },
      { message: 'must have 42 digits', path: [{ key: 'other' }] },
    ]);
    expect(failure(schema, { password: ' tr0ub4dor', pin: 42, quoted: 'a"quote', other: 4 }).fields).toEqual([
      { path: 'password', message: 'is not valid' },
      { path: 'pin', message: 'is not valid' },
      { path: 'quoted', message: 'is not valid' },
      { path: 'other', message: 'must have 42 digits' },
    ]);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['the value of another field', { a: 'x', b: 'Tr0ub4dor' }, 'differs from Tr0ub4dor'],
    ['the value of a nested field', { a: 'x', b: [{ c: ' TR0UB4DOR ' }] }, 'tr0ub4dor is too weak'],
    ['a number of another field', { a: 'x', b: 4829 }, 'got 4829'],
    ['a value inside a JSON string', { a: JSON.stringify({ c: ['Tr0ub4dor'] }) }, 'bad Tr0ub4dor'],
    ['a number inside a JSON string', { a: '{"c":4829}' }, 'bad 4829'],
    ['a value inside JSON inside JSON', { a: 'x', b: JSON.stringify(JSON.stringify({ c: 'Tr0ub4dor' })) }, 'bad Tr0ub4dor'],
    ['an escaped value of another field', { a: 'x', b: 'Tr0ub"4dor' }, 'got "Tr0ub\\"4dor"'],
    ['a long message', { a: 'x', b: 'y'.repeat(3000) }, 'y'.repeat(3000)],
    ['a very long message', { a: 'x' }, ' must be '.repeat(120_000)],
  ])('drops a message that repeats %s', (_name, input, message) => {
    for (const vendor of ['zod', 'joi', 'valibot']) {
      expect(failure(fake(vendor, [{ message, path: ['a'] }]), input).fields).toEqual([{ path: 'a', message: 'is not valid' }]);
    }
  });

  it('keeps a message that only shares short values with other fields', () => {
    const message = 'must have 1 to 99 characters';
    expect(failure(fake('zod', [{ message, path: ['a'] }]), { a: 'x', b: 1, c: 'to' }).fields).toEqual([{ path: 'a', message }]);
  });

  it.each([
    ['zod', "Invalid enum value. Expected 'a', received 'x-9'", 'Invalid enum value. Expected \'a\''],
    ['zod', 'Invalid input: expected number, received string', 'Invalid input: expected number, received string'],
    ['valibot', 'Invalid type: Expected number but received "x-9"', 'Invalid type: Expected number'],
    ['valibot', 'Invalid email: Received "x-9"', 'Invalid email'],
    ['joi', '"code" with value "x-9" fails to match the required pattern: /a/', 'is not valid'],
    ['joi', '"code" failed custom validation because x-9', 'is not valid'],
    ['joi', '"code" must be a string', '"code" must be a string'],
    ['arktype', 'code must be a number (was "x-9")', 'code must be a number'],
    ['arktype', 'code ("x-9") must be...\n  an email address', 'is not valid'],
    ['arktype', 'code must be "a" (was "x-9")', 'is not valid'],
  ])('keeps the safe part of a %s message: %s', (vendor, message, expected) => {
    // The path is missing from the input, so only the first line of defence is at work.
    expect(failure(fake(vendor, [{ message, path: ['code'] }]), {}).fields).toEqual([{ path: 'code', message: expected }]);
  });

  it('gives up on a value with too many parts to check', () => {
    const list = JSON.stringify(Array.from({ length: 12_000 }, (_, i) => `item-${i}`));
    expect(failure(fake('zod', [{ message: 'must be short', path: ['list'] }]), { list }).fields).toEqual([{ path: 'list', message: 'is not valid' }]);
  });

  it('limits the number of fields and the length of client text', () => {
    const error = failure(fake('zod', Array.from({ length: 500 }, () => ({ message: 'm'.repeat(9000), path: ['k'.repeat(9000)] }))), {});
    expect(error.fields).toHaveLength(100);
    expect(error.fields.filter((f) => f.path.length > 200 || f.message.length > 200)).toEqual([]);
  });

  const open: StandardSchemaV1 = { '~standard': { version: 1, vendor: 'other', validate: (value) => ({ value }) } };
  const root = (message: string) => [{ path: '', message }];

  it.each<[string, unknown]>([
    ['a wide list', Array(20_001).fill(1)],
    ['a list with a huge length', Object.assign([], { length: 4_000_000_000 })],
    ['a wide object', Object.fromEntries(Array.from({ length: 20_001 }, (_, i) => [`k${i}`, 1]))],
    ['many small lists', Array.from({ length: 4000 }, () => Array<number>(5).fill(1))],
    ['nested wide lists', JSON.parse(`${'['.repeat(60)}${Array(20_000).fill('[]').join()}${']'.repeat(60)}`)],
  ])('refuses too many values: %s', (_name, input) => {
    expect(failure(open, input).fields).toEqual(root('has too many values (limit 20000)'));
  });

  it('lets one call accept more values', async () => {
    const input = Array(40_000).fill(1);
    expect(parse(open, input, { maxValues: 40_000 })).toBe(input);
    await expect(parseAsync(open, input, { maxValues: 40_000 })).resolves.toBe(input);
    const fields = root('has too many values (limit 39999)');
    expect(() => parse(open, input, { maxValues: 39_999 })).toThrow(expect.objectContaining({ fields }) as Error);
    await expect(parseAsync(open, input, { maxValues: 39_999 })).rejects.toMatchObject({ fields });
  });

  it.each([Number.NaN, -1, '9'])('does not run without a usable limit: %s', (maxValues) => {
    expect(() => parse(open, {}, { maxValues: maxValues as number })).toThrow(TypeError);
  });

  it.each<[string, unknown]>([
    ['1,400 rows of 7 fields', Array.from({ length: 1400 }, (_, i) => ({ a: i, b: 'x', c: true, d: null, e: 1, f: 2, g: 3 }))],
    ['a polygon of 4,000 points', { type: 'Feature', geometry: { type: 'Polygon', coordinates: [Array.from({ length: 4000 }, (_, i) => [i, i])] } }],
  ])('accepts an ordinary large payload: %s', (_name, input) => {
    expect(parse(open, input)).toBe(input);
  });

  it('counts a shared object once and accepts the limit itself', () => {
    const shared = Array(9000).fill(1);
    expect(parse(open, [shared, shared, shared])).toEqual([shared, shared, shared]);
    expect(parse(open, Array(20_000).fill(0))).toHaveLength(20_000);
  });

  it('refuses names that are too long, alone or together', () => {
    const message = 'has names that are too long (limit 1000)';
    expect(failure(open, { ['k'.repeat(1001)]: 1 }).fields).toEqual(root(message));
    expect(failure(open, { ['k'.repeat(400)]: { ['k'.repeat(400)]: [{ ['k'.repeat(400)]: 1 }] } }).fields).toEqual(root(message));
    expect(parse(open, { ['k'.repeat(900)]: 1, ['m'.repeat(900)]: 1 })).toBeDefined();
  });

  it('keeps constructor as data when it is not a pollution attempt', () => {
    expect(parse(open, JSON.parse('{"constructor":"Ferrari"}'))).toEqual({ constructor: 'Ferrari' });
    expect(() => parse(open, JSON.parse('{"a":{"constructor":{"prototype":{"polluted":1}}}}'))).toThrow(ValidationError);
  });

  it('accepts a cyclic value without looping', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(parse(open, cyclic)).toBe(cyclic);
  });

  it('refuses an asynchronous schema in parse and runs it in parseAsync', async () => {
    const schema: StandardSchemaV1 = {
      '~standard': { version: 1, vendor: 'zod', validate: () => Promise.resolve({ issues: [{ message: 'is taken', path: ['email'] }] }) },
    };
    expect(() => parse(schema, {})).toThrow('use parseAsync');
    await expect(parseAsync(schema, {})).rejects.toEqual(new ValidationError([{ path: 'email', message: 'is taken' }]));
  });

  it.each<[string, unknown]>([
    ['a thenable', { then: (resolve: (r: unknown) => void) => resolve({ issues: [{ message: 'no' }] }) }],
    ['a function with then', Object.assign(() => undefined, { then: (resolve: (r: unknown) => void) => resolve({ issues: [] }) })],
    ['a thenable that also has a value', { value: 1, then: () => undefined }],
    ['a rejecting thenable', { then: (_: unknown, reject: (e: Error) => void) => reject(new Error('got hunter2')) }],
  ])('refuses %s in parse', (_name, result) => {
    const schema = { '~standard': { version: 1, vendor: 'zod', validate: () => result } } as unknown as StandardSchemaV1;
    expect(() => parse(schema, {})).toThrow('use parseAsync');
  });

  it('awaits a thenable in parseAsync', async () => {
    const thenable = { then: (resolve: (r: unknown) => void) => resolve({ issues: [{ message: 'is taken', path: ['email'] }] }) };
    const schema = { '~standard': { version: 1, vendor: 'zod', validate: () => thenable } } as unknown as StandardSchemaV1;
    await expect(parseAsync(schema, {})).rejects.toEqual(new ValidationError([{ path: 'email', message: 'is taken' }]));
  });

  it.each<[string, unknown]>([
    ['undefined', undefined],
    ['null', null],
    ['true', true],
    ['an object without value and issues', {}],
    ['issues that are null and no value', { issues: null }],
  ])('never takes %s for a success', async (_name, result) => {
    const schema = { '~standard': { version: 1, vendor: 'zod', validate: () => result } } as unknown as StandardSchemaV1;
    expect(() => parse(schema, {})).toThrow('not a Standard Schema result');
    await expect(parseAsync(schema, {})).rejects.toThrow('not a Standard Schema result');
  });
});
