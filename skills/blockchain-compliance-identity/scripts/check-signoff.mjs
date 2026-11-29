#!/usr/bin/env node
// Gate: is there a current legal/compliance sign-off covering this activity and these jurisdictions?
// Usage: node check-signoff.mjs signoffs.json --activity rwa-offering --jurisdictions DE,KE
// Each record: {id, activities[], jurisdictions[], decision:"approved", approverName, approverRole,
//   organisation, issuedAt, expiresAt, document, documentSha256, conditions:[{text, status:"met"|"open"}]}
// The latest record (issuedAt) for an activity and jurisdiction decides, so a newer rejection, revocation,
// draft or expired record stops the gate. Codes are exact; a rejection for DE also covers DE-BY.
// `document` is a path relative to signoffs.json. This proves a record exists, is in date and matches
// the stored document. It cannot prove who wrote it: a person confirms that with the approver.
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function checkSignoffs(records, { activity, jurisdictions, baseDir, now = Date.now() }) {
  if (!activity || !jurisdictions?.length) return { ok: false, problems: ['activity and at least one jurisdiction are required'] };
  if (!Array.isArray(records)) return { ok: false, problems: ['signoffs file must contain an array'] };
  const problems = [];
  const act = activity.toLowerCase();
  const readable = [];
  let unreadable = false;
  for (const r of records) {
    const scoped = (v, re) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string' && re.test(x));
    if (!scoped(r?.activities, /^[a-z0-9][a-z0-9-]*$/i) || !scoped(r?.jurisdictions, /^[A-Z]{2}(-[A-Z0-9]{1,3})?$/i)) {
      unreadable = true; problems.push(`${r?.id ?? '?'}: activities or jurisdictions cannot be read`); continue; // it might be a rejection
    }
    if (r.activities.some((a) => a.toLowerCase() === act)) readable.push({ r, codes: r.jurisdictions.map((j) => j.toUpperCase()) });
  }
  const faults = (r) => {
    const bad = [];
    if (r.decision !== 'approved') bad.push(`decision is ${r.decision}`);
    for (const f of ['id', 'approverName', 'approverRole', 'organisation', 'document']) if (!r[f]) bad.push(`missing ${f}`);
    if (!(Date.parse(r.issuedAt) <= now)) bad.push('issuedAt missing or in the future');
    if (!(Date.parse(r.expiresAt) > now)) bad.push('expired or no expiresAt');
    if (!Array.isArray(r.conditions)) bad.push('conditions must be listed (empty array if none)');
    else for (const c of r.conditions) if (c?.status !== 'met') bad.push(`open condition: ${c?.text}`);
    try {
      const sha = createHash('sha256').update(readFileSync(resolve(baseDir, r.document))).digest('hex');
      if (sha !== r.documentSha256) bad.push('document does not match documentSha256');
    } catch { bad.push(`cannot read document ${r.document}`); }
    return bad;
  };
  let ok = !unreadable;
  for (const raw of jurisdictions) {
    const j = raw.toUpperCase();
    const parent = j.split('-')[0];
    const about = readable.filter(({ r, codes }) => codes.includes(j) || (r.decision !== 'approved' && codes.includes(parent)));
    // A record whose date cannot be read could be the newest one, so it ranks as newest.
    const at = ({ r }) => { const t = Date.parse(r.issuedAt); return Number.isNaN(t) ? Infinity : t; };
    const newest = Math.max(...about.map(at));
    const deciding = about.filter((x) => at(x) === newest);
    const bad = deciding.flatMap(({ r }) => faults(r).map((b) => `${r.id ?? '?'}: ${b}`));
    if (deciding.length === 0 || bad.length) { ok = false; problems.push(...bad, `no valid sign-off for ${activity} in ${j}`); }
  }
  return { ok, problems };
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [file, ...rest] = process.argv.slice(2);
  const arg = (n) => { const i = rest.indexOf(n); return i < 0 ? undefined : rest[i + 1]; };
  if (!file) { console.error('usage: check-signoff.mjs signoffs.json --activity A --jurisdictions X,Y'); process.exit(2); }
  const { ok, problems } = checkSignoffs(JSON.parse(readFileSync(file, 'utf8')), {
    activity: arg('--activity'), jurisdictions: arg('--jurisdictions')?.split(',').filter(Boolean), baseDir: dirname(resolve(file)),
  });
  for (const p of problems) console.error(`${ok ? 'NOTE' : 'FAIL'} ${p}`);
  console.log(ok ? 'SIGN-OFF PRESENT (confirm authenticity with the approver)' : 'STOP: sign-off missing');
  process.exit(ok ? 0 : 1);
}
