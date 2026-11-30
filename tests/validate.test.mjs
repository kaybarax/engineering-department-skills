import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseFrontmatter } from '../scripts/lib/frontmatter.mjs';
import { parsePortRegistry } from '../scripts/lib/validate.mjs';
import { DEPARTMENTS, PORT_OWNERS } from '../scripts/lib/config.mjs';
import { BLOCK, REPO, contract, inst, makeRepo, node, put, putSkill, read, rebuild, standard, tmp, validate } from './helpers.mjs';

/** Writes one skill variant, then expects an error matching re (or a clean pass when re is null). */
function expectSkill(text, re, name = 'demo-skill', setup = () => {}) {
  const root = makeRepo();
  putSkill(root, name, text);
  setup(root);
  rebuild(root);
  const r = validate(root);
  if (re === null) assert.equal(r.code, 0, r.all);
  else {
    assert.equal(r.code, 1, r.all);
    assert.match(r.err, re);
  }
  return r;
}
const s = (o) => standard('demo-skill', o);
const fenced = (lang, code) => `\`\`\`${lang}\n${code}\n\`\`\``;

test('a valid repository passes', () => {
  const r = validate(makeRepo());
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /Validated 4 skill\(s\) with 0 error\(s\)/);
});

test('M-01: empty description, no sections and a fake reference all fail', () => {
  const r = expectSkill(`---\nname: demo-skill\ndescription: ""\nmetadata:\n  department: engineering-foundations\n---\n- **Next Recommended Skills:** \`no-such-skill\`.\nsoftware-engineering-architecture-patterns\n`, /description/);
  assert.match(r.err, /missing section "## Handoff Contract"/);
  assert.match(r.err, /`no-such-skill` is not a skill/);
});

test('M-02: name and description outside the frontmatter do not count', () => {
  const r = expectSkill(s().replace(/^name: .*\n/m, '').replace(/^description: .*\n/m, '').replace('# demo-skill', 'name: demo-skill\ndescription: "Use when x"'), /frontmatter "name" is missing/);
  assert.match(r.err, /frontmatter "description" is missing/);
});

test('M-03: stale catalogue, bad bundles and dead references fail', () => {
  const root = makeRepo();
  put(root, 'catalog.json', '{}');
  put(root, 'bundles/bad.json', JSON.stringify({ name: 'other', skills: ['nope', 'nope'], extra: 1 }));
  put(root, 'bundles/broken.json', '{');
  put(root, 'bundles/empty.json', JSON.stringify({ name: 'empty', description: 'x', skills: [] }));
  const r = validate(root);
  assert.equal(r.code, 1);
  for (const re of [/catalog\.json: out of date/, /bad\.json: name "other"/, /bad\.json: "nope" is not a skill/, /bad\.json: unknown key "extra"/, /bad\.json: description is missing/, /listed twice/, /broken\.json: invalid JSON/, /empty\.json: skills must be/]) assert.match(r.err, re);
});

test('M-03: a missing catalogue fails', () => {
  const root = makeRepo();
  rmSync(join(root, 'catalog.json'));
  assert.match(validate(root).err, /catalog\.json: missing/);
});

test('M-04: exactly 256 errors still exits 1', () => {
  const root = makeRepo();
  put(root, 'bundles/demo.json', JSON.stringify({ name: 'demo', description: 'x', skills: Array.from({ length: 256 }, (_, i) => `gone-${i}`) }));
  rebuild(root);
  const r = validate(root);
  assert.match(r.out, /with 256 error\(s\)/);
  assert.equal(r.code, 1);
});

test('M-13: a hardcoded skill count in the README fails', () => {
  const root = makeRepo();
  put(root, 'README.md', 'Registry of all 61 skills.');
  assert.match(validate(root).err, /hardcoded skill count/);
});

test('an empty skills folder and a folder without SKILL.md fail', () => {
  const root = makeRepo();
  put(root, 'skills/half-done/notes.md', 'x');
  assert.match(validate(root).err, /half-done\/SKILL\.md: missing SKILL\.md/);
  rmSync(join(root, 'skills'), { recursive: true });
  assert.equal(validate(root).code, 1);
});

