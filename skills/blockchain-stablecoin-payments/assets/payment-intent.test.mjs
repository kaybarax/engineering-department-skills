import test from 'node:test';
import assert from 'node:assert/strict';
import * as p from './payment-intent.mjs';

const code = (c) => (e) => e.code === c;
const mk = () => p.createIntent({ id: 'i1', chainId: 84532, token: '0xTOKEN', depositAddress: '0xDEP1', expectedMinor: 10n, expiresAt: 1000 });
const tx = (o = {}) => ({ chainId: 84532, token: '0xtoken', to: '0xdep1', amountMinor: 10n, txHash: '0xA', logIndex: 0, blockHash: '0xb', blockTimeMs: 500, finalized: true, receiptStatus: 'success', ...o });

test('settles only on finalized funds and emits one event', () => {
  let i = p.applyTransfer(mk(), tx({ finalized: false }));
  assert.equal(i.status, 'CONFIRMING'); assert.equal(i.events.length, 0);
  i = p.applyTransfer(i, tx()); assert.equal(i.status, 'SETTLED');
  i = p.applyTransfer(i, tx()); assert.equal(i.events.length, 1);
});
test('rejects wrong token, chain, recipient, reverted tx and float amounts', () => {
  assert.throws(() => p.applyTransfer(mk(), tx({ token: '0xfake' })), code('WRONG_TOKEN'));
  assert.throws(() => p.applyTransfer(mk(), tx({ chainId: 1 })), code('WRONG_CHAIN'));
  assert.throws(() => p.applyTransfer(mk(), tx({ to: '0xother' })), code('WRONG_RECIPIENT'));
  assert.throws(() => p.applyTransfer(mk(), tx({ receiptStatus: 'reverted' })), code('TX_REVERTED'));
  assert.throws(() => p.applyTransfer(mk(), tx({ amountMinor: 10 })), code('INVALID_AMOUNT'));
});
test('two logs in one transaction both count; a duplicate log does not', () => {
  let i = p.applyTransfer(mk(), tx({ amountMinor: 4n }));
  i = p.applyTransfer(i, tx({ amountMinor: 4n, txHash: '0xa' }));
  assert.equal(p.receivedMinor(i), 4n);
  i = p.applyTransfer(i, tx({ amountMinor: 6n, logIndex: 1 }));
  assert.equal(i.status, 'SETTLED');
});
test('overpayment settles and exposes the excess', () => {
  const i = p.applyTransfer(mk(), tx({ amountMinor: 13n }));
  assert.equal(i.status, 'SETTLED'); assert.equal(p.excessMinor(i), 3n);
});
test('underpaid, expired, late and cancelled-then-paid', () => {
  assert.equal(p.expire(p.applyTransfer(mk(), tx({ amountMinor: 3n })), 1001).status, 'UNDERPAID');
  const e = p.expire(mk(), 1001); assert.equal(e.status, 'EXPIRED');
  const l = p.applyTransfer(e, tx({ blockTimeMs: 2000 })); assert.equal(l.status, 'LATE_PAYMENT'); assert.equal(l.events.length, 0);
  const early = p.applyTransfer(mk(), tx({ blockTimeMs: 2000 }));
  assert.equal(p.expire(early, 2001).status, 'LATE_PAYMENT');
  assert.equal(p.applyTransfer(p.cancel(mk()), tx()).status, 'LATE_PAYMENT');
  assert.throws(() => p.cancel(p.applyTransfer(mk(), tx({ finalized: false }))), code('FUNDS_IN_FLIGHT'));
});
test('an on-time transfer still confirming at expiry is not expired', () => {
  const i = p.expire(p.applyTransfer(mk(), tx({ finalized: false })), 5000);
  assert.equal(i.status, 'CONFIRMING');
  assert.equal(p.applyTransfer(i, tx()).status, 'SETTLED');
});
test('reorg before finality reopens; after settlement goes to review', () => {
  const i = p.applyTransfer(mk(), tx({ finalized: false }));
  assert.throws(() => p.applyTransfer(i, tx({ blockHash: '0xc' })), code('REORG_DETECTED'));
  assert.equal(p.dropTransfer(i, p.transferKey(tx())).status, 'AWAITING_FUNDS');
  const s = p.dropTransfer(p.applyTransfer(mk(), tx()), p.transferKey(tx()));
  assert.equal(s.status, 'REVERSAL_REVIEW');
  assert.throws(() => p.requestRefund(s, { key: 'k', to: '0xp', amountMinor: 1n, requestedBy: 'a' }), code('UNDER_REVIEW'));
});
test('refunds: cap counts reservations, idempotent, second person, legal order', () => {
  let i = p.applyTransfer(mk(), tx());
  i = p.requestRefund(i, { key: 'k1', to: '0xP', amountMinor: 6n, requestedBy: 'alice' });
  assert.equal(p.requestRefund(i, { key: 'k1', to: '0xP', amountMinor: 6n, requestedBy: 'alice' }).refunds.length, 1);
  assert.throws(() => p.requestRefund(i, { key: 'k1', to: '0xP', amountMinor: 7n, requestedBy: 'alice' }), code('IDEMPOTENCY_CONFLICT'));
  assert.throws(() => p.requestRefund(i, { key: 'k2', to: '0xP', amountMinor: 5n, requestedBy: 'alice' }), code('REFUND_CAP'));
  assert.throws(() => p.advanceRefund(i, 'k1', 'SUBMITTED', { txHash: '0x1' }), code('ILLEGAL_TRANSITION'));
  assert.throws(() => p.advanceRefund(i, 'k1', 'APPROVED', { by: 'alice' }), code('SECOND_PERSON_REQUIRED'));
  i = p.advanceRefund(i, 'k1', 'APPROVED', { by: 'bob' });
  i = p.advanceRefund(i, 'k1', 'SUBMITTED', { txHash: '0x1' });
  i = p.advanceRefund(i, 'k1', 'FAILED', { failureProof: 'nonce 7 used by 0x2' });
  assert.equal(p.requestRefund(i, { key: 'k3', to: '0xP', amountMinor: 10n, requestedBy: 'alice' }).refunds.length, 2);
});
test('journal must balance per asset and reconcile reports drift', () => {
  const e = p.journalEntry('e1', [{ account: 'deposit', asset: 'USDC', amountMinor: 10n }, { account: 'merchant', asset: 'USDC', amountMinor: -10n }]);
  assert.throws(() => p.journalEntry('e2', [{ account: 'a', asset: 'USDC', amountMinor: 10n }, { account: 'b', asset: 'EURC', amountMinor: -10n }]), code('UNBALANCED'));
  assert.deepEqual(p.reconcile([e], { 'deposit|USDC': 10n }), []);
  assert.equal(p.reconcile([e], { 'deposit|USDC': 9n })[0].drift, -1n);
});

