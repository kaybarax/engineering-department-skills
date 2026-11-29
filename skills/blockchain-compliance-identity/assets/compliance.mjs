// Policy decision point, single-use login nonces and webhook verification.
// Evaluates rules a compliance owner supplied; it contains no legal conclusions of its own.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** Every kind this service evaluates; true = value moves, so travel-rule evidence is needed. Anything else is denied. */
export const KINDS = Object.freeze({
  LOGIN: false, ONBOARDING: false, CREDENTIAL_CHECK: false,
  TRANSFER: true, DEPOSIT: true, WITHDRAWAL: true, PAYMENT: true, PAYOUT: true, REFUND: true, MINT: true, REDEMPTION: true, BRIDGE: true,
});
const RULES = ['ALLOW', 'MANUAL_REVIEW', 'DENY'];
const TRAVEL = ['REQUIRED_FOR_ALL_TRANSFERS', 'HOOK_DECIDES'];
const upper = (v) => (typeof v === 'string' ? v.toUpperCase() : undefined);
const own = (o, k) => (k !== undefined && Object.hasOwn(o, k) ? o[k] : undefined);
/** A policy with a missing or misspelt rule is refused; an absent rule must never mean "no rule". */
export const policyProblem = (p) =>
  (!Array.isArray(p.requiredCredentials) || p.requiredCredentials.some((c) => typeof c !== 'string' || !c) ? 'requiredCredentials'
    : !(Number.isFinite(p.screeningMaxAgeMs) && p.screeningMaxAgeMs > 0) ? 'screeningMaxAgeMs'
      : !TRAVEL.includes(p.travelRule) ? 'travelRule'
        : !p.jurisdictions || Object.entries(p.jurisdictions).some(([k, v]) => k !== upper(k) || !RULES.includes(v)) ? 'jurisdictions' : null);

/** policy: {version, signoffId, signoffExpiresAt, screeningMaxAgeMs, requiredCredentials[] (may be [], never absent),
 *  jurisdictions: {[UPPERCASE code]: "ALLOW"|"MANUAL_REVIEW"|"DENY"}, travelRule: "REQUIRED_FOR_ALL_TRANSFERS"|"HOOK_DECIDES"}
 *  Pass only current credentials: one revoked credential of a required type denies. */
export function evaluate(input, policy, now) {
  const out = (decision, reason) => ({ decision, reason, policyVersion: policy?.version ?? null, evaluatedAt: now });
  if (!policy?.version || !policy.signoffId || !(Date.parse(policy.signoffExpiresAt) > now)) return out('DENY', 'POLICY_NOT_SIGNED_OFF');
  if (policyProblem(policy)) return out('DENY', 'POLICY_INVALID');
  const kind = upper(input.kind);
  const movesValue = own(KINDS, kind);
  if (typeof movesValue !== 'boolean') return out('DENY', 'UNKNOWN_KIND');
  if (input.locallyDenied !== false) return out('DENY', 'LOCAL_DENYLIST'); // unknown counts as denied
  const parties = input.parties;
  if (!Array.isArray(parties) || parties.length === 0) return out('DENY', 'NO_PARTIES');
  let review = null;
  const flag = (r) => { review ??= r; };
  for (const p of parties) { // every party: sender, recipient, beneficial owner as the policy owner defines
    const s = p.screening;
    const status = upper(s?.status);
    if (status === 'HIT') return out('DENY', 'SANCTIONS_HIT');
    const fresh = s && Number.isFinite(s.checkedAt) && s.checkedAt <= now && now - s.checkedAt <= policy.screeningMaxAgeMs;
    if (status !== 'CLEAR' || !fresh) flag('SCREENING_UNAVAILABLE_OR_STALE');
    const rule = own(policy.jurisdictions, upper(p.jurisdiction));
    if (rule === 'DENY') return out('DENY', 'JURISDICTION');
    if (rule !== 'ALLOW') flag('JURISDICTION_UNKNOWN_OR_REVIEW');
    for (const type of policy.requiredCredentials) {
      const held = (p.credentials ?? []).filter((x) => x.type === type && x.walletProven === true);
      if (held.length === 0 || held.some((c) => c.revoked !== false) || !held.some((c) => Number.isFinite(c.expiresAt) && c.expiresAt > now)) return out('DENY', `CREDENTIAL_${type}`);
    }
  }
  if (movesValue) {
    const t = input.travelRule;
    const status = upper(t?.status);
    const exempt = policy.travelRule === 'HOOK_DECIDES' && status === 'NOT_REQUIRED' && Boolean(t.ruleRef);
    if (status === 'REJECTED') return out('DENY', 'TRAVEL_RULE_REJECTED');
    if (status !== 'COMPLETED' && !exempt) flag('TRAVEL_RULE_INCOMPLETE');
  }
  return review ? out('MANUAL_REVIEW', review) : out('ALLOW', 'OK');
}

/** Reference store. In production use one atomic operation (Redis GETDEL, or DELETE ... RETURNING). */
export class NonceStore {
  #m = new Map();
  issue({ address, domain, chainId }, ttlMs, now) {
    if (!address || !domain || !Number.isSafeInteger(chainId)) throw new Error('nonce needs address, domain and chainId');
    const nonce = randomBytes(16).toString('hex');
    this.#m.set(nonce, { address: address.toLowerCase(), domain, chainId, expiresAt: now + ttlMs });
    return nonce;
  }
  /** Consume before verifying the signature, so a failed attempt also burns the nonce. */
  consume(nonce, { address, domain, chainId }, now) {
    const r = this.#m.get(nonce);
    this.#m.delete(nonce);
    return Boolean(r && r.expiresAt > now && r.address === address.toLowerCase() && r.domain === domain && r.chainId === chainId);
  }
}

/** Generic HMAC-SHA256 over `${timestamp}.${rawBody}`. Vendors differ: follow the vendor's documented
 *  scheme, keep the raw bytes, the age limit, the constant-time compare and the event-id dedupe. */
export function verifyWebhook({ rawBody, timestamp, signatureHex, eventId, secret, now, maxAgeMs = 300_000, seen }) {
  if (!secret) throw new Error('webhook secret is empty');
  if (!/^\d+$/.test(String(timestamp)) || Math.abs(now - Number(timestamp)) > maxAgeMs) return 'STALE';
  const want = createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
  const got = /^[0-9a-f]{64}$/i.test(signatureHex ?? '') ? Buffer.from(signatureHex, 'hex') : Buffer.alloc(32);
  if (!timingSafeEqual(want, got)) return 'BAD_SIGNATURE';
  if (typeof eventId !== 'string' || !eventId) return 'BAD_EVENT_ID';
  if (seen.has(eventId)) return 'DUPLICATE'; // eventId must come from the signed body
  seen.add(eventId);
  return 'OK';
}