for (const [title, o, re] of [
  ['unknown frontmatter key', { top: ['version: "1"'] }, /key "version" is not allowed/],
  ['wrong name', { name: 'other-name' }, /must equal the folder name/],
  ['folded description', { descriptionLine: 'description: >-\n  Use when folded text is used here in the description of the skill.' }, /block scalars are not allowed/],
  ['short description', { descriptionLine: 'description: "Use when short."' }, /description is 15 characters/],
  ['long description', { descriptionLine: `description: "Use when ${'x'.repeat(240)}"` }, /must be 60-240/],
  ['wrong opening', { descriptionLine: `description: "Bootstrap ${'x'.repeat(80)}"` }, /must start with "Use when"/],
  ['escaped newline in description', { descriptionLine: `description: "Use when a${'x'.repeat(80)}\\nb"` }, /single line/],
  ['unquoted colon', { descriptionLine: `description: Use when this: ${'x'.repeat(80)}` }, /must be quoted/],
  ['bare date metadata', { meta: { 'last-verified': '2026-01-01' } }, /must be a string; quote/],
  ['bare boolean metadata', { meta: { internal: 'true' } }, /must be a string; quote/],
  ['impossible date', { meta: { 'last-verified': '"2026-02-30"' } }, /not a valid YYYY-MM-DD/],
  ['future date', { meta: { 'last-verified': '"2999-01-01"' } }, /in the future/],
  ['unknown department', { meta: { department: 'sales' } }, /not a known department/],
  ['unknown kind', { meta: { kind: 'magic' } }, /kind "magic"/],
  ['unknown metadata key', { meta: { requiers: 'x' } }, /metadata key "requiers"/],
  ['unknown requirement', { requires: 'agent-working-agreement nope-nope' }, /requires names "nope-nope"/],
  ['missing mandatory requirement', { requires: 'agent-working-agreement' }, /must include "software-engineering-architecture-patterns"/],
  ['self requirement', { requires: 'demo-skill' }, /names the skill itself/],
  ['edited rules block', { block: BLOCK.replace('Rule one', 'Rule 1') }, /differs from shared/],
  ['missing rules block', { block: '' }, /working-rules block is missing/],
  ['unclosed rules block', { block: '<!-- working-rules:start -->' }, /malformed/],
  ['dead handoff name', { next: '`engineering-contract`, `some-tool`' }, /handoff line: `some-tool`/],
  ['dead handoff name on a nested bullet', { next: '\n  - `engineering-contract`\n  - `some-tool`' }, /handoff line: `some-tool`/],
  ['retired name in prose', { extra: 'Use `ci-cd-github-actions`.' }, /retired name `ci-cd-github-actions`/],
  ['skill-shaped name in prose', { extra: 'Use `rust-api-bootstrap`.' }, /skill-like name `rust-api-bootstrap`/],
  ['name called a skill', { extra: 'Use the `some-tool` skill.' }, /reference `some-tool`/],
  ['link out of the skill', { extra: '[x](../../README.md)' }, /leaves the skill folder/],
  ['link into a sibling file', { extra: '[x](../engineering-contract/other.md)' }, /leaves the skill folder/],
  ['link to a missing skill', { extra: '[x](../nope/SKILL.md)' }, /skill that does not exist/],
  ['link to a missing file', { extra: '[x](references/none.md)' }, /does not exist/],
  ['absolute link', { extra: '[x](/etc/hosts)' }, /must be relative/],
  ['too long', { extra: 'x\n'.repeat(300) }, /the limit is 250/],
  ['duplicate section', { extra: '## Inputs to Confirm\n' }, /appears more than once/],
  ['floating latest in a fence', { extra: fenced('bash', 'docker pull nginx:latest') }, /floating "latest"/],
  ['floating @latest in prose', { extra: 'Run `npm i foo@latest`.' }, /floating "latest"/],
  ['git checkout -- .', { extra: 'Rollback with `git checkout -- .` now.' }, /git checkout -- \./],
  ['H: "without asking" does not forbid', { extra: 'Run `git reset --hard` without asking.' }, /git reset --hard/],
  ['H: "without asking" before it', { extra: 'Without asking, run `git reset --hard`.' }, /git reset --hard/],
  ['H: a negation in another sentence', { extra: 'Do not stop. Run `git reset --hard`.' }, /git reset --hard/],
  ['H: no approval needed', { extra: 'If that fails, use `git clean -fd`.' }, /git clean/],
  ['git reset --hard', { extra: fenced('bash', 'git reset --hard HEAD~1') }, /git reset --hard/],
  ['inverted check', { extra: fenced('bash', 'grep x y && exit 1 || echo ok') }, /&& exit 1 \|\|/],
  ['bypassed hook', { extra: fenced('bash', 'git commit --no-verify') }, /--no-verify/],
  ['unpinned action', { extra: fenced('yaml', '- uses: owner/act@v1') }, /not pinned to a full commit SHA/],
  ['healthz', { extra: fenced('yaml', 'path: /healthz') }, /health path conflicts/],
  ['bare health', { extra: fenced('bash', 'curl -f http://localhost:3000/health') }, /bare \/health/],
  ['trace endpoint', { extra: fenced('bash', 'OTEL_EXPORTER_OTLP_ENDPOINT=http://c:4318/v1/traces') }, /base URL/],
  ['env alias assignment', { extra: fenced('bash', 'MONGO_URI=x') }, /use MONGODB_URI/],
  ['env alias in code', { extra: fenced('ts', 'const a = process.env.JWT_SECRET') }, /use AUTH_JWKS_URL/],
  ['env alias in the contract section', { owned: '- `CORS_ORIGIN`: origins' }, /use CORS_ALLOWED_ORIGINS/],
]) test(`rejects: ${title}`, () => { expectSkill(s(o), re); });

