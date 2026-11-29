// Device event verification, replay guard, plausibility check and capped epoch rewards. Node crypto only.
import { createPublicKey, verify } from 'node:crypto';

/** Exact bytes a device signs. Length-prefixed, so no two different events share an encoding. */
export function signedBytes({ network, deviceId, seq, timestampMs, challengeId, payload }) {
  const parts = ['depin-event-v1', network, deviceId, String(seq), String(timestampMs), challengeId ?? ''].map((s) => Buffer.from(s, 'utf8'));
  parts.push(Buffer.from(payload));
  return Buffer.concat(parts.flatMap((b) => { const n = Buffer.alloc(4); n.writeUInt32BE(b.length); return [n, b]; }));
}
/** device.publicKeyPem: Ed25519 or P-256. P-256 signatures are IEEE P1363 (r||s), the usual secure-element output.
 *  The algorithm comes from the registered key, never from the message. */
export const verifySignature = (device, event) => verifyBytes(device.publicKeyPem, signedBytes(event), event.signature);
function verifyBytes(publicKeyPem, bytes, signature) {
  if (typeof publicKeyPem !== 'string' || typeof signature !== 'string' || /PRIVATE KEY/.test(publicKeyPem)) return false;
  let key;
  try { key = createPublicKey(publicKeyPem); } catch { return false; }
  const sig = Buffer.from(signature, 'base64');
  if (key.asymmetricKeyType === 'ed25519') return verify(null, bytes, key, sig);
  if (key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails.namedCurve === 'prime256v1') return verify('sha256', bytes, { key, dsaEncoding: 'ieee-p1363' }, sig);
  return false;
}
/** How long a (device, seq) row must live. An event may be maxFutureMs ahead of our clock and is then accepted for
 *  maxAgeMs after its own timestamp, so maxAgeMs alone would let it be replayed after pruning. */
export const retentionMs = ({ maxAgeMs, maxFutureMs }) => maxAgeMs + maxFutureMs;
/** Bytes the device key signs to enrol. `owner` is the subject of the verified token, so a proof cannot be moved to another owner. */
export function enrolmentBytes({ network, deviceId, owner, challengeId, challenge }) {
  return Buffer.concat(['depin-enrol-v1', network, deviceId, owner, challengeId, challenge].flatMap((v) => {
    if (typeof v !== 'string' || !v) throw new Error('BAD_ENROLMENT');
    const b = Buffer.from(v, 'utf8'); const n = Buffer.alloc(4); n.writeUInt32BE(b.length); return [n, b];
  }));
}
/** body: {deviceId, publicKeyPem, challengeId, signature}. `challenge` is the stored, unexpired record, consumed once
 *  before this call; `ownerSub` comes from the token. Returns the row to store; it starts PENDING until an operator activates it. */
