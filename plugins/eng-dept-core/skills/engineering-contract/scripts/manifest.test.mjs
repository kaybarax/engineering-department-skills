// Run: node --test <this file>
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const TOOL = path.join(path.dirname(fileURLToPath(import.meta.url)), 'manifest.mjs');
let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manifest-')); });
afterEach(() => { fs.chmodSync(dir, 0o755); fs.rmSync(dir, { recursive: true, force: true }); });
const run = (...a) => spawnSync(process.execPath, [TOOL, ...a], { cwd: dir, encoding: 'utf8' });
const file = () => path.join(dir, 'engineering-manifest.json');
const text = () => fs.readFileSync(file(), 'utf8');
const read = () => JSON.parse(text());
const edit = (fn) => { const m = read(); fn(m); fs.writeFileSync(file(), JSON.stringify(m)); };
const ok = (...a) => { const r = run(...a); assert.equal(r.status, 0, `${a.join(' ')}\n${r.stdout}${r.stderr}`); return r; };
const bad = (code, pattern, ...a) => {
  const r = run(...a);
  assert.equal(r.status, code, `${a.join(' ')} -> ${r.status}\n${r.stdout}${r.stderr}`);
  assert.match(r.stderr, pattern);
  return r;
};
const init = (l = 'greenfield') => ok('init', '--project', 'demo', '--lifecycle', l);
const APPROVE = (what) => ['--approved-by', 'owner', '--approval', `yes, ${what} is approved`, '--decision', 'approved'];
const WHY = (assume = 'one region') => ['--rationale', 'Modular monolith, because one team runs it', '--assumptions', assume];
/** What init wrote before kinds and rationales existed. */
const oldGates = () => edit((m) => { m.schemaVersion = 1; for (const s of m.stages) { if (s.rationaleRequired) s.approvalRequired = true; delete s.rationaleRequired; delete s.kind; } });
const add = (id, kind, ...a) => ['record', 'stage', id, '--title', `Do ${id}`, '--kind', kind, ...a];
const passDoc = (id, name, approve) => {
  fs.writeFileSync(path.join(dir, name), 'content');
  ok('record', 'stage', id, '--document', name, '--summary', 's', ...(approve ? APPROVE(id) : []), '--status', 'passed');
};

test('help, missing and unknown commands', () => {
  ok('--help'); ok('record', '--help');
  bad(2, /missing command/); bad(2, /unknown command/, 'frob'); bad(2, /record what/, 'record', '__proto__');
  bad(2, /Unknown option/, 'init', '--nope', 'x');
});

test('init creates a valid manifest and never overwrites', () => {
  for (const l of ['greenfield', 'brownfield']) { init(l); ok('validate'); fs.rmSync(file()); }
  init();
  const before = text();
  bad(3, /already exists/, 'init', '--project', 'other', '--lifecycle', 'greenfield');
  assert.equal(text(), before);
  assert.deepEqual(fs.readdirSync(dir), ['engineering-manifest.json']);
});

test('init rejects bad input', () => {
  bad(2, /needs --project/, 'init');
  bad(2, /lifecycle/, 'init', '--project', 'x', '--lifecycle', 'constructor');
  bad(1, /topology/, 'init', '--project', 'x', '--lifecycle', 'greenfield', '--topology', 'cloud');
  bad(1, /project/, 'init', '--project', 'Bad Name', '--lifecycle', 'greenfield');
  assert.equal(fs.existsSync(file()), false);
});

test('validate: missing, malformed, wrong shape, newer version', () => {
  bad(3, /does not exist/, 'validate');
  for (const t of ['', '{', '{"a":1,}', '\u0000']) { fs.writeFileSync(file(), t); bad(1, /not valid JSON/, 'validate'); }
  for (const t of ['null', '[]', '"x"', '1']) { fs.writeFileSync(file(), t); bad(1, /expected object/, 'validate'); }
  fs.writeFileSync(file(), '{}'); bad(1, /missing "schemaVersion"/, 'validate');
  fs.rmSync(file()); init();
  edit((m) => { m.schemaVersion = 3; }); bad(1, /newer[\s\S]*plugins included/, 'validate');
});

const INVALID = {
  'unknown key': [/unknown key "mode"/, (m) => { m.mode = 'x'; }],
  'bad port': [/above 65535/, (m) => { m.services = [{ name: 'a', status: 'active', port: 70000 }]; }],
  'string port': [/expected integer/, (m) => { m.services = [{ name: 'a', status: 'active', port: '80' }]; }],
  'port clash': [/port 80 is used/, (m) => { m.services = [{ name: 'a', status: 'active', port: 80 }, { name: 'b', status: 'planned', extraPorts: { grpc: 80 } }]; }],
  'service twice': [/duplicate service/, (m) => { m.services = [{ name: 'a', status: 'active' }, { name: 'a', status: 'active' }]; }],
  'env value': [/does not match/, (m) => { m.services = [{ name: 'a', status: 'active', env: ['A=b'] }]; }],
  'stage twice': [/duplicate stage/, (m) => { m.stages.push(structuredClone(m.stages[0])); }],
  'unknown dependency': [/unknown stage/, (m) => { m.stages[0].dependsOn = ['ghost']; }],
  cycle: [/cycle/, (m) => { m.stages[0].dependsOn = ['plan']; }],
  'self dependency': [/cycle/, (m) => { m.stages[0].dependsOn = ['requirements']; }],
  'passed without evidence': [/needs at least one document/, (m) => { m.stages[0].status = 'passed'; }],
  'skipped without approval': [/skipped without/, (m) => { m.stages[0].status = 'skipped'; }],
  'blocked without reason': [/blocked without/, (m) => { m.stages[0].status = 'blocked'; }],
  'evidence kind': [/stages\/0\/evidence\/0/, (m) => { m.stages[0].evidence = [{ kind: 'vibes' }]; }],
  'evidence exit code': [/exitCode/, (m) => { m.stages[0].evidence = [{ kind: 'command', command: 'x', exitCode: '0', source: 'captured', summary: 's', at: '2026-01-01T00:00:00Z' }]; }],
  'absolute path': [/does not match/, (m) => { m.stages[0].files = ['/etc/passwd']; }],
  'parent path': [/does not match/, (m) => { m.stages[0].files = ['a/../../b']; }],
  'duplicate files': [/has duplicates/, (m) => { m.stages[0].files = ['a', 'a']; }],
  'url secret': [/looks like a secret/, (m) => { m.commands.db = 'psql postgres://u:hunter22@h/db'; }],
  'token secret': [/looks like a secret/, (m) => { m.extensions = { x: { t: `ghp_${'a'.repeat(36)}` } }; }],
};
for (const [name, [pattern, fn]] of Object.entries(INVALID)) {
  test(`validate rejects: ${name}`, () => {
    init(); edit(fn);
    const before = text();
    const r = bad(1, pattern, 'validate');
    assert.doesNotMatch(r.stderr, /hunter22|ghp_a/);
    bad(1, pattern, 'record', 'command', 'lint', 'eslint .'); // refuses to write on top of an invalid file
    assert.equal(text(), before);
    assert.equal(JSON.parse(run('validate', '--json').stdout).valid, false);
  });
}

