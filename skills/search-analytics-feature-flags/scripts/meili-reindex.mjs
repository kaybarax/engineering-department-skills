#!/usr/bin/env node
// Zero-downtime rebuild: fill <index>_next, check it, swap. The old data stays in <index>_next for rollback (run --swap-back).
// Env: SEARCH_HOST SEARCH_ADMIN_KEY   Usage: meili-reindex.mjs --index items --settings settings.json --input docs.ndjson [--expect N] [--dry-run] [--probe "words"] | --index items --swap-back
import { createReadStream, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
const { values: a } = parseArgs({ options: { index: { type: 'string' }, settings: { type: 'string' }, input: { type: 'string' }, expect: { type: 'string' }, probe: { type: 'string' }, 'dry-run': { type: 'boolean' }, 'swap-back': { type: 'boolean' } } });
const { SEARCH_HOST: host, SEARCH_ADMIN_KEY: key } = process.env;
if (!host || !key || !/^[a-z0-9_-]+$/.test(a.index ?? '')) { console.error('need SEARCH_HOST, SEARCH_ADMIN_KEY, --index'); process.exit(2); }
const api = async (method, path, body, type = 'application/json') => {
  const r = await fetch(host.replace(/\/$/, '') + path, { method, headers: { authorization: `Bearer ${key}`, ...(body !== undefined && { 'content-type': type }) }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  if (r.status === 404 && method === 'GET') return null;
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
};
const done = async (t, tolerate = []) => {
  for (let i = 0; i < 1200; i++) {
    const s = await api('GET', `/tasks/${t.taskUid}`);
    if (s.status === 'succeeded') return;
    if (s.status === 'failed' || s.status === 'canceled') { if (tolerate.includes(s.error?.code)) return; throw new Error(`task ${t.taskUid}: ${s.error?.message}`); }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`task ${t.taskUid}: timeout`);
};
const next = `${a.index}_next`;
const swap = async () => done(await api('POST', '/swap-indexes', [{ indexes: [a.index, next] }]));
if (a['swap-back']) { if (!(await api('GET', `/indexes/${next}`))) throw new Error(`${next} does not exist`); await swap(); console.log(`swapped ${a.index} and ${next}`); process.exit(0); }

const settings = JSON.parse(readFileSync(a.settings, 'utf8'));
if (!settings.filterableAttributes?.some((f) => f === 'tenantId')) throw new Error('settings.filterableAttributes must include tenantId');
let total = 0;
const ids = new Set();
const batches = async function* () {
  let buf = [];
  for await (const line of createInterface({ input: createReadStream(a.input) })) {
    if (!line.trim()) continue;
    const d = JSON.parse(line);
    if (d.id === undefined || typeof d.tenantId !== 'string' || !d.tenantId) throw new Error(`document ${total + 1} lacks id or tenantId`);
    if (ids.has(String(d.id))) throw new Error(`duplicate id in input at document ${total + 1}`);
    ids.add(String(d.id)); total++;
    buf.push(JSON.stringify(d));
    if (buf.length === 1000) { yield buf; buf = []; }
  }
  if (buf.length) yield buf;
};
if (a['dry-run']) {
  for await (const _ of batches()); // eslint-disable-line no-unused-vars
  if (total === 0) throw new Error('input is empty');
  const live = await api('GET', `/indexes/${a.index}/stats`);
  console.log(JSON.stringify({ dryRun: true, documents: total, live: live?.numberOfDocuments ?? null })); process.exit(0);
}
await done(await api('DELETE', `/indexes/${next}`), ['index_not_found']);
await done(await api('POST', '/indexes', { uid: next, primaryKey: 'id' }));
await done(await api('PATCH', `/indexes/${next}/settings`, settings));
for await (const b of batches()) await done(await api('POST', `/indexes/${next}/documents?primaryKey=id`, b.join('\n'), 'application/x-ndjson'));
if (total === 0) throw new Error('input is empty: not swapping');
const n = (await api('GET', `/indexes/${next}/stats`)).numberOfDocuments;
if (n !== total) throw new Error(`count ${n} != ${total}: not swapping`);
if (a.expect !== undefined && n !== Number(a.expect)) throw new Error(`count ${n} != expected ${a.expect}: not swapping`);
if (a.probe && !(await api('POST', `/indexes/${next}/search`, { q: a.probe, limit: 1 })).hits.length) throw new Error('probe query found nothing: not swapping');
if (!(await api('GET', `/indexes/${a.index}`))) await done(await api('POST', '/indexes', { uid: a.index, primaryKey: 'id' }));
await swap();
console.log(JSON.stringify({ swapped: a.index, documents: n, previousKeptIn: next }));