export function verifyEnrolment(body, { network, ownerSub, challenge, now }) {
  const bad = (m) => { throw new Error(m); };
  if (!body || Object.keys(body).some((k) => !['deviceId', 'publicKeyPem', 'challengeId', 'signature'].includes(k))) bad('BAD_ENROLMENT');
  if (!challenge || challenge.owner !== ownerSub || challenge.deviceId !== body.deviceId || !(challenge.expiresAt > now)) bad('BAD_CHALLENGE');
  const bytes = enrolmentBytes({ network, deviceId: body.deviceId, owner: ownerSub, challengeId: body.challengeId, challenge: challenge.value });
  if (!verifyBytes(body.publicKeyPem, bytes, body.signature)) bad('BAD_SIGNATURE');
  return { deviceId: body.deviceId, publicKeyPem: body.publicKeyPem, owner: ownerSub, status: 'PENDING' };
}
/** Reference store. In SQL: UNIQUE (device_id, seq), and treat a conflict with a different hash as an alarm. */
export class EventStore {
  #m = new Map();
  get size() { return this.#m.size; }
  static #key(deviceId, seq) { return JSON.stringify([deviceId, seq]); }
  /** NEW if unknown; otherwise DUPLICATE or CONFLICT. Changes nothing. */
  peek(deviceId, seq, hash) {
    const old = this.#m.get(EventStore.#key(deviceId, seq));
    return old === undefined ? 'NEW' : old.hash === hash ? 'DUPLICATE' : 'CONFLICT';
  }
  insert(deviceId, seq, hash, at = Infinity) {
    const r = this.peek(deviceId, seq, hash);
    if (r === 'NEW') this.#m.set(EventStore.#key(deviceId, seq), { hash, at });
    return r;
  }
  prune(now, limits) { for (const [k, v] of this.#m) if (now - v.at > retentionMs(limits)) this.#m.delete(k); }
}
const EVENT_FIELDS = ['network', 'deviceId', 'seq', 'timestampMs', 'challengeId', 'payload', 'signature'];
/** HTTP body to event: payload is standard base64; unknown fields are refused. */
export function parseEvent(body) {
  const bad = () => { throw new Error('BAD_EVENT'); };
  if (!body || typeof body !== 'object' || Object.keys(body).some((k) => !EVENT_FIELDS.includes(k))) bad();
  if (typeof body.payload !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(body.payload)) bad();
  return { ...body, payload: Buffer.from(body.payload, 'base64') };
}
/** Accepts buffered, out-of-order uploads inside maxAgeMs; each (device, seq) counts once. */
export function ingest(event, { devices, store, network, now, maxAgeMs, maxFutureMs, openChallenges }) {
  for (const v of [now, maxAgeMs, maxFutureMs]) if (!Number.isFinite(v) || v < 0) throw new Error('bad limit');
  if (event.network !== network) return 'WRONG_NETWORK';
  const device = devices.get(event.deviceId);
  if (!device) return 'UNKNOWN_DEVICE';
  if (device.status !== 'ACTIVE') return 'DEVICE_NOT_ACTIVE';
  if (![true, false, undefined].includes(device.challengeRequired)) return 'BAD_DEVICE';
  if (!Number.isSafeInteger(event.seq) || event.seq < 0 || !Number.isSafeInteger(event.timestampMs)) return 'BAD_EVENT';
  if (event.timestampMs > now + maxFutureMs) return 'FUTURE';
  if (event.timestampMs < now - maxAgeMs) return 'TOO_OLD';
  let ok = false;
  try { ok = verifySignature(device, event); } catch { /* malformed key or signature */ }
  if (!ok) return 'BAD_SIGNATURE';
  const hash = signedBytes(event).toString('base64');
  // Before the challenge: its first use consumed the challenge, so a retry after a lost response must not look bad.
  const seen = store.peek(event.deviceId, event.seq, hash);
  if (seen !== 'NEW') return seen;
  if (device.challengeRequired) {
    const ch = openChallenges?.get(event.challengeId);
    if (!ch || ch.deviceId !== event.deviceId || !(ch.expiresAt > now)) return 'BAD_CHALLENGE';
  }
  const r = store.insert(event.deviceId, event.seq, hash, now); // decides the race between parallel copies
  if (r === 'NEW' && device.challengeRequired) openChallenges.delete(event.challengeId);
  return r === 'NEW' ? 'ACCEPTED' : r;
}
/** Great-circle speed between two fixes. A screen, not proof: self-reported position can be forged. */
export function impliedSpeedMs(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  const metres = 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
  const s = Math.abs(b.timestampMs - a.timestampMs) / 1000;
  return s === 0 ? (metres === 0 ? 0 : Infinity) : metres / s;
}
/** Pro-rata split, rounded down. Quarantined devices get nothing and do not dilute. Total never exceeds the pool. */
export function epochRewards(scores, { poolMinor, capMinor, maxPerDeviceMinor }) {
  for (const v of [poolMinor, capMinor, maxPerDeviceMinor]) if (typeof v !== 'bigint' || v <= 0n) throw new Error('bad limit');
  if (poolMinor > capMinor) throw new Error('pool exceeds cap');
  const ids = new Set();
  for (const s of scores) {
    if (typeof s.deviceId !== 'string' || !s.deviceId || !s.owner || typeof s.score !== 'bigint' || s.score < 0n || typeof s.quarantined !== 'boolean') throw new Error(`bad score ${s.deviceId}`);
    const id = s.deviceId.toLowerCase();
    if (ids.has(id)) throw new Error(`duplicate device ${s.deviceId}`);
    ids.add(id);
  }
  const ok = scores.filter((s) => !s.quarantined && s.score > 0n);
  const total = ok.reduce((a, s) => a + s.score, 0n);
  const rewards = ok.map((s) => { const r = (poolMinor * s.score) / total; return { deviceId: s.deviceId, owner: s.owner, amountMinor: r > maxPerDeviceMinor ? maxPerDeviceMinor : r }; })
    .filter((r) => r.amountMinor > 0n).sort((a, b) => (a.deviceId < b.deviceId ? -1 : 1));
  return { rewards, totalMinor: rewards.reduce((a, r) => a + r.amountMinor, 0n) };
}