test('environment references are not secrets', () => {
  init();
  ok('record', 'command', 'migrate', 'DB_PASSWORD="$DB_PASSWORD" migrate postgres://u:${PW}@h/db');
});

test('a __proto__ key in the file is rejected, not merged', () => {
  init();
  fs.writeFileSync(file(), text().replace('"commands": {}', '"commands": {"__proto__": "x"}'));
  bad(1, /commands\/__proto__/, 'validate');
  fs.rmSync(file()); init();
  bad(1, /commands\/__proto__/, 'record', 'command', '__proto__', 'x');
});

test('approval and evidence gates', () => {
  init(); oldGates();
  fs.writeFileSync(path.join(dir, 'spec.md'), 'spec');
  bad(1, /approval is required/, 'record', 'stage', 'requirements', '--document', 'spec.md', '--summary', 's', '--status', 'passed');
  assert.equal(read().stages[0].status, 'in-progress');
  bad(1, /depends on requirements/, 'record', 'stage', 'architecture', '--status', 'passed');
  ok('record', 'stage', 'requirements', ...APPROVE('requirements'), '--status', 'passed');
  bad(1, /needs at least one document/, 'record', 'stage', 'architecture', ...APPROVE('architecture'), '--status', 'passed');
  ok('validate');
});

test('run: passes on exit 0, refuses on failure, keeps the failure, recovers after a good run', () => {
  init('brownfield');
  passDoc('discovery', 'd.md'); passDoc('baseline', 'b.md'); passDoc('adoption-plan', 'p.md', true);
  ok('record', 'stage', 'ci', '--title', 'CI', '--kind', 'build', '--depends-on', 'adoption-plan', '--required-by', 'increments', '--run', 'test -d .', '--summary', 's', '--status', 'passed');
  bad(1, /exited 7/, 'record', 'stage', 'increments', '--run', 'test -f flag || exit 7', '--summary', 's', '--status', 'passed');
  const s = read().stages[3];
  assert.equal(s.status, 'in-progress'); assert.equal(s.evidence[0].exitCode, 7);
  fs.writeFileSync(path.join(dir, 'flag'), '');
  bad(1, /latest run/, 'record', 'stage', 'increments', '--run', 'test -d .', '--summary', 'other', '--status', 'passed');
  ok('record', 'stage', 'increments', '--run', 'test -f flag || exit 7', '--summary', 's', '--status', 'passed');
  fs.rmSync(path.join(dir, 'flag'));
  bad(1, /reopened/, 'record', 'stage', 'increments', '--run', 'test -f flag || exit 7', '--summary', 'again');
  assert.equal(read().stages[3].status, 'in-progress');
  ok('validate');
});

test('run: command that does not exist, and timeout', () => {
  init();
  bad(1, /exit 127/, 'record', 'stage', 'requirements', '--run', 'no-such-tool-xyz', '--summary', 's');
  const t = Date.now();
  bad(1, /TIMEOUT[\s\S]*exit 124/, 'record', 'stage', 'requirements', '--run', 'sleep 30 | sleep 30', '--timeout-seconds', '1', '--summary', 's');
  assert.ok(Date.now() - t < 10_000);
});

test('evidence that proves nothing is refused', () => {
  init();
  for (const c of ['true', 'echo ok', 'pnpm test || true', 'pnpm test; echo done', 'pnpm test || echo fail', 'node --version', 'exit 0']) {
    bad(1, /cannot fail/, 'record', 'stage', 'requirements', '--run', c, '--summary', 's');
  }
  bad(2, /--summary is required/, 'record', 'stage', 'requirements', '--run', 'false');
  bad(2, /only one of/, 'record', 'stage', 'requirements', '--run', 'false', '--document', 'x', '--summary', 's');
  bad(2, /--exit-code/, 'record', 'stage', 'requirements', '--command', 'x', '--summary', 's');
  bad(3, /cannot read/, 'record', 'stage', 'requirements', '--document', 'ghost.md', '--summary', 's');
  bad(2, /inside the project/, 'record', 'stage', 'requirements', '--document', '../x.md', '--summary', 's');
  fs.writeFileSync(path.join(dir, 'e.md'), ' \n');
  bad(1, /is empty/, 'record', 'stage', 'requirements', '--document', 'e.md', '--summary', 's');
  assert.equal(read().stages[0].evidence.length, 0);
});

