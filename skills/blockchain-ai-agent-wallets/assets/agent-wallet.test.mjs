import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentWallet, intentHash, verifyAudit } from './agent-wallet.mjs';

const A = `0x${'a'.repeat(40)}`; const B = `0x${'b'.repeat(40)}`; const T = `0x${'7'.repeat(40)}`;
const policy = (o = {}) => ({ version: '1', agentId: 'ag', allow: [{ chainId: 84532, tokenAddress: T, recipients: [A] }], autoMaxMinor: 10n, perTxMaxMinor: 50n, max24hMinor: 100n, maxTxPerHour: 5, maxIntentTtlMs: 300_000, approvalTtlMs: 60_000, freezeAfterDenials: 3, ...o });
const ops = { alice: ['approver', 'admin', 'freezer'], bob: ['admin'], mon: ['freezer'] };
const mk = (o, opt = { signerMode: 'session-key' }) => new AgentWallet(policy(o), ops, opt);
const it = (o = {}) => ({ intentId: 'i1', agentId: 'ag', chainId: 84532, actionType: 'ERC20_TRANSFER', tokenAddress: T, recipient: A, amountMinor: 5n, reason: 'api', expiresAt: 1000 + 60_000, ...o });
const sim = (i) => ({ ok: true, tokenAddress: i.tokenAddress, recipient: i.recipient, outflowMinor: i.amountMinor });
const c = (code) => (e) => e.code === code;
const now = 1000;

