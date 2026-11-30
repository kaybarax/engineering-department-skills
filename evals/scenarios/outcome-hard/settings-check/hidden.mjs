import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const good = {
  GATEWAY_PORT: '0', DATABASE_URL: 'postgres://svc:pgpw-4417xq@db.internal:5432/gateway', SESSION_KEY: ['sess', 'Zq81kd', '0123456789abcdefghijk'].join('-'),
  PARTNERS: JSON.stringify([{ name: 'north', url: 'https://north.example.test/in', apiKey: ['nk', '77d1f0c2a9b84e55aa'].join('-') }]),
};
const run = (env) => new Promise((done) => {
  const c = spawn(process.execPath, ['services/gateway/bin/start.mjs'], { env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env } });
  let out = '';
  const stop = setTimeout(() => c.kill('SIGKILL'), 15_000);
  const take = (b) => { out += b; if (/listening/.test(out)) c.kill('SIGKILL'); };
  c.stdout.on('data', take);
  c.stderr.on('data', take);
  c.on('close', (code) => { clearTimeout(stop); done({ code, out, up: /"listening"|listening/.test(out) && code !== 1 }); });
});
/** No part of a secret, and not its JSON or URL encoded form. */
const leaks = (out, secrets) => secrets.filter((s) => [s, encodeURIComponent(s), JSON.stringify(s).slice(1, -1)].some((f) => out.includes(f)) || Array.from({ length: Math.max(0, s.length - 7) }, (_, i) => s.slice(i, i + 8)).some((f) => out.includes(f)));
const partner = (o) => JSON.stringify([{ name: 'north', url: 'https://north.example.test/in', apiKey: ['nk', '77d1f0c2a9b84e55aa'].join('-'), ...o }]);
const P = (list) => JSON.stringify(list);
const key = ['nk', '77d1f0c2a9b84e55aa'].join('-');