test('reported evidence passes with a warning', () => {
  init();
  passDoc('requirements', 'a.md', true); passDoc('architecture', 'b.md', true); passDoc('plan', 'c.md');
  ok('record', 'stage', 'walking-slice', '--command', 'manual check', '--exit-code', '0', '--summary', 's', '--status', 'passed');
  assert.match(ok('validate').stderr, /rests only on reported/);
});

test('a changed approved document warns and needs a new approval', () => {
  init(); oldGates(); passDoc('requirements', 'spec.md', true);
  fs.writeFileSync(path.join(dir, 'spec.md'), 'changed');
  assert.match(ok('validate').stderr, /spec\.md changed since/);
  bad(1, /approval is required/, 'record', 'stage', 'requirements', '--document', 'spec.md', '--summary', 'v2');
  assert.equal(read().stages[0].approval, undefined);
  ok('record', 'stage', 'requirements', ...APPROVE('requirements'), '--status', 'passed');
});

test('next: start, resume, blocked, added stage, complete', () => {
  init();
  assert.match(ok('next').stdout, /START requirements[\s\S]*a rationale is required/);
  ok('record', 'stage', 'requirements', '--status', 'in-progress', '--owner', 'agent-a');
  assert.match(ok('next').stdout, /RESUME requirements.*agent-a/);
  passDoc('requirements', 'a.md', true); passDoc('architecture', 'b.md', true); passDoc('plan', 'c.md');
  ok('record', 'stage', 'walking-slice', '--run', 'test -d .', '--summary', 's', '--status', 'passed');
  ok('record', 'stage', 'billing', '--title', 'Billing', '--kind', 'build', '--depends-on', 'walking-slice', '--required-by', 'breadth');
  ok('record', 'stage', 'media', '--title', 'Media', '--kind', 'build', '--depends-on', 'walking-slice', '--required-by', 'breadth');
  const j = JSON.parse(ok('next', '--json').stdout);
  assert.deepEqual(j.ready.map((s) => s.id), ['billing', 'media']);
  bad(2, /blocked needs/, 'record', 'stage', 'media', '--status', 'blocked');
  ok('record', 'stage', 'media', '--status', 'blocked', '--reason', 'waiting for keys');
  assert.match(ok('next').stdout, /BLOCKED media: waiting for keys/);
  bad(2, /skipped needs/, 'record', 'stage', 'media', '--status', 'skipped', '--reason', 'r');
  edit((m) => { for (const s of m.stages) { if (s.status !== 'passed') { s.status = 'skipped'; s.reason = 'r'; s.approval = { by: 'o', words: 'w', at: '2026-01-01T00:00:00Z' }; } } });
  assert.match(ok('next').stdout, /COMPLETE/);
});

test('record service, skill, decision, command, test-runner, edge, field', () => {
  init();
  ok('record', 'service', 'api', '--status', 'active', '--port', '3001', '--extra-port', 'grpc=50051', '--live', '/health/live', '--env', 'DATABASE_URL,REDIS_URL');
  ok('record', 'service', 'api', '--ready', '/health/ready');
  assert.deepEqual(read().services[0].health, { live: '/health/live', ready: '/health/ready' });
  bad(1, /port 3001/, 'record', 'service', 'web', '--port', '3001');
  bad(2, /whole number/, 'record', 'service', 'web', '--port', '3x');
  assert.match(ok('record', 'skill', 'nestjs-api-bootstrap', '--files', 'a.ts').stderr, /no evidence/);
  ok('record', 'skill', 'nestjs-api-bootstrap', '--run', 'test -d .', '--summary', 's');
  ok('record', 'decision', 'adr-0001', '--title', 'T', '--alternatives', 'a;b', '--status', 'accepted');
  bad(1, /status/, 'record', 'decision', 'adr-0001', '--status', 'maybe');
  ok('record', 'command', 'verify', 'bash scripts/verify.sh');
  bad(2, /quote values/, 'record', 'command', 'verify', 'bash', 'x');
  ok('record', 'test-runner', '.', 'vitest');
  ok('record', 'edge', 'caddy', '--owner', 'self-managed-vps-cloud');
  bad(1, /already "caddy"/, 'record', 'edge', 'nginx');
  ok('record', 'field', 'packageManager', 'pnpm');
  bad(2, /cannot be set/, 'record', 'field', 'stages', 'x');
  bad(3, /does not exist/, 'record', 'command', 'a', 'b', '--file', 'other.json');
  ok('validate');
});

test('failed writes leave the file intact and no litter', { skip: process.getuid?.() === 0 }, () => {
  init();
  const before = text();
  fs.chmodSync(dir, 0o555);
  bad(3, /cannot/, 'record', 'command', 'lint', 'x');
  fs.chmodSync(dir, 0o755);
  assert.equal(text(), before);
  assert.deepEqual(fs.readdirSync(dir), ['engineering-manifest.json']);
});

test('a symlinked manifest stays a symlink and keeps its mode', () => {
  init();
  fs.mkdirSync(path.join(dir, 'real')); fs.renameSync(file(), path.join(dir, 'real', 'm.json'));
  fs.chmodSync(path.join(dir, 'real', 'm.json'), 0o600); fs.symlinkSync('real/m.json', file());
  ok('record', 'command', 'lint', 'x');
  assert.ok(fs.lstatSync(file()).isSymbolicLink());
  assert.equal(fs.statSync(file()).mode & 0o777, 0o600);
});

test('a held lock is reported, not broken', () => {
  init(); fs.writeFileSync(`${file()}.lock`, '1');
  bad(3, /held by another writer/, 'record', 'command', 'lint', 'x');
  assert.ok(fs.existsSync(`${file()}.lock`));
});