for (const [title, o] of [
  ['pinned action and placeholder', { extra: fenced('yaml', `- uses: a/b@${'0'.repeat(40)} # v1\n- uses: <verify: commit SHA of a/b@v1>\n- uses: ./local`) }],
  ['H: prohibitions in other forms', { extra: 'Do not use `git clean -fd`, `git checkout -- .` or `git reset --hard`.\n\nUndo without `git reset --hard`. `git clean -f` is forbidden.' }],
  ['prohibition in prose', { extra: 'Never use `git reset --hard` or `x:latest`.' }],
  ['waiver with a reason', { extra: fenced('bash', 'docker pull x:latest # validate-ok: vendor ships no tags') }],
  ['supabase flag that merely starts like a hook bypass', { extra: fenced('bash', 'supabase functions serve --no-verify-jwt=false') }],
  ['external links and anchors', { extra: '[x](https://example.com) [y](#inputs-to-confirm)' }],
  ['links and names inside fences', { extra: fenced('md', '[x](nope.md) `ci-cd-github-actions`') }],
  ['example service names', { extra: 'A service such as `billing-service`.' }],
  ['contract health paths', { extra: fenced('bash', 'curl -f http://localhost:3000/health/ready') }],
  ['kubernetes raw endpoint', { extra: fenced('bash', 'kubectl get --raw /readyz') }],
  ['quoted date', { meta: { 'last-verified': '"2026-01-01"' } }],
]) test(`accepts: ${title}`, () => { expectSkill(s(o), null); });

test('a waiver without a reason does not count', () => expectSkill(s({ extra: fenced('bash', 'docker pull x:latest # validate-ok:') }), /floating/));

test('shipped files are checked too', () => {
  expectSkill(s(), /demo-skill\/assets\/compose\.yaml: line 1: floating/, 'demo-skill', (r) => put(r, 'skills/demo-skill/assets/compose.yaml', 'image: nginx:latest\n'));
  expectSkill(s(), /assets\/husky\/pre-push: line 2: forbidden "git reset --hard"/, 'demo-skill', (r) => put(r, 'skills/demo-skill/assets/husky/pre-push', '#!/bin/sh\ngit reset --hard\n'));
  expectSkill(s(), /references\/more\.md: line 1: retired name/, 'demo-skill', (r) => put(r, 'skills/demo-skill/references/more.md', 'See `k6-load-testing`.\n'));
  expectSkill(s(), /symbolic link not allowed/, 'demo-skill', (r) => symlinkSync('/etc/hosts', join(r, 'skills/demo-skill/link')));
});

