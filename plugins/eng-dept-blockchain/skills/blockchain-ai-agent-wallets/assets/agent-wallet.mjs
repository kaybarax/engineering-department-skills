// Policy engine for AI-agent wallets: typed intents, caps, approvals, replay guard, freeze, audit chain.
// Runs outside the agent process. Single-process reference: run `submit` and `takeForSigning` inside one
// database transaction that locks the agent row, so two requests cannot both pass a cap.
import { createHash } from 'node:crypto';

const DAY = 86_400_000;
const HOUR = 3_600_000;
export class WalletError extends Error { constructor(code) { super(code); this.code = code; } }
const sha = (s) => createHash('sha256').update(s).digest('hex');
/** Sorted keys, bigint as decimal string, undefined members absent as in JSON. Both sides must hash exactly this.
 *  Anything else without a JSON form (Map, Date, NaN, cycles) throws: it would hash like another value. */
export function canonical(o, inside = []) {
  if (typeof o === 'bigint') return `"${o}"`;
  if (o === null || ['string', 'boolean'].includes(typeof o) || Number.isFinite(o)) return JSON.stringify(o);
  if (typeof o !== 'object' || inside.includes(o)) throw new WalletError('NOT_CANONICAL');
  const path = [...inside, o];
  if (Array.isArray(o)) return `[${Array.from(o, (x) => canonical(x, path)).join(',')}]`;
  const proto = Object.getPrototypeOf(o);
  if ((proto !== null && !Object.hasOwn(proto, 'isPrototypeOf')) || Object.getOwnPropertySymbols(o).length) throw new WalletError('NOT_CANONICAL');
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k], path)}`).join(',')}}`;
}
export const intentHash = (i) => sha(canonical(i));
/** Signing without a person is possible only on these chains. Not configurable: a policy must not be able to call a
 *  mainnet a testnet. Any other chain is a value chain: off unless listed in policy.valueChainIds, and a person
 *  approves every transfer on it. */
export const TESTNETS = Object.freeze([31337, 80002, 84532, 421614, 11155111]);
export const SIGNER_MODES = Object.freeze(['disabled', 'multisig-queue', 'session-key', 'kms']);
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const positiveInt = (v) => Number.isSafeInteger(v) && v > 0;
const requireTime = (now) => { if (!Number.isFinite(now)) throw new WalletError('BAD_TIME'); };
const person = (v) => String(v).trim().toLowerCase();
const POLICY_KEYS = ['version', 'agentId', 'allow', 'autoMaxMinor', 'perTxMaxMinor', 'max24hMinor', 'maxTxPerHour', 'maxIntentTtlMs', 'approvalTtlMs', 'freezeAfterDenials', 'valueChainIds'];
const FIELDS = ['intentId', 'agentId', 'chainId', 'actionType', 'tokenAddress', 'recipient', 'amountMinor', 'reason', 'expiresAt'];

