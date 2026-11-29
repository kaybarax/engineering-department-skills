import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const work = mkdtempSync(path.join(tmpdir(), 'limits-'));
afterAll(() => rmSync(work, { recursive: true }));

/** About 1 MB each, the usual body limit. */
const inputs = {
  'nested lists around many empty lists': () => `${'['.repeat(60)}${Array(330_000).fill('[]').join()}${']'.repeat(60)}`,
  'many lists of one': () => `${'['.repeat(60)}${Array(250_000).fill('[0]').join()}${']'.repeat(60)}`,
  'many empty objects': () => `{"list":[${Array(330_000).fill('{}').join()}]}`,
  'many numbers': () => `{"list":[${Array(500_000).fill('1').join()}]}`,
  'many keys': () => `{${Array.from({ length: 90_000 }, (_, i) => `"k${i}":1`).join()}}`,
  'many keys with nested objects': () => `{${Array.from({ length: 70_000 }, (_, i) => `"k${i}":{}`).join()}}`,
  'as many empty objects as the port allows': () => `{"list":[${Array(19_999).fill('{}').join()}]}`,
  'a long key around many values, both allowed': () => `{"${'k'.repeat(990)}":[${Array(19_998).fill('1').join()}]}`,
  'deep lists': () => `${'['.repeat(500_000)}${']'.repeat(500_000)}`,
  'deep objects': () => `${'{"a":'.repeat(160_000)}1${'}'.repeat(160_000)}`,
  'a long key around many values': () => `{"${'k'.repeat(400_000)}":[${Array(300_000).fill('1').join()}]}`,
  'a long key around some values': () => `{"${'k'.repeat(900_000)}":[${Array(9000).fill('1').join()}]}`,
  'long keys on every level': () => `${`{"${'k'.repeat(15_000)}":`.repeat(60)}[${Array(9000).fill('1').join()}]${'}'.repeat(60)}`,
  'a long string': () => `{"name":"${'a'.repeat(1_000_000)}"}`,
  'JSON in a string': () => JSON.stringify({ name: `${'['.repeat(250_000)}${']'.repeat(250_000)}`, other: `[${Array(250_000).fill('1').join()}]` }),
  'JSON in strings in strings': () => {
    let text = `[${Array(1000).fill('1').join()}]`;
    for (let i = 0; i < 8; i += 1) text = JSON.stringify([text]);
    return `{"name":"x","list":${text}}`;
  },
  'many strings': () => JSON.stringify({ name: 'x', list: Array.from({ length: 9000 }, (_, i) => `value ${i} ${'y'.repeat(90)}`) }),
};
const libraries = ['any', 'rejecting', 'zod', 'zod-record', 'valibot', 'valibot-record', 'arktype', 'arktype-record', 'joi', 'joi-record', 'joi-adapter', 'joi17-adapter'];

describe.each(Object.entries(inputs))('%s', (name, build) => {
  it.each(libraries)('fits in a heap of 256 MB and two seconds with %s', (library) => {
    const file = path.join(work, `${name}.json`);
    writeFileSync(file, build());
    const args = ['--max-old-space-size=256', path.join(here, 'heap.mjs'), library, file];
    const { status, stdout, stderr } = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 60_000 });
    expect({ status, stderr: status === 0 ? '' : stderr.slice(0, 2000) }).toEqual({ status: 0, stderr: '' });
    const { ms } = JSON.parse(stdout) as { outcome: string; ms: number };
    expect(ms).toBeLessThan(2000);
  }, 60_000);
});