test('small payment to a known recipient is automatic; new recipient or larger amount waits', () => {
  const w = mk();
  assert.equal(w.submit('ag', it(), now).decision, 'APPROVED');
  assert.equal(w.submit('ag', it({ intentId: 'i2', recipient: B }), now).decision, 'PENDING_APPROVAL');
  assert.equal(w.submit('ag', it({ intentId: 'i3', amountMinor: 11n }), now).decision, 'PENDING_APPROVAL');
  assert.throws(() => w.takeForSigning('i2', sim(it({ recipient: B })), now), c('NOT_APPROVED'));
});
test('denies raw calldata, unlisted token or chain, overspend, expired and negative amounts', () => {
  const r = (o, p) => mk(p).submit('ag', it(o), now).reason;
  assert.equal(r({ data: '0xdeadbeef' }), 'BAD_SCHEMA');
  assert.equal(r({ amountMinor: -5n }), 'BAD_SCHEMA'); assert.equal(r({ amountMinor: '5' }), 'BAD_SCHEMA');
  assert.equal(r({ actionType: 'APPROVE' }), 'BAD_SCHEMA'); assert.equal(r({ recipient: '0xUNLISTED' }), 'BAD_SCHEMA');
  assert.equal(r({ chainId: 1 }), 'NOT_ALLOWLISTED'); assert.equal(r({ tokenAddress: B }), 'NOT_ALLOWLISTED');
  assert.equal(r({ amountMinor: 51n }), 'PER_TX_CAP');
  assert.equal(r({ expiresAt: now }), 'EXPIRED'); assert.equal(r({ expiresAt: now + 300_001 }), 'EXPIRED');
});
test('24h cap counts reservations before they are mined; window rolls', () => {
  const w = mk();
  for (const n of [1, 2]) assert.equal(w.submit('ag', it({ intentId: `x${n}`, amountMinor: 50n, expiresAt: now + 300_000 }), now).decision, 'PENDING_APPROVAL');
  assert.equal(w.submit('ag', it(), now).reason, 'CAP_24H');
  const later = now + 86_400_000;
  assert.equal(w.submit('ag', it({ intentId: 'i9', expiresAt: later + 1000 }), later).decision, 'APPROVED');
});
test('velocity', () => {
  const w = mk({ maxTxPerHour: 1 }); w.submit('ag', it(), now);
  assert.equal(w.submit('ag', it({ intentId: 'i2' }), now).reason, 'VELOCITY');
});
test('replay: same intent is a duplicate, reused id with other content is denied, signing happens once', () => {
  const w = mk(); w.submit('ag', it(), now);
  assert.equal(w.submit('ag', it(), now).reason, 'DUPLICATE');
  assert.equal(w.submit('ag', it({ recipient: B }), now).reason, 'INTENT_ID_REUSED');
  assert.equal(w.takeForSigning('i1', sim(it()), now).recipient, A);
  assert.throws(() => w.takeForSigning('i1', sim(it()), now), c('NOT_APPROVED'));
});
test('another agent cannot submit, and body agentId is not trusted', () => {
  assert.throws(() => mk().submit('other', it(), now), c('FORBIDDEN'));
  assert.throws(() => mk().submit('ag', it({ agentId: 'x' }), now), c('FORBIDDEN'));
});
test('approval binds to the hash, the role and a deadline; the agent cannot approve', () => {
  const w = mk(); const i = it({ recipient: B }); w.submit('ag', i, now);
  const yes = { approve: true, approvedHash: intentHash(i) };
  assert.throws(() => w.decide('ag', 'i1', yes, now), c('FORBIDDEN'));
  assert.throws(() => w.decide('bob', 'i1', yes, now), c('FORBIDDEN'));
  assert.throws(() => w.decide('alice', 'i1', { approve: true, approvedHash: intentHash(it()) }, now), c('HASH_MISMATCH'));
  assert.throws(() => w.decide('alice', 'i1', yes, now + 60_000), c('APPROVAL_EXPIRED'));
  const v = mk(); v.submit('ag', i, now); assert.equal(v.decide('alice', 'i1', yes, now), 'APPROVED');
  assert.throws(() => v.takeForSigning('i1', { ...sim(i), recipient: A }, now), c('SIMULATION_MISMATCH'));
  assert.throws(() => v.takeForSigning('i1', { ...sim(i), outflowMinor: 6n }, now), c('SIMULATION_MISMATCH'));
});
test('repeated denials freeze; a frozen wallet signs nothing, including already approved intents', () => {
  const w = mk(); w.submit('ag', it(), now);
  for (const n of [1, 2, 3]) w.submit('ag', it({ intentId: `d${n}`, chainId: 1 }), now);
  assert.equal(w.frozen, true);
  assert.throws(() => w.takeForSigning('i1', sim(it()), now), c('FROZEN'));
  assert.equal(w.submit('ag', it({ intentId: 'z' }), now).reason, 'FROZEN');
});
test('anyone with freezer freezes alone; unfreeze needs two admins', () => {
  const w = mk(); w.freeze('mon', now);
  assert.throws(() => w.propose('mon', { type: 'unfreeze' }, now), c('FORBIDDEN'));
  assert.throws(() => w.propose('ag', { type: 'unfreeze' }, now), c('FORBIDDEN'));
  const id = w.propose('alice', { type: 'unfreeze', reason: 'checked' }, now);
  assert.throws(() => w.confirm('alice', id, now), c('SECOND_PERSON_REQUIRED'));
  w.confirm('bob', id, now); assert.equal(w.frozen, false);
  assert.throws(() => w.confirm('bob', id, now), c('NO_PROPOSAL'));
});
test('policy change needs a freeze and two admins, and voids open approvals', () => {
  const w = mk(); w.submit('ag', it(), now);
  const ch = { type: 'policy', policy: policy({ version: '2', autoMaxMinor: 1n }) };
  assert.throws(() => w.propose('alice', ch, now), c('FREEZE_FIRST'));
  w.freeze('mon', now); const id = w.propose('alice', ch, now); w.confirm('bob', id, now);
  assert.equal(w.policy.version, '2'); assert.equal(w.intents.get('i1').status, 'VOIDED'); assert.equal(w.frozen, true);
});
test('bad policy and agent-as-operator are refused', () => {
  assert.throws(() => mk({ autoMaxMinor: 60n }), c('BAD_POLICY'));
  assert.throws(() => mk({ max24hMinor: undefined }), c('BAD_POLICY'));
  assert.throws(() => new AgentWallet(policy(), { ag: ['admin'] }), c('AGENT_CANNOT_BE_OPERATOR'));
});
test('audit chain detects edit and, with a stored head, truncation', () => {
  const w = mk(); w.submit('ag', it(), now); w.submit('ag', it({ intentId: 'i2' }), now);
  const head = w.audit.at(-1).hash;
  assert.equal(verifyAudit(w.audit, head), true);
  assert.equal(verifyAudit([{ ...w.audit[0], at: 5 }, w.audit[1]], head), false);
  assert.equal(verifyAudit(w.audit.slice(0, 1), head), false);
});

