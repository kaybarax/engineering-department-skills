import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import * as d from './depin.mjs';

const pem = (k) => k.export({ type: 'spki', format: 'pem' });
const ed = generateKeyPairSync('ed25519'); const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' }); const k1 = generateKeyPairSync('ec', { namedCurve: 'secp256k1' });
const now = 1_000_000;
const ctx = (o = {}) => ({ devices: new Map([['e', { publicKeyPem: pem(ed.publicKey), status: 'ACTIVE' }], ['p', { publicKeyPem: pem(ec.publicKey), status: 'ACTIVE' }], ['k', { publicKeyPem: pem(k1.publicKey), status: 'ACTIVE' }], ['r', { publicKeyPem: pem(ed.publicKey), status: 'REVOKED' }], ['c', { publicKeyPem: pem(ed.publicKey), status: 'ACTIVE', challengeRequired: true }]]), store: new d.EventStore(), network: 'net', now, maxAgeMs: 10_000, maxFutureMs: 1000, openChallenges: new Map(), ...o });
const ev = (o = {}, key = ed.privateKey) => { const e = { network: 'net', deviceId: 'e', seq: 1, timestampMs: now, payload: Buffer.from('{}'), ...o }; const b = d.signedBytes(e); e.signature = (key.asymmetricKeyType === 'ed25519' ? sign(null, b, key) : sign('sha256', b, { key, dsaEncoding: 'ieee-p1363' })).toString('base64'); return e; };

test('accepts Ed25519 and P-256, refuses other curves', () => {
  const c = ctx();
  assert.equal(d.ingest(ev(), c), 'ACCEPTED');
  assert.equal(d.ingest(ev({ deviceId: 'p' }, ec.privateKey), c), 'ACCEPTED');
  assert.equal(d.ingest(ev({ deviceId: 'k' }, k1.privateKey), c), 'BAD_SIGNATURE');
});
test('replay: the identical event is a duplicate; same seq with new content is a conflict', () => {
  const c = ctx(); const e = ev();
  assert.equal(d.ingest(e, c), 'ACCEPTED'); assert.equal(d.ingest(e, c), 'DUPLICATE');
  assert.equal(d.ingest(ev({ payload: Buffer.from('{"x":1}') }), c), 'CONFLICT');
  assert.equal(d.ingest(ev({ seq: 3 }), c), 'ACCEPTED'); assert.equal(d.ingest(ev({ seq: 2 }), c), 'ACCEPTED');
});
test('tampering with any signed field fails', () => {
  for (const o of [{ seq: 9 }, { payload: Buffer.from('x') }, { timestampMs: now - 1 }, { deviceId: 'p' }, { challengeId: 'z' }, { signature: '' }]) assert.equal(d.ingest({ ...ev(), ...o }, ctx()), 'BAD_SIGNATURE', JSON.stringify(o));
  assert.equal(d.ingest(ev({ network: 'other' }), ctx()), 'WRONG_NETWORK');
  assert.notDeepEqual(d.signedBytes({ ...ev(), network: 'a', deviceId: 'bc' }), d.signedBytes({ ...ev(), network: 'ab', deviceId: 'c' }));
});
test('time window, unknown and revoked devices', () => {
  assert.equal(d.ingest(ev({ timestampMs: now - 10_001 }), ctx()), 'TOO_OLD');
  assert.equal(d.ingest(ev({ timestampMs: now + 1001 }), ctx()), 'FUTURE');
  assert.equal(d.ingest(ev({ deviceId: 'zz' }), ctx()), 'UNKNOWN_DEVICE');
  assert.equal(d.ingest(ev({ deviceId: 'r' }), ctx()), 'DEVICE_NOT_ACTIVE');
});
test('challenge is bound to the device, expires and is used once', () => {
  const c = ctx({ openChallenges: new Map([['c1', { deviceId: 'c', expiresAt: now + 1 }], ['c2', { deviceId: 'e', expiresAt: now + 1 }], ['c3', { deviceId: 'c', expiresAt: now }]]) });
  for (const challengeId of [undefined, 'c2', 'c3']) assert.equal(d.ingest(ev({ deviceId: 'c', challengeId }), c), 'BAD_CHALLENGE');
  assert.equal(d.ingest(ev({ deviceId: 'c', challengeId: 'c1' }), c), 'ACCEPTED');
  assert.equal(d.ingest(ev({ deviceId: 'c', challengeId: 'c1', seq: 2 }), c), 'BAD_CHALLENGE');
});
test('implied speed', () => {
  const berlin = { lat: 52.52, lon: 13.405, timestampMs: 0 }; const paris = { lat: 48.8566, lon: 2.3522, timestampMs: 60_000 };
  assert.ok(Math.abs(d.impliedSpeedMs(berlin, paris) - 14_630) < 100);
  assert.equal(d.impliedSpeedMs(berlin, { ...paris, timestampMs: 0 }), Infinity);
});
test('rewards never exceed the pool and exclude quarantined devices', () => {
  const lim = { poolMinor: 100n, capMinor: 100n, maxPerDeviceMinor: 100n }; const s = (deviceId, score, quarantined = false) => ({ deviceId, owner: deviceId, score, quarantined });
  const r = d.epochRewards([s('b', 1n), s('a', 1n), s('c', 1n), s('q', 99n, true)], lim);
  assert.deepEqual(r.rewards.map((x) => [x.deviceId, x.amountMinor]), [['a', 33n], ['b', 33n], ['c', 33n]]); assert.equal(r.totalMinor, 99n);
  assert.equal(d.epochRewards([s('a', 1n)], { ...lim, maxPerDeviceMinor: 10n }).totalMinor, 10n);
  assert.equal(d.epochRewards([], lim).totalMinor, 0n);
  assert.throws(() => d.epochRewards([s('a', 1n)], { ...lim, poolMinor: 101n }));
  assert.throws(() => d.epochRewards([s('a', 1n), s('a', 1n)], lim));
  assert.throws(() => d.epochRewards([s('a', -1n)], lim));
  assert.throws(() => d.epochRewards([{ ...s('a', 1n), quarantined: undefined }], lim));
});