// Regression tests for review findings.
const refunded = () => {
  let i = p.applyTransfer(mk(), tx());
  i = p.requestRefund(i, { key: 'k', to: '0xp', amountMinor: 10n, requestedBy: 'alice' });
  return p.advanceRefund(i, 'k', 'APPROVED', { by: 'bob' });
};
test('an approved refund is not submitted after the payment was reversed', () => {
  const i = p.dropTransfer(refunded(), p.transferKey(tx()));
  assert.equal(i.status, 'REVERSAL_REVIEW');
  assert.throws(() => p.advanceRefund(i, 'k', 'SUBMITTED', { txHash: '0x9' }), code('UNDER_REVIEW'));
  assert.equal(p.advanceRefund(i, 'k', 'REJECTED', { by: 'bob' }).refunds[0].status, 'REJECTED', 'rejecting stays possible');
  const q = p.requestRefund(p.applyTransfer(mk(), tx()), { key: 'k', to: '0xp', amountMinor: 10n, requestedBy: 'alice' });
  assert.throws(() => p.advanceRefund(p.dropTransfer(q, p.transferKey(tx())), 'k', 'APPROVED', { by: 'bob' }), code('UNDER_REVIEW'));
});
test('the refund cap is checked again at approval and submission', () => {
  const i = { ...refunded(), transfers: [{ ...tx({ amountMinor: 9n }), late: false }] };
  assert.throws(() => p.advanceRefund(i, 'k', 'SUBMITTED', { txHash: '0x9' }), code('REFUND_CAP'));
  const sent = p.advanceRefund(refunded(), 'k', 'SUBMITTED', { txHash: '0x9' });
  const back = p.dropTransfer(sent, p.transferKey(tx()));
  assert.equal(p.advanceRefund(back, 'k', 'CONFIRMED', { txHash: '0x9' }).refunds[0].status, 'CONFIRMED', 'facts about a sent refund are always recorded');
});
test('refund people and hashes: case variants are one person, the hash cannot be swapped, failure needs proof', () => {
  const i = p.requestRefund(p.applyTransfer(mk(), tx()), { key: 'k', to: '0xp', amountMinor: 1n, requestedBy: 'alice' });
  assert.throws(() => p.advanceRefund(i, 'k', 'APPROVED', { by: 'Alice ' }), code('SECOND_PERSON_REQUIRED'));
  assert.throws(() => p.requestRefund(i, { key: 'k2', to: '0xp', amountMinor: 1n }), code('REQUESTER_REQUIRED'));
  const s = p.advanceRefund(refunded(), 'k', 'SUBMITTED', { txHash: '0xAB' });
  assert.throws(() => p.advanceRefund(s, 'k', 'CONFIRMED', { txHash: '0xcd' }), code('TX_HASH_CHANGED'));
  const rep = p.advanceRefund(s, 'k', 'CONFIRMED', { txHash: '0xCD', replaces: '0xab' });
  assert.equal(rep.refunds[0].txHash, '0xcd'); assert.equal(rep.refunds[0].replacedTxHash, '0xab');
  assert.throws(() => p.advanceRefund(s, 'k', 'FAILED'), code('FAILURE_PROOF_REQUIRED'));
});
test('a finalized partial payment that is reorged goes to review, from every open state', () => {
  const part = tx({ amountMinor: 4n });
  assert.equal(p.dropTransfer(p.applyTransfer(mk(), part), p.transferKey(part)).status, 'REVERSAL_REVIEW');
  const late = tx({ blockTimeMs: 2000 });
  assert.equal(p.dropTransfer(p.applyTransfer(mk(), late), p.transferKey(late)).status, 'REVERSAL_REVIEW');
  for (const status of Object.keys(p.TRANSITIONS)) {
    const i = { ...p.applyTransfer(mk(), part), status };
    assert.equal(p.dropTransfer(i, p.transferKey(part)).status, 'REVERSAL_REVIEW', status);
  }
});
test('missing times, truthy strings and extra fields are refused, not assumed', () => {
  for (const o of [{ finalized: 'false' }, { finalized: undefined }, { blockTimeMs: undefined }, { logIndex: undefined }, { logIndex: -1 }, { blockHash: '' }]) assert.throws(() => p.applyTransfer(mk(), tx(o)), code('INVALID_TRANSFER'), JSON.stringify(o));
  for (const expiresAt of [undefined, NaN, '1000']) assert.throws(() => p.createIntent({ id: 'i', chainId: 1, token: '0x1', depositAddress: '0x2', expectedMinor: 1n, expiresAt }), code('INVALID_TIME'));
  for (const t of [undefined, NaN]) assert.throws(() => p.expire(mk(), t), code('INVALID_TIME'));
  assert.equal('status' in p.applyTransfer(mk(), tx({ status: 'x' })).transfers[0], false);
});