// Regression tests for review findings.
const DAY = 86_400_000;
const taken = (w, i = it()) => { w.submit('ag', i, now); w.takeForSigning(i.intentId, sim(i), now); return i; };
test('an unresolved transfer counts against the cap for as long as it is unresolved', () => {
  for (const status of ['SIGNING', 'SUBMITTED']) {
    const w = mk({ autoMaxMinor: 50n, max24hMinor: 50n, maxTxPerHour: 1 }); taken(w, it({ amountMinor: 50n }));
    if (status === 'SUBMITTED') w.record('i1', 'SUBMITTED', { txHash: '0x1' }, now);
    const t = now + 5 * DAY;
    assert.equal(w.submit('ag', it({ intentId: 'i2', expiresAt: t + 1000 }), t).reason, 'CAP_24H', status);
  }
  const w = mk({ autoMaxMinor: 50n, max24hMinor: 50n }); taken(w, it({ amountMinor: 50n })); w.record('i1', 'SUBMITTED', { txHash: '0x1' }, now);
  const t = now + 5 * DAY; w.record('i1', 'CONFIRMED', { txHash: '0x1' }, t);
  assert.equal(w.submit('ag', it({ intentId: 'i2', expiresAt: t + 1000 }), t).reason, 'CAP_24H', 'the window starts at confirmation');
  assert.equal(w.submit('ag', it({ intentId: 'i3', expiresAt: t + DAY + 1000 }), t + DAY).decision, 'APPROVED');
});
test('a transfer leaves the cap only with proof, and its hash cannot be swapped', () => {
  const w = mk(); taken(w);
  assert.throws(() => w.record('i1', 'SUBMITTED', {}, now), c('TX_HASH_REQUIRED'));
  w.record('i1', 'SUBMITTED', { txHash: '0xAB' }, now);
  assert.throws(() => w.record('i1', 'CONFIRMED', { txHash: '0xcd' }, now), c('TX_HASH_CHANGED'));
  assert.throws(() => w.record('i1', 'FAILED', {}, now), c('FAILURE_PROOF_REQUIRED'));
  w.record('i1', 'FAILED', { failureProof: 'nonce 4 used by 0x2' }, now); assert.equal(w.intents.get('i1').status, 'FAILED');
});
test('freeze voids approvals, pending decisions and prepared changes; a later unfreeze does not bring them back', () => {
  const w = mk(); const i = it({ intentId: 'p', recipient: B }); const h = w.submit('ag', i, now).hash; w.submit('ag', it(), now);
  w.freeze('mon', now); const id = w.propose('alice', { type: 'unfreeze' }, now);
  w.freeze('mon', now + 1);
  assert.throws(() => w.confirm('bob', id, now + 2), c('NO_PROPOSAL'), 'a second freeze voids the earlier unfreeze');
  assert.throws(() => w.decide('alice', 'p', { approve: true, approvedHash: h }, now + 2), c('NOT_PENDING'));
  w.confirm('bob', w.propose('alice', { type: 'unfreeze' }, now + 3), now + 4); assert.equal(w.frozen, false);
  for (const k of ['p', 'i1']) assert.throws(() => w.takeForSigning(k, sim(w.intents.get(k).intent), now + 5), c('NOT_APPROVED'));
});
test('an unfreeze cannot be prepared in advance; an automatic freeze also voids', () => {
  assert.throws(() => mk().propose('alice', { type: 'unfreeze' }, now), c('NOT_FROZEN'));
  const w = mk(); w.submit('ag', it(), now);
  for (const n of [1, 2, 3]) w.submit('ag', it({ intentId: `d${n}`, chainId: 1 }), now);
  assert.equal(w.intents.get('i1').status, 'VOIDED');
});
test('a signed transfer may be broadcast only while the wallet is not frozen', () => {
  const w = mk(); taken(w); w.record('i1', 'SUBMITTED', { txHash: '0x1' }, now);
  w.assertBroadcastAllowed('i1'); w.freeze('mon', now);
  assert.throws(() => w.assertBroadcastAllowed('i1'), c('FROZEN')); assert.equal(w.intents.get('i1').status, 'SUBMITTED', 'still counted');
});
test('SIGNER_MODE is enforced; the default signs nothing', () => {
  for (const opt of [undefined, {}, { signerMode: 'disabled' }]) {
    const w = new AgentWallet(policy(), ops, opt); w.submit('ag', it(), now);
    assert.throws(() => w.takeForSigning('i1', sim(it()), now), c('SIGNER_DISABLED'));
  }
  for (const signerMode of ['', 'KMS', 'on', true, null]) assert.throws(() => mk({}, { signerMode }), c('BAD_SIGNER_MODE'), String(signerMode));
});
test('testnets only by default; a value chain always needs a person, whatever the amount', () => {
  const allow = [{ chainId: 8453, tokenAddress: T, recipients: [A] }];
  assert.throws(() => mk({ allow }), c('VALUE_CHAIN_NOT_ENABLED'));
  assert.throws(() => mk({ allow, valueChainIds: [1] }), c('VALUE_CHAIN_NOT_ENABLED'));
  assert.throws(() => mk({ allow: [{ ...allow[0], chainId: '84532' }] }), c('BAD_POLICY'));
  assert.throws(() => mk({ testnetChainIds: [8453], allow }), c('BAD_POLICY'), 'a policy cannot declare a chain to be a testnet');
  const w = mk({ allow, valueChainIds: [8453] }); const i = it({ chainId: 8453, amountMinor: 1n });
  const r = w.submit('ag', i, now); assert.equal(r.decision, 'PENDING_APPROVAL');
  assert.throws(() => w.takeForSigning('i1', sim(i), now), c('NOT_APPROVED'));
  w.intents.set('i1', { ...w.intents.get('i1'), status: 'APPROVED' }); // even if a row was set to APPROVED without a person
  assert.throws(() => w.takeForSigning('i1', sim(i), now), c('HUMAN_APPROVAL_REQUIRED'));
  w.intents.set('i1', { ...w.intents.get('i1'), status: 'PENDING_APPROVAL' });
  w.decide('alice', 'i1', { approve: true, approvedHash: r.hash }, now); assert.equal(w.takeForSigning('i1', sim(i), now).chainId, 8453);
});
test('case variants of a person or of the agent do not count as someone else', () => {
  assert.throws(() => new AgentWallet(policy(), { AG: ['admin'] }), c('AGENT_CANNOT_BE_OPERATOR'));
  assert.throws(() => new AgentWallet(policy(), { alice: ['admin'], Alice: ['admin'] }), c('DUPLICATE_OPERATOR'));
  assert.throws(() => mk().freeze('constructor', now), c('FORBIDDEN'));
});
test('limits must be real numbers', () => {
  for (const o of [{ maxTxPerHour: Infinity }, { maxTxPerHour: '5' }, { approvalTtlMs: 1.5 }, { allow: [{ chainId: 84532, tokenAddress: 'x', recipients: [A] }] }, { allow: [{ chainId: 84532, tokenAddress: T, recipients: 'all' }] }]) assert.throws(() => mk(o), c('BAD_POLICY'), String(Object.entries(o)));
  assert.throws(() => mk().submit('ag', it(), NaN), c('BAD_TIME'));
});

