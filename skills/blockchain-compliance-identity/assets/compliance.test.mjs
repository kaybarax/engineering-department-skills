import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluate, KINDS, NonceStore, verifyWebhook } from './compliance.mjs';
import { checkSignoffs } from '../scripts/check-signoff.mjs';

const now = Date.parse('2030-01-01');
const policy = { version: '3', signoffId: 's1', signoffExpiresAt: '2031-01-01', screeningMaxAgeMs: 1000, requiredCredentials: ['KYC'], jurisdictions: { AA: 'ALLOW', BB: 'DENY' }, travelRule: 'HOOK_DECIDES' };
const party = (o = {}) => ({ jurisdiction: 'AA', screening: { status: 'CLEAR', checkedAt: now }, credentials: [{ type: 'KYC', walletProven: true, revoked: false, expiresAt: now + 1 }], ...o });
const run = (o = {}, p = policy) => evaluate({ kind: 'LOGIN', locallyDenied: false, parties: [party()], ...o }, p, now);
const d = (r) => `${r.decision}/${r.reason}`;

test('allows only when everything is present and fresh', () => assert.equal(d(run()), 'ALLOW/OK'));
test('a policy without current sign-off denies', () => {
  assert.equal(d(run({}, { ...policy, signoffId: '' })), 'DENY/POLICY_NOT_SIGNED_OFF');
  assert.equal(d(run({}, { ...policy, signoffExpiresAt: '2029-01-01' })), 'DENY/POLICY_NOT_SIGNED_OFF');
});
test('sanctions: hit denies; timeout, stale or future never allows', () => {
  assert.equal(d(run({ parties: [party(), party({ screening: { status: 'HIT', checkedAt: now } })] })), 'DENY/SANCTIONS_HIT');
  for (const screening of [undefined, { status: 'TIMEOUT', checkedAt: now }, { status: 'CLEAR', checkedAt: now - 1001 }, { status: 'CLEAR', checkedAt: now + 5 }]) {
    assert.equal(run({ parties: [party({ screening })] }).decision, 'MANUAL_REVIEW');
  }
  assert.equal(d(run({ parties: [party({ screening: undefined }), party({ screening: { status: 'HIT' } })] })), 'DENY/SANCTIONS_HIT');
});
test('credentials, jurisdiction, denylist and empty input fail closed', () => {
  for (const c of [{ revoked: true }, { revoked: undefined }, { expiresAt: now }, { walletProven: false }]) {
    assert.equal(d(run({ parties: [party({ credentials: [{ ...party().credentials[0], ...c }] })] })), 'DENY/CREDENTIAL_KYC');
  }
  assert.equal(d(run({ parties: [party({ jurisdiction: 'BB' })] })), 'DENY/JURISDICTION');
  assert.equal(run({ parties: [party({ jurisdiction: 'ZZ' })] }).decision, 'MANUAL_REVIEW');
  assert.equal(run({ locallyDenied: undefined }).decision, 'DENY');
  assert.equal(run({ parties: [] }).decision, 'DENY');
});
test('transfers need travel-rule evidence', () => {
  const t = (travelRule, p) => d(run({ kind: 'TRANSFER', travelRule }, p));
  assert.equal(t(undefined), 'MANUAL_REVIEW/TRAVEL_RULE_INCOMPLETE');
  assert.equal(t({ status: 'NOT_REQUIRED' }), 'MANUAL_REVIEW/TRAVEL_RULE_INCOMPLETE');
  assert.equal(t({ status: 'NOT_REQUIRED', ruleRef: 's1#4' }), 'ALLOW/OK');
  assert.equal(t({ status: 'NOT_REQUIRED', ruleRef: 's1#4' }, { ...policy, travelRule: 'REQUIRED_FOR_ALL_TRANSFERS' }), 'MANUAL_REVIEW/TRAVEL_RULE_INCOMPLETE');
  assert.equal(t({ status: 'COMPLETED' }), 'ALLOW/OK');
  assert.equal(t({ status: 'REJECTED' }), 'DENY/TRAVEL_RULE_REJECTED');
});
test('nonce is single use, bound and expiring', () => {
  const s = new NonceStore(); const b = { address: '0xAb', domain: 'a.example', chainId: 1 };
  const n = s.issue(b, 100, now);
  assert.equal(s.consume(n, { ...b, domain: 'evil.example' }, now), false);
  assert.equal(s.consume(n, b, now), false, 'a failed attempt burns it');
  const m = s.issue(b, 100, now); assert.equal(s.consume(m, b, now), true); assert.equal(s.consume(m, b, now), false);
  const e = s.issue(b, 100, now); assert.equal(s.consume(e, b, now + 100), false);
});
test('webhook: tamper, stale, duplicate, missing secret', () => {
  const seen = new Set(); const rawBody = Buffer.from('{"id":"e1"}');
  const base = { rawBody, timestamp: String(now), eventId: 'e1', secret: 'test', now, seen };
  const signatureHex = createHmac('sha256', 'test').update(`${now}.`).update(rawBody).digest('hex');
  assert.equal(verifyWebhook({ ...base, signatureHex, rawBody: Buffer.from('{"id":"e2"}') }), 'BAD_SIGNATURE');
  assert.equal(verifyWebhook({ ...base, signatureHex: 'zz' }), 'BAD_SIGNATURE');
  assert.equal(verifyWebhook({ ...base, signatureHex, now: now + 300_001 }), 'STALE');
  assert.equal(verifyWebhook({ ...base, signatureHex }), 'OK');
  assert.equal(verifyWebhook({ ...base, signatureHex }), 'DUPLICATE');
  assert.throws(() => verifyWebhook({ ...base, signatureHex, secret: '' }));
});
test('sign-off gate', () => {
  const baseDir = mkdtempSync(join(tmpdir(), 'signoff-')); writeFileSync(join(baseDir, 'opinion.pdf'), 'x');
  const r = { id: 's1', activities: ['payments'], jurisdictions: ['AA'], decision: 'approved', approverName: 'n', approverRole: 'counsel', organisation: 'o', issuedAt: '2029-01-01', expiresAt: '2031-01-01', document: 'opinion.pdf', documentSha256: createHash('sha256').update('x').digest('hex'), conditions: [] };
  const ok = (recs, o = {}) => checkSignoffs(recs, { activity: 'payments', jurisdictions: ['AA'], baseDir, now, ...o }).ok;
  assert.equal(ok([r]), true);
  assert.equal(ok([]), false);
  assert.equal(ok([r], { jurisdictions: ['AA', 'BB'] }), false);
  assert.equal(ok([r], { jurisdictions: [] }), false);
  for (const o of [{ documentSha256: '00' }, { expiresAt: '2029-06-01' }, { decision: 'draft' }, { approverName: '' }, { conditions: undefined }, { conditions: [{ text: 'c', status: 'open' }] }, { document: 'none' }]) assert.equal(ok([{ ...r, ...o }]), false, JSON.stringify(o));
});

