import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BridgePolicy, ReplayGuard, advance, isDelayed, InteropError } from './bridge.mjs';

const cfg = JSON.parse(readFileSync(new URL('./bridge-allowlist.example.json', import.meta.url)));
const req = (o = {}) => ({ provider: 'cctp-v2', sourceChainId: 84532, destChainId: 421614, asset: 'USDC', amountMinor: 50_000_000n, ...o });
const c = (code) => (e) => e instanceof InteropError && e.code === code;

test('allowed route passes', () => assert.equal(new BridgePolicy(cfg).check(req(), 0).enabled, true));
test('every disallowed route is rejected', () => {
  const p = new BridgePolicy(cfg);
  for (const o of [{ provider: 'x' }, { sourceChainId: 1 }, { destChainId: 1 }, { asset: 'USDC.e' }, { sourceChainId: 421614, destChainId: 84532 }]) assert.throws(() => p.check(req(o), 0), c('ROUTE_NOT_ALLOWED'));
  const off = structuredClone(cfg); off.routes[0].enabled = false;
  assert.throws(() => new BridgePolicy(off).check(req(), 0), c('ROUTE_DISABLED'));
});
test('caps: per tx, hourly with reservations, duplicates, bad amounts', () => {
  const p = new BridgePolicy(cfg);
  assert.throws(() => p.check(req({ amountMinor: 100_000_001n }), 0), c('TX_CAP'));
  assert.throws(() => p.check(req({ amountMinor: 0n }), 0), c('BAD_AMOUNT'));
  assert.throws(() => p.check(req({ amountMinor: 1.5 }), 0), c('BAD_AMOUNT'));
  for (const n of [1, 2, 3, 4]) p.reserve(`o${n}`, req(), 0);
  assert.throws(() => p.reserve('o1', req(), 0), c('DUPLICATE_OPERATION'));
  assert.throws(() => p.reserve('o5', req(), 0), c('HOURLY_CAP'));
  p.reserve('o5', req(), 3_600_000);
});
test('breaker opens on failures in the window; only an operator closes it', () => {
  const p = new BridgePolicy(cfg);
  for (const t of [0, 400_000, 800_000]) p.reportFailure(req(), t); // spread out: stays closed
  p.check(req(), 800_000);
  for (const t of [800_001, 800_002]) p.reportFailure(req(), t);
  assert.throws(() => p.check(req(), 9e9), c('BREAKER_OPEN'));
  assert.throws(() => p.reset(req()), c('OPERATOR_REQUIRED'));
  p.reset(req(), 'alice'); p.check(req(), 9e9);
});
test('config validation', () => {
  for (const m of [(x) => { x.routes = []; }, (x) => { x.routes.push(x.routes[0]); }, (x) => { x.routes[0].maxTxMinor = '1e9'; }, (x) => { delete x.breaker; }, (x) => { x.routes[0].destChainId = 84532; }]) {
    const x = structuredClone(cfg); m(x); assert.throws(() => new BridgePolicy(x), InteropError);
  }
});
test('state machine: no skipping finality, evidence needed, no silent re-send', () => {
  let op = { state: 'PREPARED', startedAt: 0 };
  assert.throws(() => advance(op, 'SOURCE_SUBMITTED', {}, 1), c('EVIDENCE_REQUIRED'));
  op = advance(op, 'SOURCE_SUBMITTED', { sourceTxHash: '0x1' }, 1);
  assert.throws(() => advance(op, 'IN_FLIGHT', { messageId: 'm' }, 1), c('ILLEGAL_TRANSITION'));
  assert.throws(() => advance(op, 'SOURCE_FAILED', {}, 1), c('EVIDENCE_REQUIRED'));
  op = advance(op, 'SOURCE_CONFIRMED', {}, 2);
  assert.equal(advance(op, 'SOURCE_SUBMITTED', {}, 3).state, 'SOURCE_SUBMITTED');
  assert.throws(() => advance(op, 'SOURCE_SUBMITTED', { sourceTxHash: '0x2' }, 3), c('SOURCE_TX_CHANGED'));
  op = advance(op, 'SOURCE_FINALIZED', { sourceFinalizedBlock: 9 }, 4);
  op = advance(op, 'IN_FLIGHT', { messageId: 'm' }, 5);
  assert.equal(isDelayed(op, { maxDelayMs: 10 }, 20), true); assert.equal(op.state, 'IN_FLIGHT');
  assert.throws(() => advance(op, 'SOURCE_SUBMITTED', {}, 6), c('ILLEGAL_TRANSITION'));
  const stuck = advance(op, 'STUCK_MANUAL_REVIEW', {}, 7);
  assert.throws(() => advance(stuck, 'REFUND_PENDING', { refundReason: 'r' }, 8), c('OPERATOR_REQUIRED'));
  op = advance(op, 'DEST_EXECUTED', { destTxHash: '0x9' }, 8);
  assert.equal(isDelayed(op, { maxDelayMs: 10 }, 20), true, 'executed but not final still counts as open');
  assert.throws(() => advance(op, 'COMPLETED', {}, 9), c('EVIDENCE_REQUIRED'));
  op = advance(op, 'COMPLETED', { destFinalizedBlock: 3 }, 9);
  assert.equal(isDelayed(op, { maxDelayMs: 10 }, 99), false);
});
test('replay guard', () => {
  const g = new ReplayGuard({ localChainId: 2, localReceiver: '0xC1', trustedSenders: [{ provider: 'p', sourceChainId: 1, sender: '0xA1' }] });
  const m = (o = {}) => ({ provider: 'p', sourceChainId: 1, destChainId: 2, sender: '0xa1', receiver: '0xc1', messageId: 'm1', payloadHash: 'h', sourceFinalized: true, attested: true, ...o });
  assert.equal(g.accept(m()), true); assert.equal(g.accept(m()), false);
  assert.throws(() => g.accept(m({ payloadHash: 'other' })), c('MESSAGE_CONFLICT'));
  assert.throws(() => g.accept(m({ messageId: 'm2', sender: '0xe1' })), c('UNTRUSTED_SENDER'));
  assert.throws(() => g.accept(m({ messageId: 'm2', sourceChainId: 7 })), c('UNTRUSTED_SENDER'));
  assert.throws(() => g.accept(m({ messageId: 'm2', destChainId: 3 })), c('WRONG_DESTINATION'));
  assert.throws(() => g.accept(m({ messageId: 'm2', sourceFinalized: false })), c('NOT_FINAL_OR_ATTESTED'));
});

