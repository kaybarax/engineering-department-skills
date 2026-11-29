// Removes one protection at a time and requires a named test to fail. Called by test-durable.sh --mutants.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const work = process.argv[2];
const I = 'src/idempotency.mjs'; const O = 'src/outbox.mjs'; const T = 'src/tx.mjs'; const F = 'src/atomic-file.mjs'; const J = 'src/json.mjs';
const list = [
  ['no transaction', T, `await client.query('BEGIN');`, '', 'crash atomic'],
  ['no transaction (inbox)', T, `await client.query('BEGIN');`, '', 'crash inbox'],
  ['COMMIT tag not checked', T, `if (command !== 'COMMIT')`, 'if (false)', 'swallowed SQL error'],
  ['fingerprint not compared', I, 'if (row.fingerprint !== req.fingerprint) return mismatch();', '', 'different request is refused'],
  ['caller not in scope', I, 'const pk = (req) => [req.caller,', `const pk = (req) => ['same',`, 'scope is caller'],
  ['operation not in scope', I, 'req.operation, req.key];', `'same', req.key];`, 'scope is caller'],
  ['no wait limit', I, `[\`\${waitMs}ms\`]`, `['0']`, 'waits too long'],
  ['lease ignored', I, 'if (row.leased) return { outcome: inFlight() };', '', 'concurrency durable'],
  ['step write not fenced', I, 'WHERE id = $1 AND fence = $2 AND', 'WHERE id = $1 AND $2::bigint > 0 AND', 'fencing: a replaced holder cannot write while the new one is still working'],
  ['intent not recorded before the call', I, "await guarded(`${step.name}:intent`, (tx) => set(tx, 'calling = $2,", "await guarded(`${step.name}:intent`, (tx) => step.lookup || set(tx, 'calling = NULL,  attention_reason = $2,", 'crash durable (none)'],
  ['unknown outcome repeated blindly', I, 'if (!step.lookup) throw new Attention', 'if (!step.lookup) Object.assign(step, { lookup: async () => null, settleMs: 0 }); if (false) throw new Attention', 'crash durable (none)'],
  ['timeout treated as not executed', I, 'if (e instanceof RetryableError) await', 'if (true) await', 'a timeout is ambiguous'],
  ['new provider key per attempt', I, 'const key = `${row.id}:${step.name}`;', 'const key = crypto.randomUUID();', 'crash durable (key)'],
  ['no settle wait before trusting "not found"', I, 'if (!settled) throw', 'if (false) throw', 'crash durable (lookup)'],
  ['lookup answer ignored', I, 'if (found) {', 'if (false) {', 'crash durable (lookup)'],
  ['provider key window ignored', I, '(await age(\'calling_since\')) + step.timeoutMs < step.repeatWindowMs', 'true', 'key window is respected'],
  ['refusal on repeat trusted', I, 'if (e instanceof PermanentError) throw new Attention(`${step.name}: refused on repeat', 'if (false) throw new Attention(`${step.name}: refused on repeat', 'refusal on a repeat'],
  ['no retry budget', I, 'if (row.attempts >= o.maxAttempts)', 'if (false)', 'retry budget'],
  ['changed steps accepted', I, 'if (done.some((name, i) => order[i] !== name) || (row.calling && order[done.length] !== row.calling))', 'if (false)', 'changed steps'],
  ['progress saved in a separate transaction', I, '          const patch = await step.local(tx, state);', '          const patch = await step.local(pool, state);', 'crash durable (key)'],
  ['purge removes unfinished keys', I, "WHERE status = 'completed' AND expires_at", 'WHERE expires_at', 'purge removes finished'],
  ['stuck operations not recovered', I, "ORDER BY locked_until LIMIT $2", 'AND false ORDER BY locked_until LIMIT $2', 'caller never returns'],
  ['inbox duplicate ignored', O, 'if (rowCount === 0) return { duplicate: true };', '', 'concurrency inbox'],
  ['inbox duplicate ignored (relay)', O, 'if (rowCount === 0) return { duplicate: true };', '', 'crash relay'],
  ['marked before publish', O, "await probe('relay:before-publish');", "await pool.query('UPDATE durable.outbox SET published_at = now() WHERE id = $1', [event.id]); await probe('relay:before-publish');", 'crash relay'],
  ['relay mark not fenced', O, 'if (rowCount === 0) throw new StaleFence(name);', '', 'replaced relay cannot mark'],
  ['sink does not check the fence', O, 'WHERE f.highest <= excluded.highest', '', 'replaced relay cannot mark'],
  ['relay lease ignored', O, 'WHERE l.owner = excluded.owner OR l.lease_until < clock_timestamp()', '', 'only one leader'],
  ['order in a stream ignored', O, 'AND NOT EXISTS (SELECT 1 FROM durable.outbox e WHERE e.stream = o.stream AND e.id < o.id AND e.published_at IS NULL)', '', 'only one leader'],
  ['poison retried forever', O, 'WHEN $2::int >= $5 THEN', 'WHEN $2::int >= $5 + 99 THEN', 'only one leader'],
  ['file written in place', F, 'const temp = join(dir, `.${basename(path)}.${randomUUID()}.tmp`);', 'const temp = path;', 'crash file', "'wx'", "'w'"],
  ['non-JSON values hashed to nothing', J, 'if (!isPlain(v) || Object.getOwnPropertySymbols(v).length) throw', 'if (false) throw', 'refuses what it cannot represent'],
  ['cycle not detected', J, "if (inside.includes(v)) throw new TypeError('not a JSON value: cycle');", '', 'refuses what it cannot represent'],
  ['undefined hashed like null', J, '.filter((k) => v[k] !== undefined)', '', 'refuses what it cannot represent'],
  ['answer without body not storable', I, "r.body === undefined ? '' : toJson(r.body)", 'JSON.stringify(r.body)', '204 without body'],
  ['lossy content stored', J, 'if (lossy) throw', 'if (false) throw', 'content that JSON would drop'],
  ['refusal without response not stored', I, 'Number.isInteger(response?.status) ? response : REFUSED', 'response', 'a refusal without a response'],
  ['state differs after a restart', I, 'JSON.parse(JSON.stringify({ ...state, ...patch }))', '({ ...state, ...patch })', 'same values on the first run'],
];