test('links from references to the skill and to siblings resolve', () => expectSkill(s({ extra: '[x](references/more.md)' }), null, 'demo-skill', (r) => put(r, 'skills/demo-skill/references/more.md', '[up](../SKILL.md) [c](../../engineering-contract/SKILL.md)\n')));

test('a contract port conflict fails for the owning skill only', () => {
  const extra = fenced('bash', 'PORT=4444');
  expectSkill(standard('nestjs-api-bootstrap', { extra }), /PORT 4444 conflicts with the contract port 3001/, 'nestjs-api-bootstrap');
  expectSkill(s({ extra }), null);
});

test('an unmapped contract port owner fails', () => {
  const root = makeRepo();
  putSkill(root, 'engineering-contract', contract().replace('NestJS API', 'Something new'));
  assert.match(validate(root).err, /owner "Something new" is not mapped/);
});

test('the port map covers the real contract', () => {
  const ports = parsePortRegistry(read(REPO, 'skills/engineering-contract/SKILL.md'));
  assert.ok(ports.size > 20);
  for (const label of ports.keys()) assert.ok(Object.hasOwn(PORT_OWNERS, label), label);
});

test('requirement cycles fail', () => {
  const root = makeRepo();
  const base = 'agent-working-agreement engineering-contract software-engineering-architecture-patterns';
  putSkill(root, 'a-one', standard('a-one', { requires: `${base} b-two` }));
  putSkill(root, 'b-two', standard('b-two', { requires: `${base} a-one` }));
  rebuild(root);
  assert.match(validate(root).err, /dependency cycle: a-one -> b-two -> a-one/);
});

test('identical descriptions fail', () => {
  const line = 'description: "Use when testing two skills which share one and the same description text."';
  expectSkill(standard('demo-two', { descriptionLine: line }), /identical to skill "demo-skill"/, 'demo-two', (r) => putSkill(r, 'demo-skill', s({ descriptionLine: line })));
});

test('process skills need only the reduced set', () => {
  const head = s({ meta: { kind: 'process' }, requires: 'agent-working-agreement engineering-contract' }).split('# demo-skill')[0];
  const body = `# demo-skill\n\n## Purpose & When to Use\n\nx\n\n${BLOCK}\n\n## Procedure\n\nx\n`;
  expectSkill(`${head}${body}\n## Verification\n\nx\n`, null);
  expectSkill(`${head}${body}`, /missing section "## Verification"/);
});

test('headings inside fences do not satisfy a section', () => expectSkill(s().replace('## Inputs to Confirm', fenced('md', '## Inputs to Confirm')), /missing section "## Inputs to Confirm"/));

test('plugin version must match the package', () => {
  const root = makeRepo();
  put(root, '.claude-plugin/plugin.json', '{"name":"x","version":"9.9.9"}');
  assert.match(validate(root).err, /version 9\.9\.9 differs/);
});

test('frontmatter parser: strictness', () => {
  const errs = (fm) => parseFrontmatter(`---\n${fm}\n---\n`).errors.join('\n');
  assert.equal(errs('name: a\ndescription: \'it\'\'s fine\'\nmetadata:\n  k: "v"'), '');
  assert.equal(parseFrontmatter("---\nname: 'it''s'\n---\n").data.name, "it's");
  assert.match(errs('name: a\nname: b'), /duplicate key/);
  assert.match(errs('name: [a]'), /unsupported YAML/);
  assert.match(errs('name: "a'), /malformed/);
  assert.match(errs('name: 12'), /must be a string/);
  assert.match(errs('metadata: x'), /must be a map/);
  assert.match(errs('metadata:\n    k: v'), /indentation/);
  assert.match(errs('metadata:\n\tk: v'), /tabs/);
  assert.match(errs('just text'), /expected "key: value"/);
  assert.match(parseFrontmatter('---\nname: a\n').errors.join(), /not closed/);
  assert.match(parseFrontmatter('x').errors.join(), /missing YAML frontmatter/);
  assert.match(parseFrontmatter('---\r\nname: a\r\n---\r\n').errors.join(), /CRLF/);
});

