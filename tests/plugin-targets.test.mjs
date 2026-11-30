// Targets are pure: hand-built input, no file access.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { loadPacks } from '../scripts/lib/plugins.mjs';
import { loadSkills } from '../scripts/lib/skills.mjs';
import { REPO } from './helpers.mjs';

const { default: targets } = await import('../scripts/lib/plugin-targets/index.mjs');
const { default: agentPlugins } = await import('../scripts/lib/plugin-targets/agent-plugins.mjs');
const { default: claude } = await import('../scripts/lib/plugin-targets/claude.mjs');
const { default: cursor } = await import('../scripts/lib/plugin-targets/cursor.mjs');
const { default: antigravity } = await import('../scripts/lib/plugin-targets/antigravity.mjs');
const { default: openai } = await import('../scripts/lib/plugin-targets/openai.mjs');

const meta = (over = {}) => ({
  version: '1.2.3',
  license: 'Apache-2.0',
  marketplace: { name: 'demo-market', description: 'Demo marketplace.', owner: { name: 'Someone' } },
  author: { name: 'Someone', url: 'https://example.com/someone' },
  repository: 'https://github.com/someone/demo',
  homepage: 'https://github.com/someone/demo#readme',
  supportUrl: 'https://github.com/someone/demo/issues',
  privacyPolicyUrl: undefined,
  termsOfServiceUrl: undefined,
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
  assert.deepEqual(targets, [agentPlugins, claude, cursor, antigravity]);
  assert.deepEqual(targets.map((t) => t.id), ['agent-plugins', 'claude', 'cursor', 'antigravity']);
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

// Limits from https://developers.openai.com/plugins/deploy/submission.md and submission-errors.md on 2026-11-29.
const OPENAI_CATEGORIES = ['Productivity', 'Creativity', 'Developer Tools', 'Business & Operations', 'Data & Analytics', 'Communication', 'Education & Research', 'Security', 'Finance', 'Healthcare', 'Travel', 'Entertainment', 'Other'];
const OPENAI_FIELDS = ['displayName', 'shortDescription', 'longDescription', 'developerName', 'category', 'capabilities', 'websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL', 'defaultPrompt', 'brandColor', 'brandColorDark', 'composerIcon', 'composerIconDark', 'logo', 'logoDark'];
const openaiOf = (p, m) => agentPlugins.pluginFiles(p, m)[0].json.extensions['com.openai'];
const real = loadPacks(REPO, loadSkills(REPO));

test('openai extension carries the required presentation fields', () => {
  assert.equal(openai.namespace, 'com.openai');
  const { interface: i, ...rest } = openaiOf(pack('alpha'), meta({ hasIcon: true, privacyPolicyUrl: 'https://example.com/p', termsOfServiceUrl: 'https://example.com/t' }));
  assert.deepEqual(rest, {});
  for (const k of ['displayName', 'shortDescription', 'longDescription', 'developerName', 'category', 'websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL', 'composerIcon', 'logo']) assert.ok(typeof i[k] === 'string' && i[k], k);
  assert.deepEqual(Object.keys(i).filter((k) => !OPENAI_FIELDS.includes(k)), []);
  assert.equal(i.displayName, 'Demo: alpha');
  assert.equal(i.shortDescription, 'Demo skills');
  assert.match(i.longDescription, /^Skills of alpha\..*\bx\b/s);
  assert.deepEqual(i.defaultPrompt, ['a', 'b', 'c']);
  assert.equal(i.supportURL, 'https://github.com/someone/demo/issues');
  assert.equal(i.termsOfServiceURL, 'https://example.com/t');
});

test('openai extension names no image and no policy that does not exist', () => {
  const i = openaiOf(pack('alpha'), meta()).interface;
  for (const k of ['logo', 'composerIcon', 'privacyPolicyURL', 'termsOfServiceURL']) assert.ok(!(k in i), k);
});

test('the real packs stay inside the openai submission limits', () => {
  assert.deepEqual(real.errors, []);
  for (const p of real.packs) {
    const j = agentPlugins.pluginFiles(p, real.meta)[0].json;
    const i = openaiOf(p, real.meta).interface;
    const line = (v, max) => assert.ok(typeof v === 'string' && v.trim() && v.length <= max && !/[\r\n\t]/.test(v), `${p.name}: ${v}`);
    line(i.displayName, 30); // display name and short description are 30 characters or fewer
    line(i.shortDescription, 30);
    line(i.developerName, 80);
    assert.ok(i.longDescription.length <= 4000, p.name);
    assert.ok(j.description.length <= 1024 && j.keywords.length <= 25, p.name);
    assert.match(j.version, /^\d+\.\d+\.\d+$/);
    assert.ok(OPENAI_CATEGORIES.includes(i.category), i.category);
    assert.ok(i.capabilities.length <= 20);
    i.capabilities.forEach((c) => line(c, 120));
    assert.ok(i.defaultPrompt.length <= 3 && new Set(i.defaultPrompt.map((x) => x.normalize('NFKC').replace(/\s+/g, ' ').trim())).size === i.defaultPrompt.length);
    i.defaultPrompt.forEach((x) => { line(x, 128); assert.ok(!x.includes('@'), x); });
    for (const k of ['websiteURL', 'supportURL', 'privacyPolicyURL', 'termsOfServiceURL']) { assert.equal(new URL(i[k]).protocol, 'https:'); line(i[k], 1024); }
    assert.match(p.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    for (const s of p.skills) assert.ok(`${p.name}:${s}`.length <= 64, s);
    for (const k of ['logo', 'composerIcon']) {
      assert.match(i[k], /^\.\/assets\/[a-z.]+$/);
      const png = readFileSync(join(REPO, 'plugins', p.name, i[k]));
      assert.equal(png.toString('latin1', 1, 4), 'PNG');
      const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
      assert.ok(w === h && w >= 48 && w <= 4096 && png.length <= 5 * 1024 * 1024, `${w}x${h}`);
    }
  }
});

// Fields from https://cursor.com/docs/reference/plugins.md on 2026-11-29.
const CURSOR_PLUGIN_KEYS = ['name', 'description', 'version', 'author', 'homepage', 'repository', 'license', 'keywords', 'logo'];

test('cursor manifest has only documented fields, and a logo only when one exists', () => {
  const j = only(cursor.pluginFiles(pack('alpha'), meta({ hasIcon: true })), '.cursor-plugin/plugin.json');
  assert.deepEqual(Object.keys(j).filter((k) => !CURSOR_PLUGIN_KEYS.includes(k)), []);
  assert.deepEqual(j.author, { name: 'Someone' });
  assert.equal(j.logo, 'assets/icon.png');
  assert.ok(!('logo' in cursor.pluginFiles(pack('alpha'), meta())[0].json));
});

test('cursor marketplace lists every pack once, in order, with a relative source', () => {
  const j = only(cursor.repoFiles(packs, meta()), '.cursor-plugin/marketplace.json');
  assert.deepEqual(j, {
    name: 'demo-market',
    owner: { name: 'Someone' },
    metadata: { description: 'Demo marketplace.', version: '1.2.3' },
    plugins: [
      { name: 'zeta', source: 'plugins/zeta', description: 'Skills of zeta.' },
      { name: 'alpha', source: 'plugins/alpha', description: 'Skills of alpha.' },
    ],
  });
});

// Schema in https://antigravity.google/docs/build-plugins.md on 2026-11-29 (additionalProperties: false).
const ANTIGRAVITY_KEYS = ['$schema', 'name', 'displayName', 'description', 'version', 'disabled', 'logo', 'suggestedPrompts', 'skills', 'author', 'homepage', 'repository', 'license', 'keywords', 'extensions'];

test('antigravity manifest has the marketplace fields and nothing the schema refuses', () => {
  const j = only(antigravity.pluginFiles(pack('alpha'), meta({ hasIcon: true })), '.antigravity-plugin/plugin.json');
  assert.deepEqual(Object.keys(j).filter((k) => !ANTIGRAVITY_KEYS.includes(k)), []);
  for (const k of ['name', 'displayName', 'description', 'version', 'logo']) assert.ok(typeof j[k] === 'string' && j[k], k);
  assert.equal(j.$schema, 'https://antigravity.google/schemas/v1/plugin.json');
  assert.equal(j.logo, 'assets/icon.png');
  assert.deepEqual(j.suggestedPrompts, ['a', 'b', 'c']);
  assert.deepEqual(j.author, { name: 'Someone', url: 'https://example.com/someone' });
  assert.ok(!('logo' in antigravity.pluginFiles(pack('alpha'), meta())[0].json));
  assert.deepEqual(antigravity.repoFiles(packs, meta()), []);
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
