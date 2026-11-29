// Payment intent state machine, transfer matching, refunds and double-entry helpers.
// Pure functions: persist inside one database transaction, with the constraints in payments.sql.
// Amounts are bigint base units. Time is epoch milliseconds (use block time for transfers).
export const TRANSITIONS = Object.freeze({
  // Finalized money can disappear in any state, so every state can go to review.
  AWAITING_FUNDS: ['CONFIRMING', 'SETTLED', 'EXPIRED', 'UNDERPAID', 'CANCELLED', 'REVERSAL_REVIEW'],
  CONFIRMING: ['AWAITING_FUNDS', 'SETTLED', 'UNDERPAID', 'EXPIRED', 'REVERSAL_REVIEW'],
  SETTLED: ['REVERSAL_REVIEW'],
  UNDERPAID: ['REVERSAL_REVIEW', 'LATE_PAYMENT'],
  EXPIRED: ['LATE_PAYMENT', 'REVERSAL_REVIEW'],
  CANCELLED: ['LATE_PAYMENT', 'REVERSAL_REVIEW'],
  LATE_PAYMENT: ['REVERSAL_REVIEW'],
  REVERSAL_REVIEW: [], // a person decides; there is no automatic way out
});

export class PaymentError extends Error {
  constructor(code, message = code) { super(message); this.code = code; }
}
const lower = (s) => s.toLowerCase();
const requireMinor = (v, name) => {
  if (typeof v !== 'bigint' || v <= 0n) throw new PaymentError('INVALID_AMOUNT', `${name} must be a positive bigint`);
};
const requireTime = (v) => { if (!Number.isSafeInteger(v)) throw new PaymentError('INVALID_TIME'); };
const person = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
function move(intent, to) {
  if (intent.status === to) return intent;
  if (!TRANSITIONS[intent.status].includes(to)) throw new PaymentError('ILLEGAL_TRANSITION', `${intent.status} -> ${to}`);
  return { ...intent, status: to };
}

/** depositAddress must be used by exactly one intent: an ERC-20 transfer carries no memo. */
export function createIntent({ id, chainId, token, depositAddress, expectedMinor, expiresAt }) {
  requireMinor(expectedMinor, 'expectedMinor');
  requireTime(expiresAt);
  return { id, chainId, token: lower(token), depositAddress: lower(depositAddress), expectedMinor, expiresAt,
    status: 'AWAITING_FUNDS', transfers: [], refunds: [], events: [] };
}
export const transferKey = (t) => `${t.chainId}:${lower(t.txHash)}:${t.logIndex}`;
const sum = (items) => items.reduce((a, x) => a + x.amountMinor, 0n);
export const receivedMinor = (i) => sum(i.transfers.filter((t) => t.finalized));
/** Refunds that were paid out or may still be. Money in one of them cannot pay for the order. */
const reservedRefunds = (i) => sum(i.refunds.filter((r) => !['REJECTED', 'FAILED'].includes(r.status)));
/** Overpayment that is not refunded yet. */
export const excessMinor = (i) => { const x = receivedMinor(i) - reservedRefunds(i) - i.expectedMinor; return x > 0n ? x : 0n; };
const OPEN = ['AWAITING_FUNDS', 'CONFIRMING'];

function evaluate(intent) {
  const onTime = intent.transfers.filter((t) => t.blockTimeMs <= intent.expiresAt);
  const finalOnTime = sum(onTime.filter((t) => t.finalized));
  if (OPEN.includes(intent.status)) {
    if (finalOnTime - reservedRefunds(intent) >= intent.expectedMinor) {
      const s = move(intent, 'SETTLED');
      // The caller writes this event to the outbox in the same transaction.
      return { ...s, events: [...s.events, { type: 'PaymentSettled', intentId: s.id }] };
    }
    return move(intent, onTime.length > 0 ? 'CONFIRMING' : 'AWAITING_FUNDS');
  }
  if (['EXPIRED', 'CANCELLED', 'UNDERPAID'].includes(intent.status)
    && intent.transfers.some((t) => t.finalized && t.late)) return move(intent, 'LATE_PAYMENT');
  return intent;
}