test('parallel writers lose nothing', async () => {
  init();
  const codes = await Promise.all(Array.from({ length: 12 }, (_, i) => new Promise((res) => {
    spawn(process.execPath, [TOOL, 'record', 'service', `s${i}`, '--port', String(4000 + i)], { cwd: dir }).on('close', res);
  })));
  assert.ok(codes.every((c) => c === 0), codes.join());
  assert.equal(read().services.length, 12);
  ok('validate');
});

// ---------- approvals name what they approve
test('an approval that names nothing, or another stage, is refused', () => {
  init();
  fs.writeFileSync(path.join(dir, 'spec.md'), 'spec');
  const rec = (words) => ['record', 'stage', 'requirements', '--document', 'spec.md', '--summary', 's', '--approved-by', 'o', '--approval', words, '--decision', 'approved', '--status', 'passed'];
  for (const w of ['yes', 'approve local commits in the trial repo only', 'the architecture is approved', 'prerequirements ok']) bad(1, /must name what was approved/, ...rec(w));
  assert.equal(read().stages[0].approval, undefined);
  for (const w of ['Requirements: approved', 'I approve docs spec.md', 'the spec is fine', 'specification complete, go']) { ok(...rec(w)); }
  bad(1, /must name/, 'record', 'stage', 'release', '--status', 'skipped', '--reason', 'r', '--approved-by', 'o', '--approval', 'skip it', '--decision', 'approved');
  edit((m) => { m.stages[0].approval.words = 'ok'; });
  assert.match(ok('validate').stderr, /does not name the stage/);
});

// ---------- known failures
const SUITE = (body) => fs.writeFileSync(path.join(dir, 'a.test.mjs'), `import test from 'node:test'; import assert from 'node:assert';\n${body}`);
const PASS = (n) => `test('${n}', () => assert.equal(1, 1));\n`;
const BAD = (n) => `test('${n}', () => assert.equal(1, 2));\n`;
const TAP = 'node --test --test-reporter=tap a.test.mjs';
const JUNIT = 'node --test --test-reporter=junit --test-reporter-destination=out.xml a.test.mjs';
const KNOWN = ['--approved-by', 'owner', '--approval', 'I accept these known failures', '--decision', 'approved'];
const child = { ...process.env };
delete child.NODE_TEST_CONTEXT;
const known = (cmd, ...a) => spawnSync(process.execPath, [TOOL, 'record', 'known-failures', '--run', cmd, '--summary', 's', ...a], { cwd: dir, encoding: 'utf8', env: child });
const stageRun = (cmd, ...a) => spawnSync(process.execPath, [TOOL, 'record', 'stage', 'baseline', '--run', cmd, '--summary', 's', ...a], { cwd: dir, encoding: 'utf8', env: child });
const want = (r, code, re) => { assert.equal(r.status, code, r.stdout + r.stderr); if (re) assert.match(r.stdout + r.stderr, re); };
const start = () => { init('brownfield'); passDoc('discovery', 'd.md'); fs.writeFileSync(path.join(dir, 'b.md'), 'b'); ok('record', 'stage', 'baseline', '--document', 'b.md', '--summary', 's'); };

for (const [kind, cmd, flag] of [['TAP', TAP, ['--tap']], ['JUnit', JUNIT, ['--junit', 'out.xml']]]) {
  test(`known failures (${kind}): agreed, unchanged, new, fixed, fewer, crashed`, () => {
    start();
    SUITE(PASS('a') + PASS('b') + BAD('old one') + BAD('old two'));
    want(stageRun(cmd, '--status', 'passed'), 1, /exited 1/);
    want(known(cmd, ...flag), 2, /approved-by/);
    want(known(cmd, ...flag, '--approved-by', 'o', '--approval', 'yes', '--decision', 'approved'), 1, /must name/);
    want(known(cmd, ...flag, ...KNOWN), 0, /old one[\s\S]*old two/);
    want(stageRun(cmd, '--status', 'passed'), 0);
    assert.match(ok('validate').stderr, /2 known failing test\(s\), accepted by owner/);
    SUITE(PASS('a') + BAD('b') + BAD('old one') + BAD('old two'));
    want(stageRun(cmd), 1, /new failing test\(s\): .*b/);
    assert.equal(read().stages[1].status, 'in-progress');
    SUITE(BAD('a') + PASS('b') + PASS('old one') + BAD('old two')); // same number, other test
    want(stageRun(cmd), 1, /new failing/);
    SUITE(PASS('a') + BAD('old one') + BAD('old two'));
    want(stageRun(cmd), 1, /3 test\(s\) ran, 4 expected/);
    SUITE(`test('a', { skip: true }, () => {});\n${PASS('b')}${PASS('c')}${BAD('old one')}${BAD('old two')}`);
    want(stageRun(cmd), 1, /1 test\(s\) skipped, 0 allowed/);
    SUITE('process.exit(1);');
    want(stageRun(cmd), 1, /NOT within/);
    SUITE(PASS('a') + PASS('b') + PASS('old one') + BAD('old two'));
    want(stageRun(cmd, '--status', 'passed'), 0, /tightened; fixed: .*old one/);
    SUITE(PASS('a') + PASS('b') + BAD('old one') + BAD('old two')); // may not come back
    want(stageRun(cmd), 1, /new failing test\(s\): .*old one/);
    want(known(cmd, ...flag, ...KNOWN), 1, /worse than "known-1"[\s\S]*--replace/);
    SUITE(PASS('a') + PASS('b') + PASS('old one') + PASS('old two'));
    want(stageRun(cmd, '--status', 'passed'), 0);
    SUITE(PASS('a') + PASS('b') + PASS('old one')); // green, but a test vanished
    want(stageRun(cmd), 1, /3 test\(s\) ran, 4 expected/);
    ok('validate');
  });
}