// Regression tests for review findings: each of these used to be allowed.
test('only enumerated kinds are evaluated; every value-moving kind needs travel-rule evidence', () => {
  for (const kind of [undefined, null, '', 'transfer ', 'SEND', 'constructor', '__proto__', 1, {}]) assert.equal(d(run({ kind })), 'DENY/UNKNOWN_KIND', String(kind));
  for (const [kind, movesValue] of Object.entries(KINDS)) {
    const want = movesValue ? 'MANUAL_REVIEW/TRAVEL_RULE_INCOMPLETE' : 'ALLOW/OK';
    assert.equal(d(run({ kind })), want); assert.equal(d(run({ kind: kind.toLowerCase() })), want);
  }
  assert.equal(d(run({ kind: 'TRANSFER', travelRule: { status: 'rejected' } })), 'DENY/TRAVEL_RULE_REJECTED');
  assert.equal(d(run({ kind: 'TRANSFER', travelRule: { status: 'DONE' } })), 'MANUAL_REVIEW/TRAVEL_RULE_INCOMPLETE');
});
test('an incomplete or unknown policy denies instead of skipping the rule', () => {
  for (const o of [{ requiredCredentials: undefined }, { requiredCredentials: 'KYC' }, { requiredCredentials: [''] }, { screeningMaxAgeMs: undefined }, { screeningMaxAgeMs: Infinity }, { screeningMaxAgeMs: -1 }, { travelRule: undefined }, { travelRule: 'hook_decides' }, { jurisdictions: undefined }, { jurisdictions: { AA: 'allow' } }]) {
    assert.equal(d(run({}, { ...policy, ...o })), 'DENY/POLICY_INVALID', JSON.stringify(o));
  }
  assert.equal(d(run({}, { ...policy, requiredCredentials: [] })), 'ALLOW/OK', 'an explicit empty list is a signed decision');
});
test('case and duplicates cannot soften a denial', () => {
  assert.equal(d(run({ parties: [party({ jurisdiction: 'bb' })] })), 'DENY/JURISDICTION');
  assert.equal(run({ parties: [party({ jurisdiction: 'constructor' })] }).decision, 'MANUAL_REVIEW');
  assert.equal(d(run({ parties: [party({ screening: { status: 'hit', checkedAt: now } })] })), 'DENY/SANCTIONS_HIT');
  const k = party().credentials[0];
  assert.equal(d(run({ parties: [party({ credentials: [k, { ...k, revoked: true }] })] })), 'DENY/CREDENTIAL_KYC');
  assert.equal(d(run({ parties: [party({ credentials: [{ ...k, expiresAt: '9999999999999' }] })] })), 'DENY/CREDENTIAL_KYC');
});
test('nonce and webhook refuse missing bindings', () => {
  const s = new NonceStore();
  for (const b of [{ domain: 'a', chainId: 1 }, { address: '0xab', chainId: 1 }, { address: '0xab', domain: 'a' }]) assert.throws(() => s.issue(b, 1, now));
  const rawBody = Buffer.from('{}'); const signatureHex = createHmac('sha256', 'test').update(`${now}.`).update(rawBody).digest('hex');
  for (const eventId of [undefined, '', 7]) assert.equal(verifyWebhook({ rawBody, timestamp: String(now), eventId, signatureHex, secret: 'test', now, seen: new Set() }), 'BAD_EVENT_ID');
});
test('sign-off gate: the latest record for the activity and jurisdiction decides', () => {
  const baseDir = mkdtempSync(join(tmpdir(), 'signoff-')); writeFileSync(join(baseDir, 'o.pdf'), 'x');
  const r = (o = {}) => ({ id: 's1', activities: ['payments'], jurisdictions: ['AA'], decision: 'approved', approverName: 'n', approverRole: 'counsel', organisation: 'o', issuedAt: '2029-01-01', expiresAt: '2031-01-01', document: 'o.pdf', documentSha256: createHash('sha256').update('x').digest('hex'), conditions: [], ...o });
  const ok = (recs, jurisdictions = ['AA']) => checkSignoffs(recs, { activity: 'payments', jurisdictions, baseDir, now }).ok;
  const no = r({ id: 's2', decision: 'rejected', issuedAt: '2029-06-01' });
  assert.equal(ok([r(), no]), false); assert.equal(ok([no, r()]), false, 'file order does not matter');
  assert.equal(ok([no, r({ id: 's3', issuedAt: '2029-07-01' })]), true, 'a newer approval replaces a rejection');
  assert.equal(ok([r(), { ...no, jurisdictions: ['aa'], activities: ['Payments'] }]), false, 'case does not hide a rejection');
  assert.equal(ok([r(), { ...no, issuedAt: r().issuedAt }]), false, 'same time: both must be valid');
  assert.equal(ok([r(), { ...no, issuedAt: 'soon' }]), false); assert.equal(ok([r(), { ...no, jurisdictions: ['*'] }]), false);
  assert.equal(ok([r(), { ...no, activities: undefined }]), false, 'unreadable scope stops the gate');
  assert.equal(ok([r(), { ...no, jurisdictions: ['BB'] }]), true, 'another jurisdiction is not affected');
  assert.equal(ok([r({ jurisdictions: ['AA-X'] }), no], ['AA-X']), false, 'a newer rejection for the country covers its regions');
  assert.equal(ok([r()], ['AA-X']), false, 'an approval for the country does not');
});