export class AgentWallet {
  /** policy: {version, agentId, allow:[{chainId, tokenAddress, recipients[]}], autoMaxMinor, perTxMaxMinor,
   *  max24hMinor, maxTxPerHour, maxIntentTtlMs, approvalTtlMs, freezeAfterDenials, valueChainIds?: []}; amounts are bigint.
   *  maxIntentTtlMs is at most 24 h: a longer-lived approval could outlive the window it is counted in.
   *  operators: {[token sub]: ["approver"|"freezer"|"admin"]}. An agent is never a principal here.
   *  signerMode: the deployment's SIGNER_MODE. */
  constructor(policy, operators, { signerMode = 'disabled' } = {}) {
    if (!SIGNER_MODES.includes(signerMode)) throw new WalletError('BAD_SIGNER_MODE');
    if (new Set(Object.keys(operators).map(person)).size !== Object.keys(operators).length) throw new WalletError('DUPLICATE_OPERATOR');
    this.signerMode = signerMode; this.operators = operators; this.frozen = false; this.denials = 0;
    this.intents = new Map(); this.proposals = new Map(); this.audit = [];
    this.#setPolicy(policy);
  }
  #setPolicy(p) {
    for (const k of ['autoMaxMinor', 'perTxMaxMinor', 'max24hMinor']) if (typeof p[k] !== 'bigint' || p[k] < 0n) throw new WalletError('BAD_POLICY');
    for (const k of ['maxTxPerHour', 'maxIntentTtlMs', 'approvalTtlMs', 'freezeAfterDenials']) if (!positiveInt(p[k])) throw new WalletError('BAD_POLICY');
    if (p.maxIntentTtlMs > DAY) throw new WalletError('BAD_POLICY');
    if (Object.keys(p).some((k) => !POLICY_KEYS.includes(k))) throw new WalletError('BAD_POLICY');
    if (!p.version || !p.agentId || !Array.isArray(p.allow) || p.autoMaxMinor > p.perTxMaxMinor || p.perTxMaxMinor > p.max24hMinor) throw new WalletError('BAD_POLICY');
    const value = p.valueChainIds ?? [];
    if (!Array.isArray(value) || !value.every(positiveInt)) throw new WalletError('BAD_POLICY');
    for (const a of p.allow) {
      if (!positiveInt(a.chainId) || !ADDRESS.test(a.tokenAddress ?? '') || !Array.isArray(a.recipients) || !a.recipients.every((r) => ADDRESS.test(r))) throw new WalletError('BAD_POLICY');
      if (!TESTNETS.includes(a.chainId) && !value.includes(a.chainId)) throw new WalletError('VALUE_CHAIN_NOT_ENABLED');
    }
    if (Object.keys(this.operators).some((o) => person(o) === person(p.agentId))) throw new WalletError('AGENT_CANNOT_BE_OPERATOR');
    this.policy = p;
  }
  #log(event, data, now) {
    const body = { seq: this.audit.length, at: now, event, policyVersion: this.policy.version, prev: this.audit.at(-1)?.hash ?? '0'.repeat(64), ...data };
    this.audit.push(Object.freeze({ ...body, hash: sha(canonical(body)) }));
  }
  #role(principal, role) { if (!Object.hasOwn(this.operators, principal) || !this.operators[principal].includes(role)) throw new WalletError('FORBIDDEN'); }
  /** Reservations. A transfer that may still move money counts until it is resolved, however old it is. */
  #spending(now) {
    return [...this.intents.values()].filter((r) => ['APPROVED', 'PENDING_APPROVAL', 'SIGNING', 'SUBMITTED'].includes(r.status)
      || (r.status === 'CONFIRMED' && now - r.at < DAY));
  }
  /** Intents of the last hour that still count; a transfer that is out or unresolved counts however old it is. */
  #lastHour(now, statuses) {
    return [...this.intents.values()].filter((r) => ['SIGNING', 'SUBMITTED'].includes(r.status) || (statuses.includes(r.status) && now - r.at < HOUR));
  }
  #expireStale(now) {
    for (const [id, r] of this.intents) if ((r.status === 'PENDING_APPROVAL' && now >= r.approvalDeadline) || (r.status === 'APPROVED' && now >= r.intent.expiresAt)) this.intents.set(id, { ...r, status: 'EXPIRED' });
  }
  #freeze(by, now) {
    this.frozen = true;
    for (const [k, r] of this.intents) if (['APPROVED', 'PENDING_APPROVAL'].includes(r.status)) this.intents.set(k, { ...r, status: 'VOIDED' });
    this.proposals.clear();
    this.#log('FROZEN', { by }, now);
  }
  #capProblem(i, now) {
    const p = this.policy;
    if (i.amountMinor > p.perTxMaxMinor) return 'PER_TX_CAP';
    if (this.#spending(now).reduce((a, r) => a + r.intent.amountMinor, 0n) + i.amountMinor > p.max24hMinor) return 'CAP_24H';
    if (this.#lastHour(now, ['APPROVED', 'PENDING_APPROVAL', 'CONFIRMED']).length >= p.maxTxPerHour) return 'VELOCITY';
    return null;
  }
  #allowRule(i) {
    return this.policy.allow.find((a) => a.chainId === i.chainId && a.tokenAddress.toLowerCase() === i.tokenAddress.toLowerCase());
  }
  /** callerAgentId comes from the authenticated token, never from the request body. */
  submit(callerAgentId, intent, now) {
    requireTime(now);
    this.#expireStale(now);
    if (callerAgentId !== this.policy.agentId || intent?.agentId !== callerAgentId) throw new WalletError('FORBIDDEN');
    const addr = (s) => ADDRESS.test(s ?? '');
    const bad = Object.keys(intent).length !== FIELDS.length || FIELDS.some((f) => !(f in intent)) // unknown fields such as calldata are refused
      || typeof intent.amountMinor !== 'bigint' || intent.amountMinor <= 0n || intent.actionType !== 'ERC20_TRANSFER'
      || typeof intent.intentId !== 'string' || !intent.intentId || !Number.isInteger(intent.chainId)
      || !addr(intent.tokenAddress) || !addr(intent.recipient) || typeof intent.reason !== 'string'
      || !Number.isSafeInteger(intent.expiresAt);
    if (bad) return this.#deny(null, 'BAD_SCHEMA', now);
    const hash = intentHash(intent);
    const prior = this.intents.get(intent.intentId);
    if (prior) return prior.hash === hash ? { decision: prior.status, reason: 'DUPLICATE' } : this.#deny(null, 'INTENT_ID_REUSED', now);
    if (this.frozen) return this.#deny(intent, 'FROZEN', now);
    if (!(intent.expiresAt > now && intent.expiresAt - now <= this.policy.maxIntentTtlMs)) return this.#deny(intent, 'EXPIRED', now);
    const rule = this.#allowRule(intent);
    if (!rule) return this.#deny(intent, 'NOT_ALLOWLISTED', now);
    const cap = this.#capProblem(intent, now);
    if (cap) return this.#deny(intent, cap, now);
    const known = rule.recipients.some((r) => r.toLowerCase() === intent.recipient.toLowerCase());
    const automatic = TESTNETS.includes(intent.chainId);
    const status = automatic && known && intent.amountMinor <= this.policy.autoMaxMinor ? 'APPROVED' : 'PENDING_APPROVAL';
    const rec = { intent: Object.freeze({ ...intent }), hash, status, at: now, known };
    if (status === 'PENDING_APPROVAL') rec.approvalDeadline = Math.min(now + this.policy.approvalTtlMs, intent.expiresAt);
    this.intents.set(intent.intentId, rec);
    this.denials = 0;
    this.#log(status, { intentId: intent.intentId, intentHash: hash }, now);
    return { decision: status, hash };
  }
  #deny(intent, reason, now) {
    if (intent) this.intents.set(intent.intentId, { intent, hash: intentHash(intent), status: 'DENIED', at: now });
    this.denials += 1;
    this.#log('DENIED', { intentId: intent?.intentId ?? null, reason }, now);
    if (!this.frozen && this.denials >= this.policy.freezeAfterDenials) this.#freeze('auto', now);
    return { decision: 'DENIED', reason };
  }
  decide(principal, intentId, { approve, approvedHash }, now) {
    this.#role(principal, 'approver');
    requireTime(now);
    const r = this.intents.get(intentId);
    if (r?.status !== 'PENDING_APPROVAL') throw new WalletError('NOT_PENDING');
    if (this.frozen) throw new WalletError('FROZEN');
    if (!(now < r.approvalDeadline)) { this.intents.set(intentId, { ...r, status: 'EXPIRED' }); throw new WalletError('APPROVAL_EXPIRED'); }
    if (approvedHash !== r.hash) throw new WalletError('HASH_MISMATCH');
    const status = approve === true ? 'APPROVED' : 'REJECTED';
    this.intents.set(intentId, { ...r, status, approvedBy: principal });
    this.#log(status, { intentId, intentHash: r.hash, by: principal }, now);
    return status;
  }
  /** Called by the signer. Hands an intent out once, and only if today's policy still permits it.
   *  simulation: {ok, tokenAddress, recipient, outflowMinor} from a fresh eth_call or fork run. */
  takeForSigning(intentId, simulation, now) {
    requireTime(now);
    const r = this.intents.get(intentId);
    if (this.signerMode === 'disabled') throw new WalletError('SIGNER_DISABLED');
    if (this.frozen) throw new WalletError('FROZEN');
    if (r?.status !== 'APPROVED') throw new WalletError('NOT_APPROVED');
    if (!TESTNETS.includes(r.intent.chainId) && !r.approvedBy) throw new WalletError('HUMAN_APPROVAL_REQUIRED');
    if (!(now < r.intent.expiresAt)) { this.intents.set(intentId, { ...r, status: 'EXPIRED' }); throw new WalletError('EXPIRED'); }
    if (!this.#allowRule(r.intent) || r.intent.amountMinor > this.policy.perTxMaxMinor) throw new WalletError('POLICY_CHANGED');
    this.#expireStale(now);
    const total = this.#spending(now).reduce((a, x) => a + x.intent.amountMinor, 0n); // includes this intent: it is APPROVED
    if (total > this.policy.max24hMinor) throw new WalletError('CAP_24H');
    // Approvals can pile up and be signed together, so the rate is checked on what was really handed out.
    if (this.#lastHour(now, ['CONFIRMED']).length >= this.policy.maxTxPerHour) throw new WalletError('VELOCITY');
    const i = r.intent;
    if (simulation?.ok !== true || simulation.outflowMinor !== i.amountMinor || simulation.tokenAddress?.toLowerCase() !== i.tokenAddress.toLowerCase()
      || simulation.recipient?.toLowerCase() !== i.recipient.toLowerCase()) throw new WalletError('SIMULATION_MISMATCH');
    this.intents.set(intentId, { ...r, status: 'SIGNING' });
    this.#log('SIGNING', { intentId, intentHash: r.hash }, now);
    return r.intent;
  }
  /** SUBMITTED is recorded before broadcast. FAILED needs proof that the transaction can never be mined
   *  (reverted and final, or its nonce consumed by another final transaction): it frees the cap. */
  record(intentId, status, { txHash, failureProof } = {}, now) {
    requireTime(now);
    const r = this.intents.get(intentId);
    const ok = { SIGNING: ['SUBMITTED', 'FAILED'], SUBMITTED: ['CONFIRMED', 'FAILED'] }[r?.status]?.includes(status);
    if (!ok) throw new WalletError('ILLEGAL_TRANSITION');
    if (status === 'SUBMITTED' && !txHash) throw new WalletError('TX_HASH_REQUIRED');
    if (status === 'FAILED' && !failureProof) throw new WalletError('FAILURE_PROOF_REQUIRED');
    const hash = txHash?.toLowerCase();
    if (r.txHash && hash && hash !== r.txHash) throw new WalletError('TX_HASH_CHANGED');
    const at = status === 'CONFIRMED' ? now : r.at; // the 24 h window runs from confirmation
    this.intents.set(intentId, { ...r, status, at, txHash: r.txHash ?? hash ?? null });
    this.#log(status, { intentId, txHash: r.txHash ?? hash ?? null, failureProof: failureProof ?? null }, now);
  }
  /** The signer calls this last, right before broadcast: a freeze during signing stops the transaction. */
  assertBroadcastAllowed(intentId) {
    if (this.frozen) throw new WalletError('FROZEN');
    if (this.intents.get(intentId)?.status !== 'SUBMITTED') throw new WalletError('NOT_SUBMITTED');
  }
  /** One person, at once. Voids every approval and every prepared change; freezing again voids newer ones too. */
  freeze(principal, now) { this.#role(principal, 'freezer'); this.#freeze(principal, now); }
  /** Unfreeze and policy changes need two different admins. `change` is {type:"unfreeze", reason} or {type:"policy", policy}. */
  propose(principal, change, now) {
    this.#role(principal, 'admin');
    requireTime(now);
    if (!['unfreeze', 'policy'].includes(change?.type)) throw new WalletError('BAD_CHANGE');
    if (change.type === 'unfreeze' && !this.frozen) throw new WalletError('NOT_FROZEN');
    if (change.type === 'policy' && (!this.frozen || change.policy?.agentId !== this.policy.agentId)) throw new WalletError('FREEZE_FIRST');
    const id = sha(canonical({ change, n: this.audit.length }));
    this.proposals.set(id, { change, by: principal, expiresAt: now + DAY });
    this.#log('PROPOSED', { id, by: principal, change }, now);
    return id;
  }
  confirm(principal, id, now) {
    this.#role(principal, 'admin');
    requireTime(now);
    const p = this.proposals.get(id);
    if (!p || now >= p.expiresAt) throw new WalletError('NO_PROPOSAL');
    if (person(p.by) === person(principal)) throw new WalletError('SECOND_PERSON_REQUIRED');
    if (p.change.type === 'unfreeze') { this.frozen = false; this.denials = 0; } else {
      if (!this.frozen) throw new WalletError('FREEZE_FIRST');
      this.#setPolicy(p.change.policy);
      for (const [k, r] of this.intents) if (['APPROVED', 'PENDING_APPROVAL'].includes(r.status)) this.intents.set(k, { ...r, status: 'EXPIRED' });
    }
    this.proposals.delete(id);
    this.#log(p.change.type === 'unfreeze' ? 'UNFROZEN' : 'POLICY_CHANGED', { id, by: principal }, now);
  }
}
/** Detects edits and reordering. Truncation is only visible if `expectedHead` was stored elsewhere. */
export function verifyAudit(records, expectedHead) {
  let prev = '0'.repeat(64);
  for (const [n, r] of records.entries()) {
    const { hash, ...body } = r;
    if (body.seq !== n || body.prev !== prev || sha(canonical(body)) !== hash) return false;
    prev = hash;
  }
  return expectedHead === undefined || prev === expectedHead;
}