// Regression tests for review findings.
test('a pruned store does not reopen the replay window', () => {
  const c = ctx(); const e = ev({ timestampMs: now + 1000 }); // as far ahead as allowed, so it stays in the window longest
  assert.equal(d.ingest(e, c), 'ACCEPTED');
  for (let t = now; t <= now + 1000 + 10_000; t += 500) { c.store.prune(t, c); assert.equal(d.ingest(e, { ...c, now: t }), 'DUPLICATE', `t=${t - now}`); }
  c.store.prune(now + 11_001, c); assert.equal(d.ingest(e, { ...c, now: now + 11_001 }), 'TOO_OLD');
  assert.equal(c.store.size, 0, 'and then the row is really gone');
  assert.equal(d.retentionMs({ maxAgeMs: 10_000, maxFutureMs: 1000 }), 11_000);
});
test('a retry of a challenged event is a duplicate, not a bad challenge', () => {
  const c = ctx({ openChallenges: new Map([['c1', { deviceId: 'c', expiresAt: now + 1 }]]) });
  const e = ev({ deviceId: 'c', challengeId: 'c1' });
  assert.equal(d.ingest(e, c), 'ACCEPTED'); assert.equal(d.ingest(e, c), 'DUPLICATE');
  assert.equal(d.ingest(ev({ deviceId: 'c', challengeId: 'c1', payload: Buffer.from('other') }), c), 'CONFLICT');
});
test('missing limits and unknown status refuse instead of passing', () => {
  for (const o of [{ maxAgeMs: undefined }, { maxFutureMs: undefined }, { maxFutureMs: NaN }, { maxAgeMs: -1 }, { now: undefined }]) assert.throws(() => d.ingest(ev(), ctx(o)), /bad limit/, JSON.stringify(o));
  const dev = { publicKeyPem: pem(ed.publicKey), status: 'ACTIVE' };
  for (const challengeRequired of ['true', null, 1]) assert.equal(d.ingest(ev(), ctx({ devices: new Map([['e', { ...dev, challengeRequired }]]) })), 'BAD_DEVICE');
  const ch = ctx({ openChallenges: new Map([['c1', { deviceId: 'c' }]]) });
  assert.equal(d.ingest(ev({ deviceId: 'c', challengeId: 'c1' }), ch), 'BAD_CHALLENGE', 'a challenge without expiry is not open');
});
test('one device is paid once, whatever the case of its id', () => {
  const lim = { poolMinor: 100n, capMinor: 100n, maxPerDeviceMinor: 100n };
  assert.throws(() => d.epochRewards([{ deviceId: 'a', owner: 'o', score: 1n, quarantined: false }, { deviceId: 'A', owner: 'o', score: 1n, quarantined: false }], lim), /duplicate/);
  assert.throws(() => d.epochRewards([{ deviceId: undefined, owner: 'o', score: 1n, quarantined: false }], lim), /bad score/);
  assert.throws(() => d.epochRewards([{ deviceId: 'a', score: 1n, quarantined: false }], lim), /bad score/);
});
test('events read from JSON: payload is base64 and nothing else', () => {
  const e = ev(); const body = JSON.parse(JSON.stringify({ ...e, payload: e.payload.toString('base64') }));
  assert.equal(d.ingest(d.parseEvent(body), ctx()), 'ACCEPTED');
  for (const payload of ['not base64!', undefined, { type: 'Buffer', data: [1] }]) assert.throws(() => d.parseEvent({ ...body, payload }), /BAD_EVENT/);
  assert.throws(() => d.parseEvent({ ...body, status: 'ACTIVE' }), /BAD_EVENT/);
});
test('enrolment: the device key signs the challenge for this owner, once issued and unexpired', () => {
  const ch = { owner: 'user-1', deviceId: 'n1', value: 'rnd', expiresAt: now + 1 };
  const proof = (o = {}) => sign(null, d.enrolmentBytes({ network: 'net', deviceId: 'n1', owner: 'user-1', challengeId: 'c', challenge: 'rnd', ...o }), ed.privateKey).toString('base64');
  const body = (o = {}) => ({ deviceId: 'n1', publicKeyPem: pem(ed.publicKey), challengeId: 'c', signature: proof(), ...o });
  const go = (b = body(), o = {}) => d.verifyEnrolment(b, { network: 'net', ownerSub: 'user-1', challenge: ch, now, ...o });
  assert.deepEqual(go(), { deviceId: 'n1', publicKeyPem: pem(ed.publicKey), owner: 'user-1', status: 'PENDING' });
  for (const x of [{ status: 'ACTIVE' }, { owner: 'user-2' }]) assert.throws(() => go(body(x)), /BAD_ENROLMENT/);
  assert.throws(() => go(body(), { ownerSub: 'user-2' }), /BAD_CHALLENGE/);
  assert.throws(() => go(body(), { ownerSub: 'user-2', challenge: { ...ch, owner: 'user-2' } }), /BAD_SIGNATURE/, 'a proof does not move to another owner');
  for (const challenge of [undefined, { ...ch, expiresAt: now }, { ...ch, expiresAt: undefined }, { ...ch, deviceId: 'n2' }]) assert.throws(() => go(body(), { challenge }), /BAD_CHALLENGE/);
  assert.throws(() => go(body({ signature: proof({ network: 'other' }) })), /BAD_SIGNATURE/);
  assert.throws(() => go(body({ publicKeyPem: pem(ec.publicKey) })), /BAD_SIGNATURE/);
});
