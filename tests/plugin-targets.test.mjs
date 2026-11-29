// Targets are pure: hand-built input, no file access.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { REPO } from './helpers.mjs';

const { default: targets } = await import('../scripts/lib/plugin-targets/index.mjs');
const { default: agentPlugins } = await import('../scripts/lib/plugin-targets/agent-plugins.mjs');
const { default: claude } = await import('../scripts/lib/plugin-targets/claude.mjs');

const meta = (over = {}) => ({
  version: '1.2.3',
  license: 'Apache-2.0',
  marketplace: { name: 'demo-market', description: 'Demo marketplace.', owner: { name: 'Someone' } },
  author: { name: 'Someone', url: 'https://example.com/someone' },
  repository: 'https://github.com/someone/demo',
  homepage: 'https://github.com/someone/demo#readme',
  supportUrl: 'https://github.com/someone/demo/issues',
  privacyPolicyUrl: undefined,
  category: 'development',
  hasIcon: false,
  ...over,
});
const pack = (name) => ({
  name, displayName: `Demo: ${name}`, tagline: 'Demo skills', description: `Skills of ${name}.`, departments: ['web-frontends'],
  keywords: ['demo', name], prompts: ['a', 'b', 'c'], own: ['x'], skills: ['y', 'x'], listingChars: 10,
});
const packs = [pack('zeta'), pack('alpha')];
const only = (files, path) => { assert.deepEqual(files.map((f) => f.path), [path]); return files[0].json; };
const freeze = (v) => { if (v && typeof v === 'object') { Object.freeze(v); Object.values(v).forEach(freeze); } return v; };

// Copied from https://agent-plugins.org/schemas/1.0.0/plugin.schema.json (additionalProperties: false) on 2026-11-29.
const SCHEMA_KEYS = ['$schema', 'name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'extensions'];
const SCHEMA_AUTHOR_KEYS = ['name', 'email', 'url'];

test('the index lists the targets in order, each with a unique id', () => {
  assert.deepEqual(targets, [agentPlugins, claude]);
  assert.deepEqual(targets.map((t) => t.id), ['agent-plugins', 'claude']);
});

test('agent-plugins emits only fields the schema allows', () => {
  for (const m of [meta(), meta({ hasIcon: true, privacyPolicyUrl: 'https://example.com/p' })]) {
    const j = only(agentPlugins.pluginFiles(pack('alpha'), m), 'plugin.json');
    assert.deepEqual(Object.keys(j).filter((k) => !SCHEMA_KEYS.includes(k)), []);
    assert.deepEqual(Object.keys(j.author).filter((k) => !SCHEMA_AUTHOR_KEYS.includes(k)), []);
    assert.equal(j.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
    assert.match(j.name, /^(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/);
    for (const k of ['name', 'version', 'description', 'homepage', 'repository', 'license']) assert.equal(typeof j[k], 'string', k);
    assert.deepEqual(j.keywords, ['demo', 'alpha']);
  }
  assert.deepEqual(agentPlugins.repoFiles(packs, meta()), []);
});

test('claude manifest has the documented fields and the support link', () => {
  const j = only(claude.pluginFiles(pack('alpha'), meta()), '.claude-plugin/plugin.json');
  assert.deepEqual(Object.keys(j), ['name', 'displayName', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'supportUrl']);
  assert.equal(j.supportUrl, 'https://github.com/someone/demo/issues');
});

test('claude manifest carries the icon only when one exists', () => {
  assert.equal(claude.pluginFiles(pack('alpha'), meta({ hasIcon: true }))[0].json.icon, './assets/icon.png');
  assert.ok(!('icon' in claude.pluginFiles(pack('alpha'), meta())[0].json));
});

test('claude manifest carries the privacy policy only when one is set', () => {
  assert.equal(claude.pluginFiles(pack('alpha'), meta({ privacyPolicyUrl: 'https://example.com/p' }))[0].json.privacyPolicyUrl, 'https://example.com/p');
  assert.ok(!('privacyPolicyUrl' in claude.pluginFiles(pack('alpha'), meta())[0].json));
});

test('marketplace lists every pack once, in order, with a relative source', () => {
  const j = only(claude.repoFiles(packs, meta()), '.claude-plugin/marketplace.json');
  assert.deepEqual(Object.keys(j), ['name', 'description', 'owner', 'plugins']);
  assert.deepEqual(j.owner, { name: 'Someone' });
  assert.deepEqual(j.plugins, [
    { name: 'zeta', source: './plugins/zeta', description: 'Skills of zeta.', category: 'development' },
    { name: 'alpha', source: './plugins/alpha', description: 'Skills of alpha.', category: 'development' },
  ]);
});

test('every emitted manifest has the meta version and Apache-2.0', () => {
  for (const t of targets) for (const p of packs) for (const f of t.pluginFiles(p, meta())) {
    assert.equal(f.json.name, p.name, f.path);
    assert.equal(f.json.version, '1.2.3', f.path);
    assert.equal(f.json.license, 'Apache-2.0', f.path);
    assert.equal(f.json.author.name, 'Someone', f.path);
  }
});

test('targets are pure: same input, same output, input not mutated', () => {
  const p = freeze(structuredClone(packs));
  const m = freeze(meta());
  for (const t of targets) {
    assert.deepEqual(t.pluginFiles(p[0], m), t.pluginFiles(p[0], m));
    assert.deepEqual(t.repoFiles(p, m), t.repoFiles(p, m));
    const out = t.pluginFiles(p[0], m)[0].json;
    out.keywords.push('changed');
    out.author.name = 'changed';
    assert.equal(t.pluginFiles(p[0], m)[0].json.author.name, 'Someone');
  }
});

test('targets import nothing but other targets and read no clock or environment', () => {
  const dir = join(REPO, 'scripts/lib/plugin-targets');
  for (const f of readdirSync(dir)) {
    const text = readFileSync(join(dir, f), 'utf8');
    for (const [, from] of text.matchAll(/\bfrom '([^']+)'|\bimport\(/g)) assert.match(from ?? '', /^\.\/[a-z-]+\.mjs$/, f);
    assert.doesNotMatch(text, /\b(Date|process|Math\.random|globalThis)\b/, f);
  }
});