/** `t` comes from our own node or indexer, never from a client. Re-applying a transfer is a no-op,
 *  except that finalized may go from false to true. */
export function applyTransfer(intent, t) {
  if (t.receiptStatus !== 'success') throw new PaymentError('TX_REVERTED');
  if (t.chainId !== intent.chainId) throw new PaymentError('WRONG_CHAIN');
  if (lower(t.token) !== intent.token) throw new PaymentError('WRONG_TOKEN');
  if (lower(t.to) !== intent.depositAddress) throw new PaymentError('WRONG_RECIPIENT');
  requireMinor(t.amountMinor, 'amountMinor');
  if (typeof t.finalized !== 'boolean' || !Number.isSafeInteger(t.blockTimeMs) || !Number.isSafeInteger(t.logIndex) || t.logIndex < 0 || !t.blockHash) throw new PaymentError('INVALID_TRANSFER');
  const key = transferKey(t);
  const old = intent.transfers.find((x) => transferKey(x) === key);
  if (old) {
    if (old.blockHash !== t.blockHash) throw new PaymentError('REORG_DETECTED', 'drop the old transfer first');
    if (old.amountMinor !== t.amountMinor) throw new PaymentError('CONFLICTING_TRANSFER');
    if (old.finalized || !t.finalized) return intent;
  }
  const closed = ['EXPIRED', 'CANCELLED', 'UNDERPAID', 'LATE_PAYMENT'].includes(intent.status);
  const late = old ? old.late : closed || t.blockTimeMs > intent.expiresAt;
  const { chainId, txHash, logIndex, blockHash, blockTimeMs, amountMinor, finalized } = t;
  const record = { chainId, txHash: lower(txHash), logIndex, blockHash, blockTimeMs, amountMinor, finalized, late };
  return evaluate({ ...intent, transfers: [...intent.transfers.filter((x) => transferKey(x) !== key), record] });
}

/** Call when a block holding a recorded transfer leaves the canonical chain. */
export function dropTransfer(intent, key) {
  const old = intent.transfers.find((x) => transferKey(x) === key);
  if (!old) return intent;
  const next = { ...intent, transfers: intent.transfers.filter((x) => x !== old) };
  return old.finalized ? move(next, 'REVERSAL_REVIEW') : evaluate(next);
}

/** Sweeper. `finalizedTimeMs` is the timestamp of the newest finalized block the indexer has processed:
 *  do not expire on wall-clock time, or an on-time payment that is still confirming is lost. */
export function expire(intent, finalizedTimeMs) {
  requireTime(finalizedTimeMs);
  if (!OPEN.includes(intent.status) || finalizedTimeMs <= intent.expiresAt) return intent;
  if (intent.transfers.some((t) => !t.finalized && !t.late)) return intent;
  const closed = move(intent, receivedMinor({ ...intent, transfers: intent.transfers.filter((t) => !t.late) }) > 0n ? 'UNDERPAID' : 'EXPIRED');
  return evaluate(closed);
}
export function cancel(intent) {
  if (intent.transfers.length > 0) throw new PaymentError('FUNDS_IN_FLIGHT');
  return move(intent, 'CANCELLED');
}