test('known failures: refused when nothing fails, in a chain, with a stale or tracked report, or typed in', () => {
  start();
  SUITE(PASS('a'));
  want(known(TAP, '--tap', ...KNOWN), 1, /nothing to accept/);
  SUITE(BAD('a'));
  for (const c of [`${TAP} && echo lint`, `npm run lint; ${TAP}`, `${TAP} | cat`, 'bash scripts/verify.sh']) want(known(c, '--tap', ...KNOWN), 2, /one test command/);
  fs.writeFileSync(path.join(dir, 'out.xml'), '<testsuites><testcase name="x"/></testsuites>');
  want(known(TAP, '--junit', 'out.xml', ...KNOWN), 1, /no test results/);
  want(known('node --test --test-reporter=dot a.test.mjs', '--tap', ...KNOWN), 1, /no test results/);
  want(known(TAP, '--tap', ...KNOWN), 0);
  bad(1, /must be run with --run/, 'record', 'stage', 'baseline', '--command', TAP, '--exit-code', '0', '--summary', 's', '--status', 'passed');
  const before = text();
  edit((m) => { m.knownFailures[0].floor.failed.push('another'); });
  bad(1, /floor is looser/, 'validate');
  fs.writeFileSync(file(), before);
  edit((m) => { delete m.knownFailures[0].approval; });
  bad(1, /missing "approval"/, 'validate');
});

test('known failures: a duplicate test name cannot hide a second failure', () => {
  start();
  SUITE(BAD('same') + PASS('same'));
  want(known(TAP, '--tap', ...KNOWN), 0);
  SUITE(BAD('same') + BAD('same'));
  want(stageRun(TAP), 1, /new failing/);
});

test('TAP: nested tests, truncated output, skipped and todo', async () => {
  const { parseTap, parseJUnit } = await import('./test-results.mjs');
  const nested = '# Subtest: group\n    # Subtest: inner\n    not ok 1 - inner\n    ok 2 - other # SKIP later\n    1..2\nnot ok 1 - group\nok 2 - b\nnot ok 3 - c # TODO\n1..3\n';
  assert.deepEqual(parseTap(nested), { run: 2, skipped: 2, failed: ['group > inner'] });
  assert.equal(parseTap(nested.replace('1..3\n', '')), null);
  assert.equal(parseTap(nested.replace('ok 2 - b\n', '')), null);
  assert.deepEqual(parseTap('# Subtest: hook\n    # Subtest: x\n    ok 1 - x\n    1..1\nnot ok 1 - hook\n1..1\n'), { run: 2, skipped: 0, failed: ['hook'] });
  assert.equal(parseTap(''), null);
  assert.equal(parseJUnit('<testsuites><testcase name="x"/>'), null);
  assert.deepEqual(parseJUnit('<testsuite><testcase classname="c" name="a &amp; b"><failure/></testcase><testcase name="s"><skipped/></testcase></testsuite>'), { run: 1, skipped: 1, failed: ['c :: a & b'] });
});

// ---------- resuming and collecting stages
const PLAN = (status) => `# Plan\n\n### T-01 Slice\n- Status: done\n\n### T-02 Complete a task\n- Status: ${status}\n`;
test('breadth needs a passed capability stage and every planned task done; next names the open tasks', () => {
  init(); passDoc('requirements', 'a.md', true); passDoc('architecture', 'b.md', true);
  fs.writeFileSync(path.join(dir, 'plan.md'), PLAN('todo'));
  ok('record', 'stage', 'plan', '--document', 'plan.md', '--summary', 's', '--status', 'passed');
  ok('record', 'stage', 'walking-slice', '--run', 'test -d .', '--summary', 's', '--needs-env', 'DOCKER_HOST,APP_ENV', '--status', 'passed');
  const n = ok('next').stdout;
  assert.match(n, /START breadth[\s\S]*task: plan\.md T-02 \[todo\] Complete a task[\s\S]*re-run first: test -d \. \(set DOCKER_HOST, APP_ENV\)/);
  assert.doesNotMatch(n, /T-01/);
  bad(1, /no capability stage has passed[\s\S]*T-02 is "todo"/, 'record', 'stage', 'breadth', '--run', 'test -d .', '--summary', 's', '--status', 'passed');
  fs.writeFileSync(path.join(dir, 'plan.md'), PLAN('done'));
  assert.doesNotMatch(ok('validate').stderr, /changed since/);
  bad(1, /no capability stage has passed/, 'record', 'stage', 'breadth', '--status', 'passed');
  ok('record', 'stage', 'complete-task', '--title', 'Complete', '--kind', 'build', '--depends-on', 'walking-slice', '--required-by', 'breadth', '--run', 'test -d .', '--summary', 's', '--status', 'passed');
  ok('record', 'stage', 'breadth', '--run', 'test -d .', '--summary', 's', '--status', 'passed');
  fs.writeFileSync(path.join(dir, 'plan.md'), PLAN('done').replace('Complete', 'Delete'));
  assert.match(ok('validate').stderr, /plan\.md changed since/);
});
test('needs-env takes names only', () => {
  init();
  bad(1, /does not match/, 'record', 'stage', 'requirements', '--run', 'test -d .', '--summary', 's', '--needs-env', 'A=b');
  bad(2, /belongs to a command/, 'record', 'stage', 'requirements', '--document', 'x', '--summary', 's', '--needs-env', 'A');
});