test('no refund while the payment is still open: the same money cannot be refunded and then settle the order', () => {
  const half = p.applyTransfer(mk(), tx({ amountMinor: 5n })); assert.equal(half.status, 'CONFIRMING');
  for (const i of [half, { ...half, status: 'AWAITING_FUNDS' }]) {
    assert.throws(() => p.requestRefund(i, { key: 'k', to: '0xp', amountMinor: 5n, requestedBy: 'alice' }), code('PAYMENT_OPEN'));
    const row = (status) => ({ ...i, refunds: [{ key: 'k', to: '0xp', amountMinor: 5n, requestedBy: 'alice', approvedBy: 'bob', status }] }); // written before this rule
    assert.throws(() => p.advanceRefund(row('REQUESTED'), 'k', 'APPROVED', { by: 'bob' }), code('PAYMENT_OPEN'));
    assert.throws(() => p.advanceRefund(row('APPROVED'), 'k', 'SUBMITTED', { txHash: '0x9' }), code('PAYMENT_OPEN'));
    assert.equal(p.advanceRefund(row('APPROVED'), 'k', 'REJECTED', { by: 'bob' }).refunds[0].status, 'REJECTED');
  }
  const closed = p.expire(half, 1001); assert.equal(closed.status, 'UNDERPAID');
  assert.equal(p.requestRefund(closed, { key: 'k', to: '0xp', amountMinor: 5n, requestedBy: 'alice' }).refunds.length, 1);
});
test('settlement is net of refunds that were or may still be paid out', () => {
  const part = p.applyTransfer(mk(), tx({ amountMinor: 5n }));
  const second = tx({ amountMinor: 5n, txHash: '0xC' });
  const row = (status) => ({ ...part, refunds: [{ key: 'k', to: '0xp', amountMinor: 5n, requestedBy: 'alice', approvedBy: 'bob', txHash: '0x9', status }] });
  for (const status of ['REQUESTED', 'APPROVED', 'SUBMITTED', 'CONFIRMED']) {
    const i = p.applyTransfer(row(status), second);
    assert.equal(i.status, 'CONFIRMING', status); assert.equal(i.events.length, 0);
    assert.equal(p.expire(i, 1001).status, 'UNDERPAID', status);
  }
  for (const status of ['REJECTED', 'FAILED']) assert.equal(p.applyTransfer(row(status), second).status, 'SETTLED', status);
  const late = p.advanceRefund(p.applyTransfer(row('SUBMITTED'), second), 'k', 'FAILED', { failureProof: 'reverted' });
  assert.equal(late.status, 'SETTLED', 'money that was not refunded after all'); assert.equal(late.events.length, 1);
});
test('a refunded excess is not excess any more', () => {
  let i = p.applyTransfer(mk(), tx({ amountMinor: 13n }));
  i = p.requestRefund(i, { key: 'k', to: '0xp', amountMinor: 3n, requestedBy: 'alice' });
  assert.equal(p.excessMinor(i), 0n);
  assert.equal(p.excessMinor(p.advanceRefund(i, 'k', 'REJECTED', { by: 'bob' })), 3n);
});