const REFUND_NEXT = { REQUESTED: ['APPROVED', 'REJECTED'], APPROVED: ['SUBMITTED', 'REJECTED'], SUBMITTED: ['CONFIRMED', 'FAILED'] };
/** An open payment could still settle with the same money: let it expire first. */
function refundable(intent) {
  if (intent.status === 'REVERSAL_REVIEW') throw new PaymentError('UNDER_REVIEW');
  if (OPEN.includes(intent.status)) throw new PaymentError('PAYMENT_OPEN');
}
/** `to` is confirmed by the payer. Do not default to the sender: it may be an exchange hot wallet. */
export function requestRefund(intent, { key, to, amountMinor, requestedBy }) {
  requireMinor(amountMinor, 'amountMinor');
  if (!person(requestedBy)) throw new PaymentError('REQUESTER_REQUIRED');
  const dup = intent.refunds.find((r) => r.key === key);
  if (dup) {
    if (dup.amountMinor !== amountMinor || dup.to !== lower(to)) throw new PaymentError('IDEMPOTENCY_CONFLICT');
    return intent;
  }
  refundable(intent);
  if (reservedRefunds(intent) + amountMinor > receivedMinor(intent)) throw new PaymentError('REFUND_CAP');
  return { ...intent, refunds: [...intent.refunds, { key, to: lower(to), amountMinor, requestedBy, status: 'REQUESTED' }] };
}
/** `by` is the `sub` of the verified token, never a body field; it must not be the requester. A person signs in the
 *  treasury wallet. Status and cap are checked again here: the payment may have been reversed since the request.
 *  FAILED only when the refund transaction can no longer be mined (reverted and final, or its nonce was used). */
export function advanceRefund(intent, key, to, { by, txHash, replaces, failureProof } = {}) {
  const r = intent.refunds.find((x) => x.key === key);
  if (!r) throw new PaymentError('REFUND_NOT_FOUND');
  if (!REFUND_NEXT[r.status]?.includes(to)) throw new PaymentError('ILLEGAL_TRANSITION', `${r.status} -> ${to}`);
  if (to === 'APPROVED' || to === 'SUBMITTED') {
    refundable(intent);
    if (reservedRefunds(intent) > receivedMinor(intent)) throw new PaymentError('REFUND_CAP');
  }
  if (to === 'APPROVED' && (!person(by) || person(by) === person(r.requestedBy))) throw new PaymentError('SECOND_PERSON_REQUIRED');
  if (to === 'REJECTED' && !person(by)) throw new PaymentError('SECOND_PERSON_REQUIRED', 'a named person rejects');
  if (to === 'FAILED' && !failureProof) throw new PaymentError('FAILURE_PROOF_REQUIRED');
  const n = { ...r, status: to };
  if (to === 'APPROVED') n.approvedBy = by;
  if (to === 'REJECTED') n.rejectedBy = by;
  if (to === 'FAILED') n.failureProof = failureProof;
  if (to === 'SUBMITTED') {
    if (!txHash) throw new PaymentError('TX_HASH_REQUIRED');
    n.txHash = lower(txHash);
  } else if (txHash && lower(txHash) !== r.txHash) { // a fee bump by the signer: name the hash it replaces
    if (to !== 'CONFIRMED' || !replaces || lower(replaces) !== r.txHash) throw new PaymentError('TX_HASH_CHANGED');
    n.replacedTxHash = r.txHash; n.txHash = lower(txHash);
  }
  // A refund that will not be paid may complete a payment that is still open.
  return evaluate({ ...intent, refunds: intent.refunds.map((x) => (x === r ? n : x)) });
}

/** lines: [{account, asset, amountMinor}] with debits positive and credits negative. */
export function journalEntry(id, lines) {
  const totals = new Map();
  for (const l of lines) {
    if (typeof l.amountMinor !== 'bigint' || l.amountMinor === 0n) throw new PaymentError('INVALID_AMOUNT');
    totals.set(l.asset, (totals.get(l.asset) ?? 0n) + l.amountMinor);
  }
  if (lines.length < 2 || [...totals.values()].some((v) => v !== 0n)) throw new PaymentError('UNBALANCED');
  return Object.freeze({ id, lines: Object.freeze(lines.map((l) => Object.freeze({ ...l }))) });
}
/** Returns drift per account and asset; chain balances must be read at one finalized block. */
export function reconcile(entries, chainBalances) {
  const book = new Map();
  for (const l of entries.flatMap((e) => e.lines)) {
    const k = `${l.account}|${l.asset}`;
    book.set(k, (book.get(k) ?? 0n) + l.amountMinor);
  }
  return Object.entries(chainBalances)
    .map(([k, onChain]) => ({ account: k, onChain, ledger: book.get(k) ?? 0n, drift: onChain - (book.get(k) ?? 0n) }))
    .filter((d) => d.drift !== 0n);
}