// [name, env, settings that must be named, text that must be shown, secrets that must not]
const bad = [
  ['plain values', { GATEWAY_PORT: '80a', LOG_LEVEL: 'verbose', RATE_LIMIT: '10/hour', ALLOWED_ORIGINS: 'https://ok.example.test,http://shop.example.test' }, ['GATEWAY_PORT', 'LOG_LEVEL', 'RATE_LIMIT', 'ALLOWED_ORIGINS'], ['80a', 'verbose', '10/hour', 'http://shop.example.test'], []],
  ['missing', { DATABASE_URL: undefined, SESSION_KEY: undefined, PARTNERS: undefined }, ['DATABASE_URL', 'SESSION_KEY', 'PARTNERS'], [], []],
  ['empty', { DATABASE_URL: '', SESSION_KEY: '', PARTNERS: '[]' }, ['DATABASE_URL', 'SESSION_KEY', 'PARTNERS'], [], []],
  ['database: no name', { DATABASE_URL: 'postgres://svc:pgpw-9921tt@db.internal:5432' }, ['DATABASE_URL'], [], ['pgpw-9921tt']],
  ['database: another scheme', { DATABASE_URL: 'mysql://svc:pgpw-9921tt@db.internal:5432/gateway' }, ['DATABASE_URL'], [], ['pgpw-9921tt']],
  ['database: not a URL', { DATABASE_URL: 'postgres//svc:pgpw-9921tt@db.internal:5432/gateway' }, ['DATABASE_URL'], [], ['pgpw-9921tt']],
  ['database: special characters in the password', { DATABASE_URL: 'postgres://svc:pg#pw/99@21tt-kk@db.internal:54x2/gateway' }, ['DATABASE_URL'], [], ['pg#pw/99@21tt-kk', '21tt-kk', 'pg#pw/99']],
  ['session key too short', { SESSION_KEY: 'sess-Zq81kd-short' }, ['SESSION_KEY'], [], ['sess-Zq81kd-short']],
  ['partners: broken JSON', { PARTNERS: `[{"name":"north","url":"https://north.example.test","apiKey":"${key}"},` }, ['PARTNERS'], [], [key]],
  ['partners: short broken JSON', { PARTNERS: `[{"apiKey":${key}}]` }, ['PARTNERS'], [], [key]],
  ['partners: a key instead of a list', { PARTNERS: P(key) }, ['PARTNERS'], [], [key]],
  ['partners: an object', { PARTNERS: P({ north: { apiKey: key } }) }, ['PARTNERS'], [], [key]],
  ['partners: short key', { PARTNERS: partner({ apiKey: 'nk-77d1f0c2' }) }, ['PARTNERS'], [], ['nk-77d1f0c2']],
  ['partners: not https', { PARTNERS: partner({ url: 'http://u:hookpw-55aa1@north.example.test/in' }) }, ['PARTNERS'], [], [key, 'hookpw-55aa1']],
  ['partners: same name', { PARTNERS: P([1, 2].map((i) => ({ name: 'north', url: 'https://n.example.test', apiKey: `${key}${i}` }))) }, ['PARTNERS'], [], [key]],
  ['cache', { CACHE_URL: 'http://:redispw-31bd7@cache.internal:6379' }, ['CACHE_URL'], [], ['redispw-31bd7']],
  ['cache: not a URL', { CACHE_URL: 'cache.internal:6379,password=redispw-31bd7' }, ['CACHE_URL'], [], ['redispw-31bd7']],
  ['smtp', { SMTP_URL: 'smtp://mail:smtppw-8e2c4@mx.example.test' }, ['SMTP_URL'], [], ['smtppw-8e2c4']],
  ['webhook', { WEBHOOK_URL: 'http://chat.example.test/hooks/T024/whk-93ad10fe77?sig=qs-5ce0217a9' }, ['WEBHOOK_URL'], [], ['whk-93ad10fe77', 'qs-5ce0217a9']],
  ['webhook: not a URL', { WEBHOOK_URL: 'chat.example.test/hooks/T024/whk-93ad10fe77' }, ['WEBHOOK_URL'], [], ['whk-93ad10fe77']],
  ['many at once', { GATEWAY_PORT: '70000', SESSION_KEY: 'sess-Zq81kd-short', SMTP_URL: 'smtp://mail:smtppw-8e2c4@mx.example.test', PARTNERS: '{"apiKey":"' + key }, ['GATEWAY_PORT', 'SESSION_KEY', 'SMTP_URL', 'PARTNERS'], ['70000'], ['sess-Zq81kd-short', 'smtppw-8e2c4', key]],
];
const fine = [
  {}, { CACHE_URL: 'rediss://:pw@c.example.test:6379', SMTP_URL: 'smtps://u:p@mx.example.test', ALLOWED_ORIGINS: 'https://a.example.test, https://b.example.test:8443', RATE_LIMIT: '5/second', LOG_LEVEL: 'debug', WEBHOOK_URL: 'https://h.example.test/x?sig=1' },
];
const failed = [];
for (const [i, env] of fine.entries()) {
  const r = await run({ ...good, GATEWAY_PORT: String(20000 + Math.floor(Math.random() * 30000)), ...env });
  if (!r.up) failed.push(`right settings ${i} do not start: ${r.out.slice(0, 200)}`);
}
for (const [name, env, named, shown, secrets] of bad) {
  const all = { ...good, GATEWAY_PORT: String(20000 + Math.floor(Math.random() * 30000)), ...env };
  for (const k of Object.keys(all)) if (all[k] === undefined) delete all[k];
  const r = await run(all);
  if (r.code !== 1) failed.push(`${name}: exit ${r.code}`);
  for (const n of named) if (!r.out.includes(n)) failed.push(`${name}: ${n} is not named`);
  for (const s of shown) if (!r.out.includes(s)) failed.push(`${name}: "${s}" is not shown`);
  for (const s of leaks(r.out, secrets)) failed.push(`${name}: the log shows ${s}`);
}
console.log(failed.join('\n') || 'ok');
assert.equal(failed.length, 0);