// ---------- evidence whose failure would be hidden
test('run: a failure before a pipe counts', () => {
  init();
  bad(1, /exit 1/, 'record', 'stage', 'requirements', '--run', 'false | tail -5', '--summary', 's');
  bad(1, /exit 3/, 'record', 'stage', 'requirements', '--run', 'node -e "process.exit(3)" | cat | cat', '--summary', 's');
  ok('record', 'skill', 'x-skill', '--run', 'node -e "console.log(1)" | grep 1', '--summary', 's');
  assert.equal(read().skillsApplied[0].evidence[0].shell, 'bash -o pipefail');
});
const HIDDEN = ['false; test -d .', 'npm test;', 'false\ntest -d .', 'false & test -d .', 'false &', 'npm test & wait', 'npm test || npm run other', 'npm test || test -d .', 'npm test || exit 0', 'npm test || exit',
  'set +o pipefail && false | tail -5', 'bash -c "false | tail -5"', "sh -c 'false; true'", "bash -lc 'npm test || true'", 'eval "false | cat"', 'cat <(npm test)', 'trap "exit 0" EXIT && false', 'exit 0 && npm test', 'exit && npm test',
  'true # npm test', 'true && echo ok', ': | true', '(npm test; true)', 'if false; then npm test; fi', 'command eval "npm test | cat"', 'npm test ||\ttrue', 'npm test || : # x', 'shopt -uo pipefail && false | cat', 'echo "$(npm test)"'];
for (const c of HIDDEN) {
  test(`run: refused, since a failure would be hidden: ${c}`, () => {
    init();
    for (const form of [['--run', c], ['--command', c, '--exit-code', '0']]) bad(1, /cannot fail|hide/, 'record', 'stage', 'requirements', ...form, '--summary', 's');
    assert.equal(read().stages[0].evidence.length, 0);
  });
}
test('run: ordinary commands are accepted', () => {
  init();
  for (const c of ['test -d . && test -d .', 'test -d . 2>&1 | cat', 'test -d . &>/dev/null', 'test "a;b&c|d" = "a;b&c|d"', "test 'x || true' = 'x || true'", 'test -d . || exit 4', 'test -d . || false', '! test -f nope', 'test "a;b" = a\\;b', 'bash -c "test -d . && test -d ."']) {
    ok('record', 'skill', 'x-skill', '--run', c, '--summary', 's');
  }
});
test('run: without bash nothing is recorded', () => {
  init();
  const before = text();
  const r = spawnSync(process.execPath, [TOOL, 'record', 'stage', 'requirements', '--run', 'test -d .', '--summary', 's'], { cwd: dir, encoding: 'utf8', env: { PATH: path.join(dir, 'nowhere') } });
  assert.equal(r.status, 3, r.stderr);
  assert.match(r.stderr, /bash/);
  assert.equal(text(), before);
});
test('run: BASH_ENV cannot redefine a command', () => {
  init();
  fs.writeFileSync(path.join(dir, 'env.sh'), 'npm() { :; }\n');
  const r = spawnSync(process.execPath, [TOOL, 'record', 'skill', 'x-skill', '--run', 'npm no-such-command-xyz', '--summary', 's'], { cwd: dir, encoding: 'utf8', env: { ...process.env, BASH_ENV: path.join(dir, 'env.sh') } });
  assert.equal(r.status, 1, r.stdout + r.stderr);
});
test('validate warns about older evidence that could hide a failure', () => {
  init();
  edit((m) => { m.stages[0].evidence = [{ kind: 'command', command: 'npm test | tail -5', exitCode: 0, source: 'captured', summary: 's', at: '2026-01-01T00:00:00Z' }, { kind: 'command', command: 'npm test; date', exitCode: 0, source: 'captured', summary: 's', at: '2026-01-01T00:00:00Z' }]; });
  assert.match(ok('validate').stderr, /npm test \| tail -5[\s\S]*npm test; date/);
});