// Regression tests for review findings.
const guard = (o = {}) => new ReplayGuard({ localChainId: 2, localReceiver: `0x${'C'.repeat(40)}`, trustedSenders: [{ provider: 'p', sourceChainId: 1, sender: `0x${'A'.repeat(40)}` }, { provider: 'sol', sourceChainId: 5, sender: 'SoLanaSenderAddr' }], ...o });
const msg = (o = {}) => ({ provider: 'p', sourceChainId: 1, destChainId: 2, sender: `0x${'a'.repeat(40)}`, receiver: `0x${'c'.repeat(40)}`, messageId: '0xab', payloadHash: '0xFF', sourceFinalized: true, attested: true, ...o });
test('one message has one identity, however it is spelled', () => {
  for (const o of [{ messageId: '0xAB' }, { messageId: '0XAB' }, { messageId: '0x00ab' }, { provider: 'P' }, { payloadHash: '0xff' }]) {
    const g = guard(); assert.equal(g.accept(msg()), true);
    assert.equal(g.accept(msg(o)), false, JSON.stringify(o));
  }
  const g = guard(); g.accept(msg({ messageId: '7/0xAB/12' })); assert.equal(g.accept(msg({ messageId: '7/0xab/012' })), false);
  assert.equal(guard().accept(msg({ sender: `0x${'0'.repeat(24)}${'a'.repeat(40)}` })), true, 'bytes32 form of the same address');
  assert.throws(() => guard().accept(msg({ provider: 'sol', sourceChainId: 5, sender: 'solanasenderaddr' })), c('UNTRUSTED_SENDER'), 'base58 is case sensitive');
  for (const messageId of [undefined, '', ' 0xab', 12, '0x']) assert.throws(() => guard().accept(msg({ messageId })), c('BAD_MESSAGE'), String(messageId));
});
test('destination evidence must be fresh; a reorg clears the old one', () => {
  const op = { state: 'IN_FLIGHT', startedAt: 0, sourceTxHash: '0x1', messageId: 'm' };
  assert.throws(() => advance({ ...op, destTxHash: '0xreorged' }, 'DEST_EXECUTED', {}, 1), c('EVIDENCE_REQUIRED'));
  let x = advance(op, 'DEST_EXECUTED', { destTxHash: '0x9' }, 1);
  x = advance(x, 'IN_FLIGHT', {}, 2);
  assert.equal(x.destTxHash, undefined); assert.equal(x.messageId, 'm');
  assert.throws(() => advance(x, 'DEST_EXECUTED', {}, 3), c('EVIDENCE_REQUIRED'));
  x = advance(x, 'DEST_EXECUTED', { destTxHash: '0x8' }, 3);
  assert.throws(() => advance({ ...x, destFinalizedBlock: 5 }, 'COMPLETED', {}, 4), c('EVIDENCE_REQUIRED'));
  for (const v of [null, '', 0, -1, 1.5]) assert.throws(() => advance(x, 'COMPLETED', { destFinalizedBlock: v }, 4), c('EVIDENCE_REQUIRED'));
});
test('evidence cannot rewrite the operation', () => {
  const op = { id: 'o', state: 'SOURCE_SUBMITTED', startedAt: 0, sourceTxHash: '0xAB', amountMinor: 1n };
  for (const e of [{ startedAt: 9e15 }, { state: 'COMPLETED' }, { amountMinor: 9n }, { id: 'x' }, { destTxHash: '0x1' }]) assert.throws(() => advance(op, 'SOURCE_CONFIRMED', e, 1), c('UNEXPECTED_EVIDENCE'));
  const f = { state: 'IN_FLIGHT', startedAt: 0, sourceTxHash: '0xab', messageId: '0xAA' };
  assert.equal(advance({ ...op, state: 'SOURCE_CONFIRMED' }, 'SOURCE_SUBMITTED', { sourceTxHash: '0xab' }, 1).state, 'SOURCE_SUBMITTED', 'same hash, other case');
  assert.throws(() => advance({ ...f, state: 'DEST_SUBMITTED' }, 'IN_FLIGHT', { messageId: '0xBB' }, 1), c('MESSAGE_CHANGED'));
});
test('an operation without a start time counts as delayed', () => {
  for (const startedAt of [undefined, NaN, '0']) assert.equal(isDelayed({ state: 'IN_FLIGHT', startedAt }, { maxDelayMs: 10 }, 1), true);
  assert.equal(isDelayed({ state: 'nonsense', startedAt: 5 }, { maxDelayMs: 10 }, 99), true);
});
test('spelling cannot double a cap or reuse an operation id', () => {
  const x = structuredClone(cfg); x.routes.push({ ...x.routes[0], asset: 'usdc' }); assert.throws(() => new BridgePolicy(x), c('DUPLICATE_ROUTE'));
  const y = structuredClone(cfg); y.routes[0].sourceChainId = '84532'; assert.throws(() => new BridgePolicy(y), c('BAD_ROUTE'));
  const p = new BridgePolicy(cfg); p.reserve('Op-1', req(), 0);
  assert.throws(() => p.reserve('op-1', req(), 0), c('DUPLICATE_OPERATION'));
  for (const id of [undefined, '', ' op-1']) assert.throws(() => p.reserve(id, req(), 0), c('BAD_OPERATION_ID'));
  assert.throws(() => p.check(req(), NaN), c('BAD_TIME'));
});
