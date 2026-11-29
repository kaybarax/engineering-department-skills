import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const project = path.join(import.meta.dirname, '..');
const script = path.join(project, 'scripts/build-tokens.mjs');
let dir;

before(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'tokens-'));
});
after(() => rmSync(dir, { recursive: true, force: true }));

function fixture(name) {
  const root = path.join(dir, name);
  for (const entry of ['tokens', 'contrast.json', 'package.json'])
    cpSync(path.join(project, entry), path.join(root, entry), { recursive: true });
  return root;
}
function edit(root, file, change) {
  const target = path.join(root, file);
  const json = JSON.parse(readFileSync(target, 'utf8'));
  change(json);
  writeFileSync(target, JSON.stringify(json));
}
const run = (root, ...flags) => spawnSync(process.execPath, [script, '--root', root, ...flags], { encoding: 'utf8' });
const rejects = (root, pattern) => {
  const result = run(root, '--validate-only');
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, pattern);
};

test('builds both themes from the same token paths', () => {
  const root = fixture('ok');
  const result = run(root);
  assert.equal(result.status, 0, result.stderr);
  const css = readFileSync(path.join(root, 'dist/tokens/variables.css'), 'utf8');
  assert.match(css, /:root, \[data-theme='light'\] \{[^}]*--ds-color-canvas: var\(--ds-core-color-white\);/);
  assert.match(css, /\[data-theme='dark'\] \{[^}]*--ds-color-canvas: var\(--ds-core-color-neutral-950\);/);
  assert.doesNotMatch(css, /undefined|object Object/);
  assert.equal(run(root, '--check').status, 0);
  writeFileSync(path.join(root, 'flutter/lib/design_tokens.dart'), '// edited by hand\n');
  assert.equal(run(root, '--check').status, 1);
});

test('rejects low contrast', () => {
  const root = fixture('contrast');
  edit(root, 'tokens/semantic/dark.json', (j) => { j.color['on-primary'].$value = '{core.color.white}'; });
  rejects(root, /dark: color\.on-primary on color\.primary: contrast/);
});
test('rejects a token missing from one theme', () => {
  const root = fixture('parity');
  edit(root, 'tokens/semantic/dark.json', (j) => { delete j.color.focus; });
  rejects(root, /dark\.json: missing color\.focus/);
});
test('rejects a broken alias', () => {
  const root = fixture('alias');
  edit(root, 'tokens/semantic/light.json', (j) => { j.color.canvas.$value = '{core.color.nope}'; });
  rejects(root, /core\.color\.nope|reference/i);
});
test('rejects a circular alias', () => {
  const root = fixture('cycle');
  edit(root, 'tokens/semantic/light.json', (j) => {
    j.color.canvas.$value = '{color.surface}';
    j.color.surface.$value = '{color.canvas}';
  });
  rejects(root, /circular|reference/i);
});
test('rejects a raw value in a semantic file', () => {
  const root = fixture('raw');
  edit(root, 'tokens/semantic/light.json', (j) => { j.color.canvas.$value = { colorSpace: 'srgb', components: [1, 1, 1] }; });
  rejects(root, /must alias a core token/);
});
test('rejects a bad unit', () => {
  const root = fixture('units');
  edit(root, 'tokens/core/scale.json', (j) => { j.core.space[1].$value.unit = 'em'; });
  rejects(root, /dimension must be/);
});
test('rejects a hex that disagrees with the components', () => {
  const root = fixture('hex');
  edit(root, 'tokens/core/color.json', (j) => { j.core.color.white.$value.hex = '#fffffe'; });
  rejects(root, /does not match components/);
});
test('rejects an alias to another type', () => {
  const root = fixture('type');
  edit(root, 'tokens/semantic/light.json', (j) => { j.color.canvas.$value = '{core.space.1}'; });
  rejects(root, /color must be/);
});