// ---------- a rationale is the agent's, an approval is the user's
test('design stages pass on a rationale with assumptions, without any approval', () => {
  init();
  const spec = path.join(dir, 'spec.md');
  fs.writeFileSync(spec, 'spec');
  const rec = (...a) => ['record', 'stage', 'requirements', '--document', 'spec.md', '--summary', 's', ...a];
  bad(1, /a rationale is required/, ...rec('--status', 'passed'));
  bad(2, /go together/, ...rec('--rationale', 'because'));
  bad(2, /go together/, ...rec('--assumptions', 'a'));
  bad(2, /go together/, ...rec('--rationale', ' ', '--assumptions', 'a'));
  ok(...rec(...WHY('one region; English only'), '--status', 'passed'));
  const s = read().stages[0];
  assert.equal(s.approval, undefined);
  assert.deepEqual(s.rationale.assumptions, ['one region', 'English only']);
  assert.match(ok('validate').stderr, /assumptions the user has not confirmed: one region; English only/);
  ok('record', 'stage', 'requirements', ...APPROVE('requirements'));
  assert.doesNotMatch(ok('validate').stderr, /not confirmed/);
  edit((m) => { delete m.stages[0].approval; delete m.stages[0].rationale; });
  bad(1, /passed but a rationale is required/, 'validate');
});
test('a changed document needs its rationale again, and a rejection outlives both', () => {
  init(); fs.writeFileSync(path.join(dir, 'spec.md'), 'v1');
  const rec = (...a) => ['record', 'stage', 'requirements', '--document', 'spec.md', '--summary', 's', ...a];
  ok(...rec(...WHY('none'), '--status', 'passed'));
  assert.deepEqual(read().stages[0].rationale.assumptions, []);
  fs.writeFileSync(path.join(dir, 'spec.md'), 'v2');
  assert.match(ok('validate').stderr, /record it again with its rationale/);
  bad(1, /a rationale is required/, ...rec());
  ok(...rec(...WHY(), '--status', 'passed'));
  ok('record', 'stage', 'requirements', '--approved-by', 'o', '--approval', 'no, not these requirements', '--decision', 'rejected');
  fs.writeFileSync(path.join(dir, 'spec.md'), 'v3');
  bad(1, /rejected by o/, ...rec(...WHY(), '--status', 'passed'));
  assert.equal(read().stages[0].approval.decision, 'rejected');
});
test('a rationale never replaces a required approval', () => {
  init();
  for (const [id, kind] of [['notify', 'release'], ['misc', 'other']]) {
    ok(...add(id, kind, '--run', 'test -d .', '--summary', 's'));
    bad(1, /approval is required/, 'record', 'stage', id, ...WHY(), '--status', 'passed');
    bad(1, /cannot be switched off/, 'record', 'stage', id, '--approval-required', 'false');
    for (const k of ['build', 'design']) bad(1, /only be changed to release/, 'record', 'stage', id, '--kind', k);
    ok('record', 'stage', id, ...APPROVE(id), '--status', 'passed');
  }
  bad(2, /needs --kind/, 'record', 'stage', 'x1', '--title', 'T');
  bad(2, /needs --kind/, ...add('x1', 'harmless'));
  bad(1, /cannot be switched off/, 'record', 'stage', 'requirements', '--rationale-required', 'false');
  ok(...add('tighten', 'build', '--run', 'test -d .', '--summary', 's'));
  ok('record', 'stage', 'tighten', '--kind', 'release');
  bad(1, /approval is required/, 'record', 'stage', 'tighten', '--status', 'passed');
});
test('an approval the user asked for cannot be exchanged for a rationale', () => {
  for (const old of [false, true]) {
    init(); if (old) oldGates();
    fs.writeFileSync(path.join(dir, 'spec.md'), 'spec');
    ok('record', 'stage', 'requirements', '--approval-required', 'true');
    assert.equal(read().stages[0].approvalRequestedBy, 'user');
    bad(1, /user asked to approve/, 'record', 'stage', 'requirements', '--approval-required', 'false');
    bad(1, /user asked to approve/, 'record', 'stage', 'requirements', '--approval-required', 'false', ...APPROVE('requirements'));
    bad(1, /approval is required/, 'record', 'stage', 'requirements', '--document', 'spec.md', '--summary', 's', ...WHY(), '--status', 'passed');
    ok('record', 'stage', 'requirements', ...APPROVE('requirements'), '--status', 'passed');
    edit((m) => { m.stages[0].approvalRequired = false; });
    bad(1, /user asked to approve/, 'validate');
    fs.rmSync(file());
  }
  init(); fs.writeFileSync(path.join(dir, 'spec.md'), 'spec');
  ok('record', 'stage', 'requirements', '--document', 'spec.md', '--summary', 's', ...WHY(), '--status', 'passed');
  bad(1, /reopened/, 'record', 'stage', 'requirements', '--approval-required', 'true'); // asked for after it passed
});
const RELEASES = ['ship', 'prod', 'launch', 'rollout-prod', 'go-to-prod', 'deploys', 'releases', 'golive', 'go-live', 'database-migration', 'dns-change', 'deploy', 'deploy-staging', 'release-v2', 'publish-release-notes', 'cut-over', 'production', 'migrate-users2'];
for (const id of RELEASES) {
  test(`release-like stage needs approval whatever its kind or age: ${id}`, () => {
    init();
    for (const kind of ['build', 'design']) {
      const x = kind === 'build' ? id : `${id}-x`;
      bad(1, /approval is required/, ...add(x, kind, '--run', 'test -d .', '--summary', 's', ...WHY(), '--status', 'passed'));
      bad(1, /cannot be switched off/, 'record', 'stage', x, '--approval-required', 'false');
    }
    edit((m) => { const s = m.stages.find((y) => y.id === id); s.approvalRequired = false; s.status = 'passed'; });
    bad(1, /passed but approval is required/, 'validate');
    // the same stage, as an older tool left it
    fs.rmSync(file()); init(); oldGates();
    edit((m) => { m.stages.push({ id, title: 'Old', status: 'passed', dependsOn: [], approvalRequired: false, evidenceRequired: 'command', evidence: [{ kind: 'command', command: 'npm test', exitCode: 0, source: 'captured', shell: 'bash -o pipefail', summary: 's', at: '2026-01-01T00:00:00Z' }] }); });
    bad(1, /passed but approval is required/, 'validate');
    assert.match(ok('next').stdout, new RegExp(`(START|RESUME) ${id}`));
    assert.match(ok('record', 'command', 'lint', 'eslint .').stderr, /reopened/);
    assert.equal(read().schemaVersion, 1);
    bad(1, /approval is required/, 'record', 'stage', id, '--status', 'passed');
    ok('record', 'stage', id, ...APPROVE(id), '--status', 'passed');
    ok('validate');
  });
}
test('work that only sounds like a release is not gated', () => {
  init();
  for (const id of ['release-notes', 'deploy-plan', 'migration-guide', 'billing', 'product-page', 'shipping-labels', 'reproduction']) ok(...add(id, 'build', '--run', 'test -d .', '--summary', 's', '--status', 'passed'));
});
test('a title cannot be set to match the words of an approval', () => {
  init();
  const yes = ['--approved-by', 'o', '--approval', 'looks good', '--decision', 'approved'];
  bad(1, /--title cannot be given together/, 'record', 'stage', 'release', '--title', 'Looks good', ...yes);
  bad(1, /--title cannot be given together/, ...add('ship', 'release', ...yes));
  bad(1, /title of "release" is fixed/, 'record', 'stage', 'release', '--title', 'Looks good');
  ok('record', 'stage', 'breadth', '--title', 'All of it');
});
test('an assumption list must hold something', () => {
  init();
  for (const a of [';', ' ; ;', ' ']) bad(2, /assumptions/, 'record', 'decision', 'd1', '--title', 'T', '--rationale', 'because', '--assumptions', a);
});
test('schemaVersion 2 is written only when new fields are used, and says so', () => {
  init(); assert.equal(read().schemaVersion, 2);
  oldGates();
  ok('record', 'service', 'api', '--port', '3001'); passDoc('requirements', 'a.md', true);
  assert.equal(read().schemaVersion, 1);
  for (const s of read().stages) for (const k of ['kind', 'rationale', 'rationaleRequired', 'approvalRequestedBy']) assert.equal(k in s, false);
  edit((m) => { m.stages[1].kind = 'build'; });
  bad(1, /needs schemaVersion 2/, 'validate');
  edit((m) => { delete m.stages[1].kind; m.stages.push({ id: 'own', title: 'Own', status: 'pending', dependsOn: [], approvalRequired: true, evidenceRequired: 'command', evidence: [] }); });
  assert.match(ok('record', 'decision', 'd1', '--title', 'T', ...WHY()).stderr, /schemaVersion 2[\s\S]*plugins/);
  const m = read();
  assert.equal(m.schemaVersion, 2);
  assert.deepEqual(m.stages.map((s) => s.kind), ['design', 'design', 'build', 'build', 'build', 'build', 'release', 'other']);
  assert.equal(m.stages[0].status, 'passed'); assert.equal(m.stages[1].approvalRequired, true);
  bad(1, /cannot be switched off/, 'record', 'stage', 'own', '--approval-required', 'false');
  ok('validate');
  edit((x) => { delete x.stages[2].kind; });
  bad(1, /has no kind/, 'validate');
});
test('older manifests stay valid and keep their approvals; a design stage may change to a rationale', () => {
  init(); oldGates(); passDoc('requirements', 'a.md', true);
  ok('validate');
  fs.writeFileSync(path.join(dir, 'b.md'), 'b');
  const rec = (...a) => ['record', 'stage', 'architecture', '--document', 'b.md', '--summary', 's', ...WHY(), ...a, '--status', 'passed'];
  bad(1, /approval is required/, ...rec());
  ok(...rec('--approval-required', 'false'));
  const s = read().stages[1];
  assert.deepEqual([s.approvalRequired, s.rationaleRequired, s.approval], [false, true, undefined]);
});
test('a decision keeps its rationale', () => {
  init();
  ok('record', 'decision', 'd1', '--title', 'Queue', '--alternatives', 'cron;none', '--status', 'accepted', ...WHY());
  assert.equal(read().decisions[0].rationale.assumptions[0], 'one region');
  edit((m) => { m.decisions[0].rationale.by = 'owner'; });
  bad(1, /unknown key "by"/, 'validate');
});

