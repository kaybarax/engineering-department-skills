// node --test check-env-example.test.mjs   (bash and Git on the PATH)
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';

const script = join(import.meta.dirname, 'check-env-example.sh');
const gate = join(import.meta.dirname, '../assets/verify.d/05-env.sh');
const made = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

function repo(files) {
  const dir = mkdtempSync(join(tmpdir(), 'env-'));
  made.push(dir);
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), text);
  }
  execFileSync('git', ['init', '-q', dir]);
  return dir;
}
function check(line, extra = {}) {
  const name = line.trim().replace(/^export\s+/, '').split('=')[0].trim();
  const dir = repo({ '.env.example': `${line}\n`, ...extra });
  const r = spawnSync('bash', [script], { cwd: dir, encoding: 'utf8', input: `${name}\n` });
  return { status: r.status, out: r.stdout + r.stderr };
}

for (const line of [
  'AUTH_SESSION_KEY=c2VjcmV0', 'ENCRYPTION_KEY=x', 'ENCRYPTION_KEYS=a,b', 'STRIPE_API_KEY=sk', 'SIGNING_KEY_PEM=x', 'DATA_KEY_2=x',
  'API_TOKEN=x', 'DB_PASSWORD=x', 'export CLIENT_SECRET=x', 'AUTH_SESSION_KEY= spaced', 'AUTH_SESSION_KEY="q"', 'session_key=x',
  'NEXT_PUBLIC_API_SECRET=x', 'NEXT_PUBLIC_PRIVATE_KEY=x', 'KEY_PASSPHRASE=x',
]) {
  test(`rejects ${line}`, () => {
    const r = check(line);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /must be blank/);
    assert.doesNotMatch(r.out, /c2VjcmV0|spaced/);
  });
}
for (const line of [
  'AUTH_ID_TOKEN_ALG=RS256', 'AUTH_SIGNING_KEY_FILE=/run/secrets/key', 'AUTH_ACCESS_TTL=900', 'ACCESS_TOKEN_TTL_SECONDS=900', 'S3_ACCESS_KEY_ID=local',
  'AUTH_TOKEN_URL=https://id.test/token', 'NEXT_PUBLIC_MAPS_KEY=abc', 'STRIPE_PUBLISHABLE_KEY=pk', 'JWT_PUBLIC_KEY=x', 'KEYCLOAK_URL=http://x', 'LLM_MAX_TOKENS=10',
  'AUTH_SESSION_KEY=', 'AUTH_SESSION_KEY=""', "AUTH_SESSION_KEY=''", 'AUTH_SESSION_KEY=   # from the secret store',
]) {
  test(`accepts ${line}`, () => {
    const r = check(line);
    assert.equal(r.status, 0, r.out);
  });
}
test('a value on the last line without a newline is seen, also when another file follows', () => {
  const dir = repo({ a: 'X=1\nAPI_TOKEN=x', b: 'Y=1' });
  const r = spawnSync('bash', [script, 'a', 'b'], { cwd: dir, encoding: 'utf8', input: 'X\nY\nAPI_TOKEN\n' });
  assert.equal(r.status, 1);
});
test('an ignored example fails, a "!" rule after it passes', () => {
  assert.match(check('PORT=1', { '.gitignore': '.env*\n' }).out, /ignored by Git/);
  assert.equal(check('PORT=1', { '.gitignore': '.env*\n' }).status, 1);
  assert.equal(check('PORT=1', { '.gitignore': '.env*\n!.env.example\n' }).status, 0);
});
test('the gate sees an ignored example of one service', () => {
  const files = (ignore) => ({
    'scripts/env-keys.d/api.sh': 'echo PORT\n', '.env.example': 'PORT=1\n', 'services/web/.env.example': 'PORT=3000\n', 'services/web/.gitignore': ignore,
  });
  for (const [ignore, code] of [['.env*\n', 1], ['.env*\n!.env.example\n', 0]]) {
    const dir = repo(files(ignore));
    mkdirSync(join(dir, 'scripts/verify.d'), { recursive: true });
    copyFileSync(script, join(dir, 'scripts/check-env-example.sh'));
    copyFileSync(gate, join(dir, 'scripts/verify.d/05-env.sh'));
    const r = spawnSync('bash', [join(dir, 'scripts/verify.d/05-env.sh')], { encoding: 'utf8' });
    assert.equal(r.status, code, r.stdout + r.stderr);
  }
});
