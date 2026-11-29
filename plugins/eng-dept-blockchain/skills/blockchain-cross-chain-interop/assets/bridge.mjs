// Cross-chain route policy, operation state machine, and inbound message replay guard.
// Reference with in-memory state: persist with the unique constraints named in SKILL.md.
export class InteropError extends Error { constructor(code, m = code) { super(m); this.code = code; } }

/** One spelling per identifier: hex is lower-cased without leading zeros, decimals lose leading zeros, parts of
 *  "a/b/c" ids are treated one by one. Anything else (base58) is case sensitive and kept. Returns null when unusable. */
export function canonicalId(v) {
  if (typeof v !== 'string' || v === '' || /\s/.test(v)) return null;
  const parts = v.split('/').map((p) => {
    if (/^0x[0-9a-f]+$/i.test(p)) return `0x${p.slice(2).toLowerCase().replace(/^0+(?=.)/, '')}`;
    if (/^[0-9a-f]{64}$/i.test(p)) return `0x${p.toLowerCase().replace(/^0+(?=.)/, '')}`;
    if (/^\d+$/.test(p)) return p.replace(/^0+(?=.)/, '');
    return p === '' || /^0x/i.test(p) ? null : p;
  });
  return parts.includes(null) ? null : parts.join('/');
}

/** config: {version, routes:[{provider, sourceChainId, destChainId, asset, enabled, maxTxMinor, maxHourlyMinor,
 *  maxDelayMs}], breaker:{failures, windowMs}}; amounts are decimal strings. */