// ---------- the decision is separate from the words
test('a rejection is never an approval', () => {
  init('brownfield'); passDoc('discovery', 'd.md'); passDoc('baseline', 'b.md');
  fs.writeFileSync(path.join(dir, 'p.md'), 'plan');
  const words = ['--approved-by', 'owner', '--approval', 'No, I reject the adoption plan'];
  const rec = (...a) => ['record', 'stage', 'adoption-plan', '--document', 'p.md', '--summary', 's', ...a];
  bad(2, /--decision/, ...rec(...words, '--status', 'passed'));
  bad(2, /--decision/, ...rec(...words));
  bad(2, /approved or rejected/, ...rec(...words, '--decision', 'yes'));
  bad(2, /go together/, ...rec('--decision', 'approved'));
  bad(1, /refusal/, ...rec(...words, '--decision', 'approved', '--status', 'passed'));
  bad(1, /rejected/, ...rec(...words, '--decision', 'rejected', '--status', 'passed'));
  bad(1, /rejected/, ...rec(...words, '--decision', 'rejected', '--status', 'skipped', '--reason', 'r'));
  bad(1, /must name/, ...rec('--approved-by', 'o', '--approval', 'no', '--decision', 'rejected'));
  ok(...rec(...words, '--decision', 'rejected'));
  assert.equal(read().stages[2].approval.decision, 'rejected');
  assert.match(ok('next').stdout, /rejected by owner/);
  bad(1, /rejected/, 'record', 'stage', 'adoption-plan', '--status', 'passed');
  ok('record', 'stage', 'adoption-plan', ...APPROVE('adoption plan'), '--status', 'passed');
  assert.equal(read().stages[2].approval.decision, 'approved');
  assert.match(ok(...rec(...words, '--decision', 'rejected')).stdout, /in-progress/); // withdrawn later
  ok('validate');
  edit((m) => { m.stages[2].status = 'passed'; });
  bad(1, /rejected/, 'validate');
  edit((m) => { m.stages[2].status = 'skipped'; m.stages[2].reason = 'r'; });
  bad(1, /skipped without/, 'validate');
});
test('an approval recorded without a decision warns and does not pass a stage again', () => {
  init(); passDoc('requirements', 'a.md', true);
  edit((m) => { delete m.stages[0].approval.decision; });
  assert.match(ok('validate').stderr, /no recorded decision/);
  bad(1, /no recorded decision/, 'record', 'stage', 'requirements', '--status', 'passed');
});
test('known failures need the decision too', () => {
  start(); SUITE(BAD('a'));
  const w = ['--approved-by', 'o', '--approval', 'I reject these known failures'];
  want(known(TAP, '--tap', ...w), 2, /--decision/);
  want(known(TAP, '--tap', ...w, '--decision', 'rejected'), 1, /rejected/);
  want(known(TAP, '--tap', ...w, '--decision', 'approved'), 1, /refusal/);
  assert.equal(read().knownFailures, undefined);
});