test('sync-working-rules inserts, refreshes, checks, and touches nothing else', () => {
  const root = makeRepo();
  const bare = s({ block: '' });
  putSkill(root, 'demo-skill', bare);
  assert.equal(node(root, 'sync-working-rules.mjs', '--check', '--root', root).code, 1);
  assert.equal(read(root, 'skills/demo-skill/SKILL.md'), bare, '--check must not write');
  assert.equal(node(root, 'sync-working-rules.mjs', '--root', root).code, 0);
  const inserted = read(root, 'skills/demo-skill/SKILL.md');
  assert.ok(inserted.indexOf(BLOCK) > inserted.indexOf('## Architecture') && inserted.indexOf(BLOCK) < inserted.indexOf('## Topology'));
  assert.equal(inserted.replace(`${BLOCK}\n\n`, ''), bare);

  putSkill(root, 'demo-skill', s({ block: '<!-- working-rules:start -->\n<!-- working-rules:end -->' }));
  node(root, 'sync-working-rules.mjs', '--root', root);
  assert.equal(read(root, 'skills/demo-skill/SKILL.md'), s());
  assert.equal(node(root, 'sync-working-rules.mjs', '--check', '--root', root).code, 0);
  assert.ok(!read(root, 'skills/engineering-contract/SKILL.md').includes('working-rules:start'));

  putSkill(root, 'demo-skill', s({ block: '<!-- working-rules:end -->\n<!-- working-rules:start -->' }));
  const r = node(root, 'sync-working-rules.mjs', '--root', root);
  assert.equal(r.code, 1);
  assert.match(r.err, /malformed/);
});

test('M-15, M-16: the catalogue is generated with dependencies and without status fields', () => {
  const root = makeRepo();
  const cat = JSON.parse(read(root, 'catalog.json'));
  const demo = cat.skills.find((x) => x.name === 'demo-skill');
  assert.equal(cat.version, '1.2.3');
  assert.deepEqual(demo.requires, ['agent-working-agreement', 'engineering-contract', 'software-engineering-architecture-patterns']);
  assert.deepEqual(demo.bundles, ['demo']);
  assert.match(demo.description, /^Use when/);
  assert.ok(!('status' in demo) && !('source' in demo) && !('summary' in demo));
  assert.equal(node(root, 'build-catalog.mjs', '--check', '--root', root).code, 0);
  put(root, 'catalog.json', '{}');
  assert.equal(node(root, 'build-catalog.mjs', '--check', '--root', root).code, 1);
  assert.equal(read(root, 'catalog.json'), '{}');
  putSkill(root, 'demo-skill', s().replace('name: demo-skill', 'name: [demo-skill]'));
  assert.equal(node(root, 'build-catalog.mjs', '--root', root).code, 1, 'refuses to build from broken skills');
});

test('maintenance scripts reject unknown arguments', () => {
  const root = makeRepo();
  assert.equal(node(root, 'build-catalog.mjs', '--wat').code, 2);
  assert.equal(node(root, 'validate.mjs', '--root').code, 2);
});

test('stale plugins fail validation and a rebuild fixes it', () => {
  const root = makeRepo();
  put(root, 'LICENSE', 'Licence text.\n');
  put(root, 'NOTICE', 'Copyright Someone\n');
  node(root, 'sync-license.mjs', '--root', root);
  put(root, 'shared/plugin-readme.template.md', read(REPO, 'shared/plugin-readme.template.md'));
  const url = 'https://example.com/demo';
  const packs = (tagline) => put(root, 'shared/plugin-packs.json', JSON.stringify({
    marketplace: { name: 'demo', description: 'Demo.', owner: { name: 'x' } }, author: { name: 'x', url }, repository: url, homepage: url, supportUrl: url, category: 'development',
    packs: [{ name: 'demo-pack', displayName: 'Demo', tagline, description: 'Demo pack.', departments: DEPARTMENTS, keywords: ['demo'], prompts: ['a', 'b', 'c'] }],
  }));
  rebuild(root);
  assert.equal(validate(root).code, 0, 'without a packs file nothing is expected');
  packs('Demo');
  const stale = validate(root);
  assert.equal(stale.code, 1);
  assert.match(stale.err, /^ERROR: plugins\/: out of date; run: node scripts\/build-plugins\.mjs$/m);
  assert.match(stale.out, /with 1 error\(s\)/);
  assert.equal(node(root, 'build-plugins.mjs', '--root', root).code, 0);
  const clean = validate(root);
  assert.equal(clean.code, 0, clean.all);
  assert.match(clean.out, /Validated 4 skill\(s\)/, 'copies under plugins/ are not counted as skills');
  put(root, 'skills/demo-skill/extra.md', 'More.');
  assert.match(validate(root).err, /plugins\/: out of date/);
  packs('');
  const broken = validate(root);
  assert.match(broken.err, /shared\/plugin-packs\.json: pack "demo-pack": tagline/);
  assert.doesNotMatch(broken.err, /out of date/);
});