export class BridgePolicy {
  #spend = new Map(); #fails = new Map(); #tripped = new Set(); #used = new Set();
  constructor(config) {
    if (!config.routes?.length) throw new InteropError('NO_ROUTES');
    if (!(config.breaker?.failures > 0) || !(config.breaker?.windowMs > 0)) throw new InteropError('BAD_BREAKER');
    this.config = config; this.routes = new Map();
    for (const r of config.routes) {
      if (!Number.isSafeInteger(r.sourceChainId) || !Number.isSafeInteger(r.destChainId) || !r.provider || !r.asset) throw new InteropError('BAD_ROUTE');
      const k = BridgePolicy.key(r);
      if (this.routes.has(k)) throw new InteropError('DUPLICATE_ROUTE', k);
      if (typeof r.enabled !== 'boolean' || !(r.maxDelayMs > 0) || r.sourceChainId === r.destChainId) throw new InteropError('BAD_ROUTE', k);
      for (const f of ['maxTxMinor', 'maxHourlyMinor']) if (!/^[1-9]\d*$/.test(r[f] ?? '')) throw new InteropError('BAD_ROUTE', `${k} ${f}`);
      this.routes.set(k, r);
    }
  }
  static key(r) { return `${String(r.provider).toLowerCase()}|${r.sourceChainId}|${r.destChainId}|${String(r.asset).toLowerCase()}`; }
  #check(req, now) {
    if (!Number.isFinite(now)) throw new InteropError('BAD_TIME');
    const k = BridgePolicy.key(req); const r = this.routes.get(k);
    if (!r) throw new InteropError('ROUTE_NOT_ALLOWED');
    if (!r.enabled) throw new InteropError('ROUTE_DISABLED');
    if (this.#tripped.has(k)) throw new InteropError('BREAKER_OPEN');
    if (typeof req.amountMinor !== 'bigint' || req.amountMinor <= 0n) throw new InteropError('BAD_AMOUNT');
    if (req.amountMinor > BigInt(r.maxTxMinor)) throw new InteropError('TX_CAP');
    const recent = (this.#spend.get(k) ?? []).filter((s) => now - s.at < 3_600_000);
    if (recent.reduce((a, s) => a + s.amountMinor, 0n) + req.amountMinor > BigInt(r.maxHourlyMinor)) throw new InteropError('HOURLY_CAP');
    return { k, r, recent };
  }
  /** A quote only checks. */
  check(req, now) { return this.#check(req, now).r; }
  /** Building a transaction reserves volume, once per operation id. Must be atomic in storage. */
  reserve(operationId, req, now) {
    if (!/^[A-Za-z0-9_-]+$/.test(operationId ?? '')) throw new InteropError('BAD_OPERATION_ID');
    const id = operationId.toLowerCase();
    if (this.#used.has(id)) throw new InteropError('DUPLICATE_OPERATION');
    const { k, r, recent } = this.#check(req, now);
    this.#used.add(id);
    this.#spend.set(k, [...recent, { amountMinor: req.amountMinor, at: now }]);
    return r;
  }
  reportFailure(req, now) {
    const k = BridgePolicy.key(req);
    const f = [...(this.#fails.get(k) ?? []), now].filter((t) => now - t < this.config.breaker.windowMs);
    this.#fails.set(k, f);
    if (f.length >= this.config.breaker.failures) this.#tripped.add(k);
  }
  /** Only a person closes the breaker. */
  reset(req, operator) {
    if (!operator) throw new InteropError('OPERATOR_REQUIRED');
    const k = BridgePolicy.key(req); this.#tripped.delete(k); this.#fails.delete(k);
  }
}

export const NEXT = Object.freeze({
  PREPARED: ['SOURCE_SUBMITTED', 'ABANDONED'],
  SOURCE_SUBMITTED: ['SOURCE_CONFIRMED', 'SOURCE_FAILED', 'STUCK_MANUAL_REVIEW'],
  SOURCE_CONFIRMED: ['SOURCE_FINALIZED', 'SOURCE_SUBMITTED', 'STUCK_MANUAL_REVIEW'], // back on a reorg
  SOURCE_FINALIZED: ['IN_FLIGHT', 'STUCK_MANUAL_REVIEW'],
  IN_FLIGHT: ['DEST_SUBMITTED', 'DEST_EXECUTED', 'STUCK_MANUAL_REVIEW', 'REFUND_PENDING'],
  DEST_SUBMITTED: ['DEST_EXECUTED', 'IN_FLIGHT', 'STUCK_MANUAL_REVIEW'],
  DEST_EXECUTED: ['COMPLETED', 'DEST_SUBMITTED', 'IN_FLIGHT'], // back on a destination reorg
  REFUND_PENDING: ['REFUNDED', 'STUCK_MANUAL_REVIEW'],
  STUCK_MANUAL_REVIEW: ['IN_FLIGHT', 'DEST_EXECUTED', 'REFUND_PENDING'], // a person, with evidence
  COMPLETED: [], REFUNDED: [], SOURCE_FAILED: [], ABANDONED: [],
});
const EVIDENCE = {
  SOURCE_SUBMITTED: ['sourceTxHash'], SOURCE_FINALIZED: ['sourceFinalizedBlock'], IN_FLIGHT: ['messageId'],
  DEST_EXECUTED: ['destTxHash'], COMPLETED: ['destFinalizedBlock'], REFUND_PENDING: ['refundReason'], REFUNDED: ['refundTxHash'],
  SOURCE_FAILED: ['failureProof'], // reverted and final, or the sender nonce was consumed by another final transaction
};
// Fixed once set; the rest must be supplied again with each transition that needs it.
const FIXED = { sourceTxHash: 'SOURCE_TX_CHANGED', messageId: 'MESSAGE_CHANGED' };
// Evidence about the destination is void once the operation leaves the destination states.
const DEST_FIELDS = ['destTxHash', 'destFinalizedBlock'];
const usable = (f, v) => (f.endsWith('Block') ? Number.isSafeInteger(v) && v > 0 : typeof v === 'string' && v.trim() !== '');
const same = (a, b) => (canonicalId(a) ?? a) === (canonicalId(b) ?? b);
/** `operator` is the `sub` of the verified token. Only the fields listed for `to` are stored; anything else is refused. */
export function advance(op, to, evidence = {}, now) {
  if (!NEXT[op.state]?.includes(to)) throw new InteropError('ILLEGAL_TRANSITION', `${op.state} -> ${to}`);
  const required = EVIDENCE[to] ?? [];
  for (const k of Object.keys(evidence)) if (k !== 'operator' && k !== 'sourceTxHash' && !required.includes(k)) throw new InteropError('UNEXPECTED_EVIDENCE', k);
  if (op.state === 'STUCK_MANUAL_REVIEW' && !usable('operator', evidence.operator)) throw new InteropError('OPERATOR_REQUIRED');
  for (const [f, code] of Object.entries(FIXED)) if (op[f] && evidence[f] !== undefined && !same(op[f], evidence[f])) throw new InteropError(code);
  for (const f of required) if (!usable(f, f in FIXED ? evidence[f] ?? op[f] : evidence[f])) throw new InteropError('EVIDENCE_REQUIRED', f);
  const next = { ...op, ...evidence, state: to, updatedAt: now };
  for (const f of Object.keys(FIXED)) if (op[f]) next[f] = op[f];
  if (!['DEST_EXECUTED', 'COMPLETED'].includes(to)) for (const f of DEST_FIELDS) delete next[f];
  return next;
}
const CLOSED = ['COMPLETED', 'REFUNDED', 'SOURCE_FAILED', 'ABANDONED'];
/** Alerts come from age, not from a state change: late is not failed, and must never trigger a second send.
 *  Set `startedAt` when the operation is created; an operation without it counts as delayed. */
export const isDelayed = (op, route, now) =>
  op.state !== 'PREPARED' && !CLOSED.includes(op.state) && !(Number.isFinite(op.startedAt) && now - op.startedAt <= route.maxDelayMs);

/** Off-chain consumer guard. An on-chain receiver needs its own check in the contract. */
export class ReplayGuard {
  #done = new Map();
  constructor({ localChainId, localReceiver, trustedSenders }) {
    this.localChainId = localChainId; this.localReceiver = canonicalId(localReceiver);
    if (!this.localReceiver || trustedSenders.some((s) => !canonicalId(s.sender))) throw new InteropError('BAD_GUARD');
    this.trusted = new Set(trustedSenders.map(ReplayGuard.#from));
  }
  static #from(m) { return `${String(m.provider).toLowerCase()}|${m.sourceChainId}|${canonicalId(m.sender)}`; }
  /** Store the canonical id. Call inside the transaction that applies the effect. Returns false for an exact repeat. */
  accept(m) {
    if (m.sourceFinalized !== true || m.attested !== true) throw new InteropError('NOT_FINAL_OR_ATTESTED');
    if (m.destChainId !== this.localChainId || canonicalId(m.receiver) !== this.localReceiver) throw new InteropError('WRONG_DESTINATION');
    if (!this.trusted.has(ReplayGuard.#from(m))) throw new InteropError('UNTRUSTED_SENDER');
    const id = canonicalId(m.messageId); const payload = canonicalId(m.payloadHash);
    if (!id || !payload) throw new InteropError('BAD_MESSAGE');
    const k = `${String(m.provider).toLowerCase()}|${m.sourceChainId}|${id}`;
    const prev = this.#done.get(k);
    if (prev !== undefined && prev !== payload) throw new InteropError('MESSAGE_CONFLICT');
    if (prev !== undefined) return false;
    this.#done.set(k, payload);
    return true;
  }
}
