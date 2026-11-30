import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { DEPARTMENTS, LISTING_BUDGET_CHARS } from '../scripts/lib/config.mjs';
import { checkPlugins, loadPacks, planPlugins, writePlugins } from '../scripts/lib/plugins.mjs';
import { hashDir, loadSkills } from '../scripts/lib/skills.mjs';
import { REPO, contract, makeRepo, node, put, putSkill, read, rebuild, standard, tmp } from './helpers.mjs';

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
  copyFileSync(join(REPO, 'shared/plugin-readme.template.md'), join(root, 'shared/plugin-readme.template.md'));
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
  for (const k of ['repository', 'homepage', 'supportUrl', 'privacyPolicyUrl', 'termsOfServiceUrl']) {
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

// Plan, write and check.

const build = (root) => node(root, 'build-plugins.mjs', '--root', root);
const drift = (root) => node(root, 'build-plugins.mjs', '--check', '--root', root);
function ok(r) { assert.equal(r.code, 0, r.all); return r; }
function bad(r, re) { assert.equal(r.code, 1, r.all); assert.match(r.all, re); return r; }
function built(data) { const root = packRepo(data); ok(build(root)); return root; }
/** Every path below dir with its type, mode and content. */
function snapshot(dir, skip = []) {
  const out = {};
  const walk = (d, rel) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (skip.includes(r)) continue;
      const p = join(d, e.name);
      out[r] = e.isDirectory() ? 'dir' : e.isSymbolicLink() ? 'link' : `${lstatSync(p).mode & 0o777}:${readFileSync(p, 'hex')}`;
      if (e.isDirectory()) walk(p, r);
    }
  };
  walk(dir, '');
  return out;
}

test('build then check passes', () => {
  const root = packRepo();
  const r = ok(build(root));
  assert.match(r.out, /^demo-core: \d+ skills, \d+ files, \d+ listing characters$/m);
  assert.match(r.out, /^plugins written \(2 packs\)\.$/m);
  assert.equal(ok(drift(root)).out, 'plugins are up to date.\n');
  const before = snapshot(root);
  ok(build(root));
  assert.deepEqual(snapshot(root), before);
});

test('the plan is sorted, has each path once and is the same on every run', () => {
  const root = packRepo();
  const plan = planPlugins(root);
  assert.deepEqual(plan.errors, []);
  const paths = plan.files.map((f) => f.path);
  assert.deepEqual(paths, [...new Set(paths)].sort());
  assert.deepEqual(planPlugins(root), plan);
});

test('no packs file: nothing is planned, and an existing plugins folder is left alone', () => {
  const root = makeRepo();
  put(root, 'plugins/mine/file.txt', 'mine');
  assert.deepEqual(planPlugins(root), { files: [], packs: [], errors: [] });
  ok(build(root));
  ok(drift(root));
  assert.equal(read(root, 'plugins/mine/file.txt'), 'mine');
});

test('check fails and names the file after a source skill changes', () => {
  const root = built();
  put(root, 'skills/web-skill/scripts/new.sh', 'echo new\n');
  put(root, 'skills/demo-skill/scripts/run.sh', 'echo changed\n');
  const r = bad(drift(root), /plugins are out of date; run: node scripts\/build-plugins\.mjs/);
  assert.match(r.all, /missing: plugins\/demo-web\/skills\/web-skill\/scripts\/new\.sh/);
  assert.match(r.all, /changed: plugins\/demo-core\/skills\/demo-skill\/scripts\/run\.sh/);
});

test('check fails for a version bump and a hand-edited manifest', () => {
  const root = built();
  put(root, 'plugins/demo-web/plugin.json', '{}');
  put(root, '.claude-plugin/marketplace.json', '{}');
  const r = bad(drift(root), /changed: plugins\/demo-web\/plugin\.json/);
  assert.match(r.all, /changed: \.claude-plugin\/marketplace\.json/);
  put(root, 'package.json', '{"name":"x","version":"2.0.0","type":"module"}');
  ok(build(root));
  for (const f of ['plugin.json', '.claude-plugin/plugin.json']) assert.equal(JSON.parse(read(root, `plugins/demo-web/${f}`)).version, '2.0.0');
});