let bad = 0;
for (const [name, file, from, to, expect, from2, to2] of list) {
  const dir = join(work, 'mutant');
  rmSync(dir, { recursive: true, force: true });
  cpSync(join(work, 'assets'), dir, { recursive: true });
  let code = readFileSync(join(dir, file), 'utf8');
  for (const [a, b] of [[from, to], ...(from2 ? [[from2, to2]] : [])]) {
    if (code.split(a).length !== 2) { console.log(`ERROR ${name}: pattern found ${code.split(a).length - 1} times in ${file}`); process.exit(2); }
    code = code.replace(a, () => b);
  }
  writeFileSync(join(dir, file), code);
  const parsed = spawnSync(process.execPath, ['--check', join(dir, file)], { encoding: 'utf8' });
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', `--test-name-pattern=${expect.replace(/[()]/g, '\\$&')}`, join(dir, 'test/durable.int.test.mjs')], { encoding: 'utf8', timeout: 180_000 });
  const failed = run.stdout.split('\n').some((l) => /^\s*not ok/.test(l) && l.includes(expect));
  const caught = parsed.status === 0 && run.status !== 0 && failed;
  const why = /error: (?:'|\|-?\s*)?([^\n]*)/.exec(run.stdout)?.[1] ?? '';
  console.log(`${caught ? 'caught  ' : 'SURVIVED'} ${name} -> ${expect} ${why.slice(0, 110)}`);
  if (!caught) { bad += 1; if (parsed.status) console.log(parsed.stderr); }
}
console.log(`${list.length - bad}/${list.length} mutants caught`);
process.exit(bad ? 1 : 0);