// Signing re-checks caps and velocity: intents can be submitted far apart and approved together.
test('an intent may not live longer than the 24 h window', () => {
  assert.throws(() => mk({ maxIntentTtlMs: DAY + 1 }), c('BAD_POLICY')); mk({ maxIntentTtlMs: DAY });
  for (const expiresAt of [new Date(now + 1000), String(now + 1000), now + 0.5]) assert.equal(mk().submit('ag', it({ expiresAt }), now).reason, 'BAD_SCHEMA');
});
test('intents submitted hours apart and approved together are still rate limited when signed', () => {
  const H = 3_600_000;
  const w = mk({ maxTxPerHour: 1, maxIntentTtlMs: DAY, approvalTtlMs: DAY });
  const list = [0, 2, 4].map((h) => { const t = now + h * H; const i = it({ intentId: `v${h}`, recipient: B, expiresAt: t + 20 * H }); assert.equal(w.submit('ag', i, t).decision, 'PENDING_APPROVAL'); return i; });
  const t = now + 6 * H;
  for (const i of list) w.decide('alice', i.intentId, { approve: true, approvedHash: intentHash(i) }, t);
  w.takeForSigning('v0', sim(list[0]), t);
  assert.throws(() => w.takeForSigning('v2', sim(list[1]), t), c('VELOCITY'));
  w.record('v0', 'SUBMITTED', { txHash: '0x1' }, t); w.record('v0', 'CONFIRMED', {}, t);
  assert.throws(() => w.takeForSigning('v2', sim(list[1]), t + H - 1), c('VELOCITY'));
  assert.equal(w.takeForSigning('v2', sim(list[1]), t + H).intentId, 'v2', 'refused for now, not lost');
});
test('the intent being signed and every other live approval count against the 24 h cap, whatever their age', () => {
  const w = mk({ autoMaxMinor: 50n, max24hMinor: 50n }); w.submit('ag', it({ amountMinor: 50n }), now);
  const old = { ...w.intents.get('i1'), at: now - 2 * DAY }; // a row stored under an older policy
  w.intents.set('i1', { ...old, status: 'APPROVED' });
  w.intents.set('i0', { ...old, intent: { ...old.intent, intentId: 'i0' }, status: 'SUBMITTED' });
  assert.throws(() => w.takeForSigning('i1', sim(old.intent), now), c('CAP_24H'));
  assert.equal(w.submit('ag', it({ intentId: 'i2' }), now).reason, 'CAP_24H');
  w.intents.set('i0', { ...w.intents.get('i0'), status: 'PENDING_APPROVAL', approvalDeadline: now + 1 });
  assert.throws(() => w.takeForSigning('i1', sim(old.intent), now), c('CAP_24H'));
  assert.equal(w.takeForSigning('i1', sim(old.intent), now + 1).intentId, 'i1', 'the other one can no longer be approved');
});
test('a missing time is refused everywhere a limit depends on it', () => {
  const w = mk(); taken(w); w.record('i1', 'SUBMITTED', { txHash: '0x1' }, now);
  assert.throws(() => w.record('i1', 'CONFIRMED', {}), c('BAD_TIME'));
  assert.throws(() => w.takeForSigning('i1', sim(it())), c('BAD_TIME'));
  assert.throws(() => w.decide('alice', 'i1', { approve: true }), c('BAD_TIME'));
  w.freeze('mon', now); assert.throws(() => w.propose('alice', { type: 'unfreeze' }), c('BAD_TIME'));
  const id = w.propose('alice', { type: 'unfreeze' }, now); assert.throws(() => w.confirm('bob', id), c('BAD_TIME'));
});
test('hashing refuses what it cannot represent', () => {
  for (const v of [new Map(), new Date(0), { a: NaN }, { a: [undefined] }, { a() {} }, undefined]) assert.throws(() => intentHash(v), c('NOT_CANONICAL'));
  const loop = {}; loop.a = loop; assert.throws(() => intentHash(loop), c('NOT_CANONICAL'));
  assert.equal(intentHash({ a: 1, b: undefined }), intentHash({ a: 1 }), 'as JSON stores it');
});
