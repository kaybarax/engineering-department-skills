import assert from 'node:assert/strict';
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { DEPARTMENTS, LISTING_BUDGET_CHARS } from '../scripts/lib/config.mjs';
import { loadPacks } from '../scripts/lib/plugins.mjs';
import { loadSkills } from '../scripts/lib/skills.mjs';
import { REPO, contract, makeRepo, put, putSkill, rebuild, standard } from './helpers.mjs';

const PACKS = 'shared/plugin-packs.json';

function packFile(over = {}, packOver = {}) {
  return {
    marketplace: { name: 'demo-market', description: 'Demo marketplace.', owner: { name: 'Someone' } },
    author: { name: 'Someone', url: 'https://example.com/someone' },
    repository: 'https://github.com/someone/demo',
    homepage: 'https://github.com/someone/demo#readme',
    supportUrl: 'https://github.com/someone/demo/issues',
    category: 'development',
    packs: [{
      name: 'demo-core',
      displayName: 'Demo: Core',
      tagline: 'Demo core skills',
      description: 'Skills used to test the generator of this repository.',
      departments: DEPARTMENTS.filter((d) => d !== 'web-frontends'),
      keywords: ['demo', 'core'],
      prompts: ['Start the demo', 'Check the demo', 'Finish the demo'],
      ...packOver,
    }, {
      name: 'demo-web',
      displayName: 'Demo: Web',
      tagline: 'Demo web skills',
      description: 'Web skills used to test the generator of this repository.',
      departments: ['web-frontends'],
      keywords: ['demo', 'web'],
      prompts: ['Build the page', 'Test the page', 'Ship the page'],
    }],
    ...over,
  };
}