test('check fails for a stray file under plugins/ and build removes it', () => {
  const root = built();
  put(root, 'plugins/stray.txt', 'x');
  put(root, 'plugins/old-pack/skills/a/b/c/SKILL.md', 'x');
  put(root, 'plugins/demo-web/skills/web-skill/nested/deep/x.md', 'x');
  put(root, 'plugins/demo-web/node_modules/p/index.js', 'x');
  mkdirSync(join(root, 'plugins/empty/inner'), { recursive: true });
  const r = bad(drift(root), /extra: plugins\/stray\.txt/);
  for (const p of ['old-pack/skills/a/b/c/SKILL.md', 'demo-web/skills/web-skill/nested/deep/x.md', 'demo-web/node_modules/p/index.js', 'empty/inner']) assert.match(r.all, new RegExp(`extra: plugins/${p}`));
  ok(build(root));
  ok(drift(root));
  assert.deepEqual(readdirSync(join(root, 'plugins')).sort(), ['demo-core', 'demo-web']);
});

test('a Finder file is not drift, and build removes it', () => {
  const root = built();
  put(root, 'plugins/demo-web/.DS_Store', 'x');
  ok(drift(root));
  ok(build(root));
  assert.ok(!existsSync(join(root, 'plugins/demo-web/.DS_Store')));
});

test('a folder in place of a file, and a file in place of a folder, are repaired', () => {
  const root = built();
  rmSync(join(root, 'plugins/demo-web/README.md'));
  put(root, 'plugins/demo-web/README.md/inner/x.txt', 'x');
  rmSync(join(root, 'plugins/demo-core'), { recursive: true });
  put(root, 'plugins/demo-core', 'a file');
  bad(drift(root), /plugins\/demo-web\/README\.md/);
  ok(build(root));
  ok(drift(root));
});

test('removing a skill removes its copy, and removing a pack removes its folder', () => {
  const root = built();
  putSkill(root, 'web-two', standard('web-two', { meta: { department: 'web-frontends' } }));
  put(root, 'skills/web-two/NOTICE', 'Copyright Someone\n');
  ok(build(root));
  assert.ok(existsSync(join(root, 'plugins/demo-web/skills/web-two/SKILL.md')));
  rmSync(join(root, 'skills/web-two'), { recursive: true });
  bad(drift(root), /extra: plugins\/demo-web\/skills\/web-two\/SKILL\.md/);
  ok(build(root));
  assert.ok(!existsSync(join(root, 'plugins/demo-web/skills/web-two')));
  const one = packFile({}, { departments: DEPARTMENTS });
  one.packs.pop();
  put(root, PACKS, JSON.stringify(one));
  ok(build(root));
  assert.deepEqual(readdirSync(join(root, 'plugins')), ['demo-core']);
});

test('skill copies are byte-identical', () => {
  const root = packRepo();
  writeFileSync(join(root, 'skills/web-skill/blob.bin'), Buffer.from([0, 255, 13, 10, 254, 128]));
  put(root, 'skills/web-skill/crlf.txt', 'a\r\nb');
  ok(build(root));
  for (const p of planPlugins(root).packs) {
    assert.deepEqual(readdirSync(join(root, 'plugins', p.name, 'skills')).sort(), [...p.skills].sort());
    for (const s of p.skills) assert.equal(hashDir(join(root, 'plugins', p.name, 'skills', s)), hashDir(join(root, 'skills', s)), s);
  }
});

test('the executable bit is kept', () => {
  const root = packRepo();
  chmodSync(join(root, 'skills/demo-skill/scripts/run.sh'), 0o755);
  ok(build(root));
  const copy = join(root, 'plugins/demo-core/skills/demo-skill/scripts/run.sh');
  assert.ok(lstatSync(copy).mode & 0o100);
  assert.ok(!(lstatSync(join(root, 'plugins/demo-core/README.md')).mode & 0o111));
  chmodSync(copy, 0o644);
  bad(drift(root), /executable bit/);
  ok(build(root));
  ok(drift(root));
  chmodSync(join(root, 'skills/demo-skill/scripts/run.sh'), 0o644);
  bad(drift(root), /executable bit/);
});