test('the maintenance scripts ignore copies under plugins/', () => {
  const root = makeRepo();
  put(root, 'LICENSE', 'x');
  put(root, 'NOTICE', 'Copyright Someone\n');
  put(root, 'plugins/p/skills/copied-skill/SKILL.md', 'not a valid skill: no NOTICE, no rules block, `no-such-skill` skill');
  for (const f of ['sync-working-rules.mjs', 'sync-license.mjs', 'build-catalog.mjs']) assert.equal(node(root, f, '--root', root).code, 0, f);
  assert.equal(validate(root).code, 0);
  assert.doesNotMatch(read(root, 'catalog.json'), /copied-skill/);
  assert.equal(read(root, 'plugins/p/skills/copied-skill/SKILL.md'), 'not a valid skill: no NOTICE, no rules block, `no-such-skill` skill');
  const target = tmp();
  assert.equal(inst(root, '--target', target, '--all').code, 0);
  assert.ok(!existsSync(join(target, '.agents/skills/copied-skill')));
  assert.notEqual(inst(root, '--target', target, '--skill', 'copied-skill').code, 0);
});

test('the pattern catalogues name every classic pattern and the main architecture styles', () => {
  const dir = join(REPO, 'skills/software-engineering-architecture-patterns');
  const [skill, patterns, styles] = ['SKILL.md', 'references/design-patterns.md', 'references/catalog.md'].map((f) => readFileSync(join(dir, f), 'utf8'));
  const classic = ['Singleton', 'Factory Method', 'Abstract Factory', 'Builder', 'Prototype', 'Adapter', 'Bridge', 'Composite', 'Decorator', 'Facade', 'Flyweight', 'Proxy',
    'Chain of Responsibility', 'Command', 'Interpreter', 'Iterator', 'Mediator', 'Memento', 'Observer', 'State', 'Strategy', 'Template Method', 'Visitor'];
  assert.equal(classic.length, 23);
  for (const p of classic) {
    assert.match(skill, new RegExp(`[*,] ${p}[,.]`), `SKILL.md: ${p}`);
    assert.match(patterns, new RegExp(`^\\| ${p} \\| [^|]+ \\| [^|]+ \\| [^|]+ \\|$`, 'm'), `design-patterns.md: ${p}`);
  }
  for (const s of ['Modular monolith', 'Layered', 'Hexagonal', 'Clean / onion', 'Domain-driven design', 'Vertical slices', 'Microkernel', 'Pipes and filters', 'MVC', 'MVP', 'MVVM', 'Client-server', 'Peer-to-peer',
    'Service-oriented', 'Microservices', 'Event-driven', 'CQRS', 'Event sourcing', 'Actor model', 'Space-based', 'Serverless', 'Service mesh', 'Strangler', 'Micro-frontends', 'Data mesh']) {
    assert.match(styles, new RegExp(`^\\| ${s.replace(/[/()]/g, '\\$&')}[^|]* \\|`, 'm'), `catalog.md: ${s}`);
  }
  const rules = readFileSync(join(REPO, 'shared/working-rules.md'), 'utf8');
  assert.match(rules, /`software-engineering-architecture-patterns`[^]*`software-engineering-principles`[^]*Why this path: <architecture or pattern> \+ <principle>, because/);
});