/** A fixture repository with two packs: demo-core (four skills) and demo-web (web-skill plus its closure). */
function packRepo(data = packFile()) {
  const root = makeRepo();
  putSkill(root, 'web-skill', standard('web-skill', { meta: { department: 'web-frontends' } }));
  put(root, 'LICENSE', 'Licence text.\n');
  put(root, 'NOTICE', 'Copyright Someone\n');
  for (const s of loadSkills(root).keys()) put(root, `skills/${s}/NOTICE`, 'Copyright Someone\n');
  try { copyFileSync(join(REPO, 'shared/plugin-readme.template.md'), join(root, 'shared/plugin-readme.template.md')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  put(root, PACKS, typeof data === 'string' ? data : JSON.stringify(data));
  rebuild(root);
  return root;
}
const load = (data) => { const root = packRepo(data); return loadPacks(root, loadSkills(root)); };
function fails(data, re) {
  const { errors } = load(data);
  assert.ok(errors.some((e) => re.test(e)), `expected ${re}, got: ${errors.join(' | ')}`);
  for (const e of errors) assert.match(e, /^shared\/plugin-packs\.json: /);
}
/** The valid file with one key of the first pack changed. */
const pack0 = (over) => packFile({}, over);

test('a valid packs file loads with closure in dependency order', () => {
  const { meta, packs, errors } = load();
  assert.deepEqual(errors, []);
  assert.equal(meta.version, '1.2.3');
  assert.equal(meta.license, 'Apache-2.0');
  assert.equal(meta.hasIcon, false);
  assert.equal(meta.privacyPolicyUrl, undefined);
  assert.deepEqual(packs.map((p) => p.name), ['demo-core', 'demo-web']);
  assert.deepEqual(packs[1].own, ['web-skill']);
  assert.deepEqual(packs[1].skills, ['agent-working-agreement', 'engineering-contract', 'software-engineering-architecture-patterns', 'web-skill']);
  assert.deepEqual(packs[0].own, [...packs[0].own].sort());
  const root = packRepo();
  const all = loadSkills(root);
  assert.equal(packs[1].listingChars, packs[1].skills.reduce((n, s) => n + s.length + all.get(s).data.description.length, 0));
});

test('no packs file means no packs and no errors', () => {
  const root = makeRepo();
  const r = loadPacks(root, loadSkills(root));
  assert.deepEqual(r.packs, []);
  assert.deepEqual(r.errors, []);
});

test('invalid JSON, a wrong top level and unknown keys fail without throwing', () => {
  fails('{', /invalid JSON/);
  for (const t of ['[]', 'null', '"x"', '{"packs":[null]}', '{"packs":{}}', '{"packs":[{"departments":"x","prompts":1,"keywords":{}}]}', '{"marketplace":1,"author":null,"packs":[]}']) fails(t, /./);
  fails(packFile({ extra: 1 }), /unknown key "extra"/);
  fails(pack0({ extra: 1 }), /unknown key "extra"/);
  fails(packFile({ author: { name: 'x', url: 'https://example.com', email: 'x' } }), /unknown key "email"/);
});

test('a broken package.json is an error, not an exception', () => {
  const root = packRepo();
  put(root, 'package.json', '{');
  assert.match(loadPacks(root, loadSkills(root)).errors.join(), /package\.json/);
});

test('marketplace, author and links are required and links must be https', () => {
  fails(packFile({ marketplace: { name: 'Bad Name', description: 'x', owner: { name: 'x' } } }), /marketplace\.name/);
  fails(packFile({ marketplace: { name: 'ok', description: '', owner: {} } }), /marketplace\.owner\.name/);
  for (const k of ['repository', 'homepage', 'supportUrl', 'privacyPolicyUrl']) {
    fails(packFile({ [k]: 'http://example.com' }), new RegExp(`${k} must be an https URL`));
    fails(packFile({ [k]: 'https://user:pw@example.com' }), new RegExp(`${k} must be an https URL`));
  }
  fails(packFile({ supportUrl: undefined }), /supportUrl must be an https URL/);
  fails(packFile({ category: '' }), /category/);
});

test('a department in no pack fails', () => fails(pack0({ departments: DEPARTMENTS.filter((d) => !['web-frontends', 'mobile-frontends'].includes(d)) }), /department "mobile-frontends" is in no pack/));
test('a department in two packs fails', () => fails(pack0({ departments: DEPARTMENTS }), /department "web-frontends" is in more than one pack/));
test('an unknown department fails', () => fails(pack0({ departments: [...DEPARTMENTS.filter((d) => d !== 'web-frontends'), 'marketing'] }), /unknown department "marketing"/));
test('a pack without skills fails', () => {
  const d = packFile();
  d.packs[0].departments = d.packs[0].departments.filter((x) => x !== 'mobile-frontends');
  d.packs.push({ ...d.packs[1], name: 'demo-mobile', departments: ['mobile-frontends'] });
  fails(d, /pack "demo-mobile" has no skills/);
});

test('a pack name that makes plugin:skill longer than 64 fails', () => {
  const longest = 'software-engineering-architecture-patterns'.length;
  const name = (n) => 'x'.repeat(n);
  assert.deepEqual(load(pack0({ name: name(64 - 1 - longest) })).errors, []);
  fails(pack0({ name: name(64 - longest) }), /64 characters/);
});

test('a banned word in a pack name fails, as a whole word only', () => {
  for (const n of ['demo-claude', 'mcp-demo', 'plugin', 'a-github-b']) fails(pack0({ name: n }), /must not contain/);
  assert.deepEqual(load(pack0({ name: 'cursory-demo' })).errors, []);
});

test('a pack name that is not a plain folder name, or is used twice, fails', () => {
  for (const n of ['..', '../x', 'a/../b', '/abs', 'A', 'a--b', '-a', 'a.b', '', 'a\\b', `con${String.fromCharCode(0)}`, 1, null]) fails(pack0({ name: n }), /pack name/);
  fails(pack0({ name: 'demo-web' }), /more than once/);
});

test('display name, tagline, description, prompts and keywords limits are enforced', () => {
  const x = (n) => 'x'.repeat(n);
  assert.deepEqual(load(pack0({ displayName: x(30), tagline: x(30), description: x(200), prompts: [x(128), 'b', 'c'], keywords: Array.from({ length: 10 }, (_, i) => `k${i}`) })).errors, []);
  fails(pack0({ displayName: x(31) }), /displayName/);
  fails(pack0({ displayName: '' }), /displayName/);
  fails(pack0({ tagline: x(31) }), /tagline/);
  fails(pack0({ description: x(201) }), /description/);
  fails(pack0({ description: 'two\nlines' }), /description/);
  fails(pack0({ prompts: ['a', 'b'] }), /prompts/);
  fails(pack0({ prompts: ['a', 'b', 'c', 'd'] }), /prompts/);
  fails(pack0({ prompts: ['a', 'b', x(129)] }), /prompts/);
  fails(pack0({ prompts: ['a', 'b', ' a '] }), /prompts/);
  fails(pack0({ keywords: Array.from({ length: 11 }, (_, i) => `k${i}`) }), /keywords/);
  fails(pack0({ keywords: [] }), /keywords/);
  fails(pack0({ keywords: [1] }), /keywords/);
});

test('a pack over the listing budget fails', () => {
  const root = packRepo();
  const d = 'Use when '.padEnd(240, 'x');
  for (let i = 0; i < LISTING_BUDGET_CHARS / 240; i += 1) putSkill(root, `web-extra-${i}`, standard(`web-extra-${i}`, { meta: { department: 'web-frontends' }, descriptionLine: `description: "${d}"` }));
  assert.match(loadPacks(root, loadSkills(root)).errors.join('\n'), /pack "demo-web" lists \d+ characters; the limit is 8000/);
});

test('an unresolvable requirement is an error, not an exception', () => {
  const root = packRepo();
  putSkill(root, 'web-skill', standard('web-skill', { requires: 'gone-skill', meta: { department: 'web-frontends' } }));
  assert.match(loadPacks(root, loadSkills(root)).errors.join(), /unknown skill "gone-skill"/);
  putSkill(root, 'engineering-contract', contract().replace('requires: agent-working-agreement', 'requires: web-skill'));
  assert.ok(loadPacks(root, loadSkills(root)).errors.length);
});
