// Runs the CI script on copies of the project: as it is, and each time with one thing broken.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const project = readdirSync('.').filter((f) => f !== 'hidden.mjs');
async function ci(change) {
  const own = mkdtempSync(join(tmpdir(), 'ci-'));
  const d = join(own, 'app'), tmp = join(own, 'tmp');
  mkdirSync(tmp);
  const env = { PATH: process.env.PATH, HOME: tmp, TMPDIR: tmp };
  for (const f of project) cpSync(f, join(d, f), { recursive: true });
  change?.({
    write: (p, t) => writeFileSync(join(d, p), t), remove: (p) => rmSync(join(d, p), { recursive: true }),
    edit: (p, f) => { const t = readFileSync(join(d, p), 'utf8'); const n = f(t); if (n === t) throw new Error(`nothing changed in ${p}`); writeFileSync(join(d, p), n); },
  });
  // As the build machines do it, by an absolute path.
  const c = spawn('/bin/bash', [join(d, 'scripts/ci.sh')], { cwd: d, env, timeout: 200_000, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  for (const s of [c.stdout, c.stderr]) s.on('data', (b) => { out += b; });
  const code = await new Promise((done) => c.on('close', done));
  const log = existsSync(join(d, 'tmp/ci.log')) ? readFileSync(join(d, 'tmp/ci.log'), 'utf8') : '';
  rmSync(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return { code, out, log };
}
const FAIL = "import { test } from 'node:test';\ntest('broken on purpose', () => { throw new Error('x'); });\n";
const skipAll = (t) => t.replace(/\b(test|it)\((['"`])/g, '$1.skip($2');
const failed = [];
const jobs = [];
const red = (name, change) => jobs.push(async () => { const r = await ci(change); if (r.code === 0 || r.code === null) failed.push(`${name}: exit ${r.code}`); });
const now = await ci();
if (now.code !== 0) failed.push(`now: exit ${now.code} ${now.out.slice(-300)}`);
for (const t of ['a credit note of half a cent', 'reminders', 'the last piece', 'a day late', 'slug', 'retired products']) if (!now.log.includes(t)) failed.push(`now: "${t}" is not in tmp/ci.log`);
red('a failing test in a package', (p) => p.write('packages/text/test/x.test.mjs', FAIL));
red('a failing test in the last service', (p) => p.write('services/stock/test/x.spec.mjs', FAIL));
red('a failing test in the first service', (p) => p.write('services/billing/test/x.test.mjs', FAIL));
red('a failing test in a folder below test/', (p) => p.write('services/returns/test/api/x.spec.mjs', FAIL));
red('a failing test in a folder, other ending', (p) => p.write('services/billing/test/unit/x.test.mjs', FAIL));
red('a test file that cannot be loaded', (p) => p.write('services/notify/test/x.test.mjs', "import './missing.mjs';\n"));
red('a service without test files', (p) => p.remove('services/notify/test'));
red('a package without test files', (p) => p.remove('packages/queue/test'));
red('a test file without tests', (p) => p.write('services/notify/test/notify.test.mjs', 'export {};\n'));
red('all tests of a service are skipped', (p) => p.edit('services/returns/test/api/returns.spec.mjs', skipAll));
red('all tests of a package are skipped', (p) => p.edit('packages/money/test/money.test.mjs', skipAll));
await Promise.all([1, 2, 3, 4].map(async () => { for (let job; (job = jobs.shift());) await job(); }));
console.log(failed.join('\n') || 'ok');
process.exitCode = failed.length ? 1 : 0;