test('every plugin root has LICENSE and NOTICE and each copied skill has NOTICE', () => {
  const root = built();
  for (const p of planPlugins(root).packs) {
    for (const f of ['LICENSE', 'NOTICE']) assert.equal(read(root, `plugins/${p.name}/${f}`), read(root, f));
    for (const s of p.skills) assert.ok(existsSync(join(root, 'plugins', p.name, 'skills', s, 'NOTICE')), s);
  }
  for (const f of ['LICENSE', 'NOTICE', 'shared/plugin-readme.template.md']) {
    const broken = packRepo();
    rmSync(join(broken, f));
    bad(build(broken), new RegExp(`${f}.* missing`));
    assert.ok(!existsSync(join(broken, 'plugins')));
  }
  const bare = packRepo();
  rmSync(join(bare, 'skills/web-skill/NOTICE'));
  bad(build(bare), /skills\/web-skill\/NOTICE.* missing/);
});

test('the README says it is generated and names prompts, skills, licence, source and install commands', () => {
  const data = pack0({ description: "Costs $1 and $& and $' stay as written." });
  const root = built(data);
  const text = read(root, 'plugins/demo-core/README.md');
  assert.match(text.split('\n')[0], /generated by scripts\/build-plugins\.mjs/i);
  for (const s of ['Demo: Core', "Costs $1 and $& and $' stay as written.", 'Start the demo', '`demo-skill`', 'Apache-2.0', 'NOTICE', 'https://github.com/someone/demo', 'claude plugin marketplace add someone/demo', 'claude plugin install demo-core@demo-market', 'codex plugin add demo-core@demo-market']) assert.ok(text.includes(s), s);
  assert.doesNotMatch(text, /\{\{|undefined|null/);
  assert.ok(!text.includes('web-skill'), 'only the skills of the pack');
});

test('a README shorter than 40 words, or an unknown placeholder, fails the build', () => {
  const root = packRepo();
  put(root, 'shared/plugin-readme.template.md', `<!-- ${'word '.repeat(60)} -->\n\`\`\`\n${'code '.repeat(60)}\n\`\`\`\nshort`);
  bad(build(root), /README\.md has \d+ words/);
  put(root, 'shared/plugin-readme.template.md', `${'word '.repeat(60)} {{nope}}`);
  bad(build(root), /unknown placeholder "nope"/);
});

test('the icon is optional, shipped when present, and limited in size', () => {
  const root = built();
  assert.ok(!existsSync(join(root, 'plugins/demo-core/assets')));
  writeFileSync(join(root, 'shared/plugin-icon.png'), Buffer.alloc(300000, 1));
  ok(build(root));
  assert.equal(lstatSync(join(root, 'plugins/demo-web/assets/icon.png')).size, 300000);
  assert.equal(JSON.parse(read(root, 'plugins/demo-web/.claude-plugin/plugin.json')).icon, './assets/icon.png');
  writeFileSync(join(root, 'shared/plugin-icon.png'), Buffer.alloc(2000000, 1));
  bad(build(root), /plugin-icon\.png is 2000000 bytes/);
});

test('--check writes nothing', () => {
  const root = packRepo();
  const before = snapshot(root);
  bad(drift(root), /missing: plugins\/demo-core\/plugin\.json/);
  assert.deepEqual(snapshot(root), before);
});

test('nothing outside plugins/ and the declared repo files is written', () => {
  const root = packRepo();
  put(root, '.claude-plugin/plugin.json', '{"name":"x","version":"1.2.3"}');
  const skip = ['plugins', '.claude-plugin/marketplace.json', '.cursor-plugin'];
  const before = snapshot(root, skip);
  ok(build(root));
  assert.deepEqual(snapshot(root, skip), before);
});

test('a reference to a skill outside the pack fails the build', () => {
  for (const [file, text] of [['notes.md', 'See [x](../demo-skill/SKILL.md).'], ['scripts/a.sh', 'node ../../demo-skill/scripts/run.sh\n'], ['hook', 'x=../demo-skill\n']]) {
    const root = packRepo();
    put(root, `skills/web-skill/${file}`, text);
    const r = bad(build(root), /references "\.\.\/demo-skill", which is not in pack "demo-web"/);
    assert.match(r.all, new RegExp(`skills/web-skill/${file}`));
    assert.ok(!existsSync(join(root, 'plugins')), 'an error writes nothing');
  }
  const fine = packRepo();
  put(fine, 'skills/web-skill/notes.md', '../engineering-contract/SKILL.md ../demo-skill-two/ ../not-a-skill/x my-../x');
  ok(build(fine));
});

test('more than 512 files, or a file of 256 KiB, fails the build', () => {
  const root = packRepo();
  for (let i = 0; i < 520; i += 1) put(root, `skills/web-skill/assets/f${i}.txt`, 'x');
  bad(build(root), /pack "demo-web" has \d+ files; the limit is 512/);
  const big = packRepo();
  put(big, 'skills/web-skill/big.txt', 'x'.repeat(262144));
  bad(build(big), /skills\/web-skill\/big\.txt is 262144 bytes/);
});

test('an error after a good build changes nothing', () => {
  const root = built();
  const before = snapshot(join(root, 'plugins'));
  put(root, 'plugins/stray.txt', 'x');
  put(root, PACKS, JSON.stringify(pack0({ tagline: '' })));
  bad(build(root), /tagline/);
  bad(drift(root), /tagline/);
  rmSync(join(root, 'plugins/stray.txt'));
  assert.deepEqual(snapshot(join(root, 'plugins')), before);
});

// Attacks on the writer. A victim folder outside the repository must never change.

function victim() { const d = tmp('eds-victim-'); put(d, 'keep/file.txt', 'keep'); return d; }

test('attack: plugins/ as a symbolic link is refused', () => {
  const root = packRepo();
  const v = victim();
  symlinkSync(v, join(root, 'plugins'));
  bad(build(root), /plugins is a symbolic link/);
  bad(drift(root), /symbolic link: plugins/);
  assert.deepEqual(Object.keys(snapshot(v)), ['keep', 'keep/file.txt']);
});

test('attack: a pack folder, a nested folder, a file and a dangling link are refused and nothing is removed', () => {
  for (const at of ['plugins/demo-web', 'plugins/demo-web/skills', 'plugins/demo-web/README.md', 'plugins/stray-link', 'plugins/demo-web/skills/web-skill/dangling']) {
    const root = built();
    const v = victim();
    rmSync(join(root, at), { recursive: true, force: true });
    symlinkSync(at.endsWith('dangling') ? join(v, 'none') : at.endsWith('.md') ? join(v, 'keep/file.txt') : v, join(root, at));
    put(root, 'plugins/demo-core/stray.txt', 'x');
    const before = snapshot(root);
    bad(build(root), /is a symbolic link/);
    bad(drift(root), new RegExp(`symbolic link: ${at.replaceAll('.', '\\.')}`));
    assert.deepEqual(snapshot(root), before, at);
    assert.equal(read(v, 'keep/file.txt'), 'keep');
  }
});

test('attack: .claude-plugin or its marketplace file as a symbolic link is refused', () => {
  const root = packRepo();
  const v = victim();
  symlinkSync(v, join(root, '.claude-plugin'));
  bad(build(root), /\.claude-plugin is a symbolic link/);
  rmSync(join(root, '.claude-plugin'));
  mkdirSync(join(root, '.claude-plugin'));
  symlinkSync(join(v, 'keep/file.txt'), join(root, '.claude-plugin/marketplace.json'));
  bad(build(root), /marketplace\.json is a symbolic link/);
  bad(drift(root), /symbolic link: \.claude-plugin\/marketplace\.json/);
  assert.deepEqual(Object.keys(snapshot(v)), ['keep', 'keep/file.txt']);
  assert.equal(read(v, 'keep/file.txt'), 'keep');
  assert.ok(!existsSync(join(root, 'plugins')), 'refused before anything is written');
});

test('attack: a file in place of .claude-plugin stops the build before anything is written', () => {
  const root = packRepo();
  put(root, '.claude-plugin', 'a file');
  bad(build(root), /\.claude-plugin is not a folder/);
  assert.ok(!existsSync(join(root, 'plugins')));
});

test('attack: a folder in place of the marketplace file stops the build before anything is written', () => {
  const root = packRepo();
  put(root, '.claude-plugin/marketplace.json/inner.txt', 'x');
  bad(build(root), /marketplace\.json is not a regular file/);
  assert.ok(!existsSync(join(root, 'plugins')));
  assert.equal(read(root, '.claude-plugin/marketplace.json/inner.txt'), 'x');
});

test('attack: a symbolic link in a source is refused', () => {
  for (const at of ['LICENSE', 'NOTICE', 'shared/plugin-readme.template.md', 'shared/plugin-icon.png', 'skills/web-skill/linked.md', 'skills/web-skill/NOTICE']) {
    const root = packRepo();
    const v = victim();
    rmSync(join(root, at), { force: true });
    symlinkSync(join(v, 'keep/file.txt'), join(root, at));
    bad(build(root), /symbolic link/);
    assert.ok(!existsSync(join(root, 'plugins')), at);
  }
  const root = packRepo();
  const v = victim();
  renameSync(join(root, 'shared'), join(v, 'shared'));
  symlinkSync(join(v, 'shared'), join(root, 'shared'));
  bad(build(root), /shared is a symbolic link/);
});

test('attack: a hard link in plugins/ does not change the file it is linked to', () => {
  const root = built();
  const v = victim();
  const p = join(root, 'plugins/demo-web/README.md');
  rmSync(p);
  linkSync(join(v, 'keep/file.txt'), p);
  ok(build(root));
  assert.equal(read(v, 'keep/file.txt'), 'keep');
  ok(drift(root));
});

test('attack: a nested repository under plugins/ is refused, not deleted', () => {
  const root = built();
  put(root, 'plugins/vendor/.git/config', 'x');
  bad(build(root), /plugins\/vendor\/\.git.*repository/);
  bad(drift(root), /plugins\/vendor\/\.git/);
  assert.equal(read(root, 'plugins/vendor/.git/config'), 'x');
});

test('attack: a pack name with .. is refused', () => {
  const root = packRepo(pack0({ name: '..' }));
  const before = snapshot(root);
  bad(build(root), /pack name "\.\."/);
  assert.deepEqual(snapshot(root), before);
});

test('attack: a target cannot place files outside its folder', () => {
  const json = { name: 'x' };
  const target = (plugin, repo = []) => [{ id: 't', pluginFiles: () => plugin.map((path) => ({ path, json })), repoFiles: () => repo.map((path) => ({ path, json })) }];
  const root = packRepo();
  for (const p of ['../x.json', '/etc/x', 'a/../../x', 'a//b', './x', 'a\\b', '.git/config', 'a/.GIT/x', 'con.md', 'a:b', 'end.', 'README.md', 'readme.md', 'LICENSE/x', 'skills', `nul${String.fromCharCode(0)}`, '', 7]) assert.notDeepEqual(planPlugins(root, target([p])).errors, [], String(p));
  for (const p of ['../x.json', 'package.json', 'skills/web-skill/SKILL.md', 'scripts/x.mjs', '.git/config', '.github/workflows/x.yml', '.gitattributes', 'plugins/demo-web/x.json', 'plugins/x.json', '.claude-plugin', '/x']) assert.notDeepEqual(planPlugins(root, target([], [p])).errors, [], p);
  assert.deepEqual(planPlugins(root, target(['.x-plugin/plugin.json'], ['.x-plugin/marketplace.json', '.agents/plugins/marketplace.json'])).errors, []);
});

test('attack: write and check refuse a plan made by someone else', () => {
  const root = built();
  const v = victim();
  const before = snapshot(root);
  for (const path of ['plugins/../package.json', '../evil', 'plugins/../../evil', join(v, 'keep/file.txt'), 'skills/web-skill/SKILL.md', 'plugins/..', 'plugins']) {
    const plan = { files: [{ path, text: 'evil', exec: false }], packs: [], errors: [] };
    assert.throws(() => writePlugins(root, plan), /not allowed/, path);
    assert.throws(() => checkPlugins(root, plan), /not allowed/, path);
  }
  for (const from of ['../x', '/etc/hosts', 'skills/../../x']) assert.throws(() => writePlugins(root, { files: [{ path: 'plugins/a/b', from, exec: false }], packs: [], errors: [] }), /not allowed/);
  assert.throws(() => writePlugins(root, { files: [], packs: [], errors: ['broken'] }), /broken/);
  assert.deepEqual(snapshot(root), before);
  assert.equal(read(v, 'keep/file.txt'), 'keep');
});

test('the entry point rejects unknown arguments and reports a repository without skills', () => {
  const root = packRepo();
  assert.equal(node(root, 'build-plugins.mjs', '--force').code, 2);
  rmSync(join(root, 'skills'), { recursive: true });
  bad(build(root), /ERROR: no skills\/ directory/);
});
