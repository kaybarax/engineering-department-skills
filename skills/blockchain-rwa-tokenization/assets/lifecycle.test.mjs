import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceAsset, advanceRedemption, mintGate, reserveCheck } from './lifecycle.mjs';
const c = (code) => (e) => e.code === code;
const now = 1000;
const att = (o = {}) => ({ backedMinor: 100n, issuedAt: 900, expiresAt: 2000, documentSha256: 'x', signatureVerified: true, assetId: 'a1', ...o });
const legal = { signoffId: 's', signoffExpiresAt: 2000, signoffGateExitCode: 0, jurisdictions: ['DE', 'KE'] };
const draft = { assetId: 'a1', state: 'DRAFT', jurisdictions: ['DE'], supplyMinor: 0n };

test('no path to ACTIVE without legal sign-off, attestation, audit and roles check', () => {
  for (const to of ['ATTESTED', 'ACTIVE']) assert.throws(() => advanceAsset(draft, to, legal, now), c('ILLEGAL_TRANSITION'));
  for (const bad of [{}, { ...legal, signoffExpiresAt: 900 }, { ...legal, signoffGateExitCode: 1 }, { ...legal, jurisdictions: ['KE'] }]) assert.throws(() => advanceAsset(draft, 'LEGAL_APPROVED', bad, now), c('LEGAL_SIGNOFF_REQUIRED'));
  let a = advanceAsset(draft, 'LEGAL_APPROVED', legal, now);
  assert.throws(() => advanceAsset(a, 'ATTESTED', { attestation: att({ signatureVerified: false }) }, now), c('ATTESTATION_REQUIRED'));
  a = advanceAsset(a, 'ATTESTED', { attestation: att() }, now);
  const e = { auditReportSha256: 'x', rolesCheckExitCode: 0, approvedBy: 'p' };
  for (const k of Object.keys(e)) assert.throws(() => advanceAsset(a, 'ACTIVE', { ...e, [k]: undefined }, now), c('LAUNCH_EVIDENCE_REQUIRED'));
  assert.equal(advanceAsset(a, 'ACTIVE', e, now).state, 'ACTIVE');
});
const good = () => ({ asset: { assetId: 'a1', state: 'ACTIVE', supplyMinor: 40n, signoffId: 's', signoffExpiresAt: 2000 }, request: { to: '0xA', amountMinor: 10n, subscriptionFundsFinal: true }, attestation: att(), investor: { decision: 'ALLOW', expiresAt: 2000, wallet: '0xa' }, pendingMintMinor: 50n });
test('mint gate: exact backing passes and only prepares; each missing condition blocks', () => {
  assert.equal(mintGate(good(), now).requires, 'HUMAN_SIGNATURE');
  const t = (f, code) => { const g = good(); f(g); assert.throws(() => mintGate(g, now), c(code)); };
  t((g) => { g.request.amountMinor = 11n; }, 'EXCEEDS_BACKING');
  t((g) => { g.request.amountMinor = -1n; }, 'BAD_AMOUNT');
  t((g) => { g.asset.state = 'FROZEN'; }, 'ASSET_NOT_ACTIVE');
  t((g) => { g.asset.signoffExpiresAt = 1; }, 'LEGAL_SIGNOFF_EXPIRED');
  t((g) => { g.attestation = att({ expiresAt: now }); }, 'ATTESTATION_STALE');
  t((g) => { g.investor.decision = 'MANUAL_REVIEW'; }, 'INVESTOR_NOT_CLEARED');
  t((g) => { g.investor.wallet = '0xb'; }, 'INVESTOR_NOT_CLEARED');
  t((g) => { g.request.subscriptionFundsFinal = false; }, 'FUNDS_NOT_FINAL');
});
test('unfreeze needs zero drift and a second person; close needs zero supply', () => {
  const f = { state: 'FROZEN', supplyMinor: 1n };
  assert.throws(() => advanceAsset(f, 'ACTIVE', { reconciliationDrift: 0n, approvedBy: 'a', requestedBy: 'a' }, now), c('UNFREEZE_EVIDENCE_REQUIRED'));
  assert.throws(() => advanceAsset(f, 'ACTIVE', { reconciliationDrift: 1n, approvedBy: 'a', requestedBy: 'b' }, now), c('UNFREEZE_EVIDENCE_REQUIRED'));
  assert.throws(() => advanceAsset({ state: 'MATURED', supplyMinor: 1n }, 'CLOSED', {}, now), c('SUPPLY_OUTSTANDING'));
});
test('redemption order: escrow, second-person approval, full payment, burn; reject returns tokens', () => {
  let r = { state: 'REQUESTED', amountMinor: 5n, payoutMinor: 9n, requestedBy: 'h' };
  assert.throws(() => advanceRedemption(r, 'BURNED'), c('ILLEGAL_TRANSITION'));
  assert.throws(() => advanceRedemption(r, 'ESCROWED', { escrowTxFinal: true, escrowedMinor: 4n }), c('ESCROW_NOT_FINAL'));
  r = advanceRedemption(r, 'ESCROWED', { escrowTxFinal: true, escrowedMinor: 5n });
  assert.throws(() => advanceRedemption(r, 'APPROVED', { approvedBy: 'h', holderDecision: 'ALLOW' }), c('APPROVAL_REQUIRED'));
  assert.equal(advanceRedemption(advanceRedemption(r, 'REJECTED', { rejectedBy: 'o', reason: 'x' }), 'RETURNED', { returnTxFinal: true, returnedMinor: 5n }).state, 'RETURNED');
  r = advanceRedemption(r, 'APPROVED', { approvedBy: 'o', holderDecision: 'ALLOW' });
  assert.throws(() => advanceRedemption(r, 'PAID', { paymentReference: 'w', paymentFinal: true, paidMinor: 8n }), c('PAYMENT_NOT_FINAL'));
  r = advanceRedemption(r, 'PAID', { paymentReference: 'w', paymentFinal: true, paidMinor: 9n });
  assert.throws(() => advanceRedemption(r, 'REJECTED'), c('ILLEGAL_TRANSITION'));
  assert.equal(advanceRedemption(r, 'BURNED', { burnTxFinal: true, burnedMinor: 5n }).state, 'BURNED');
});
test('reserve check fails closed', () => {
  assert.equal(reserveCheck({ assetId: 'a1', totalSupplyMinor: 100n, attestation: att() }, now).ok, true);
  assert.equal(reserveCheck({ assetId: 'a1', totalSupplyMinor: 101n, attestation: att() }, now).reason, 'UNDER_RESERVED');
  assert.equal(reserveCheck({ assetId: 'a1', totalSupplyMinor: 1n, attestation: att() }, 2000).reason, 'ATTESTATION_STALE');
  assert.equal(reserveCheck({ assetId: 'a1', totalSupplyMinor: 1n }, now).reason, 'ATTESTATION_STALE');
});

// Regression tests for review findings.
test('evidence cannot overwrite the request', () => {
  const r = { id: 'r1', state: 'REQUESTED', amountMinor: 5n, payoutMinor: 9n, requestedBy: 'mallory' };
  const esc = { escrowTxFinal: true, escrowedMinor: 5n };
  for (const extra of [{ payoutMinor: 999n }, { requestedBy: 'other' }, { amountMinor: 1n }, { state: 'PAID' }, { id: 'x' }, { approvedBy: 'mallory' }]) {
    assert.throws(() => advanceRedemption(r, 'ESCROWED', { ...esc, ...extra }), c('UNEXPECTED_EVIDENCE'), JSON.stringify(Object.keys(extra)));
  }
  const e = advanceRedemption(r, 'ESCROWED', esc);
  assert.equal(e.payoutMinor, 9n); assert.equal(e.requestedBy, 'mallory');
  assert.throws(() => advanceRedemption(e, 'APPROVED', { approvedBy: ' Mallory', holderDecision: 'ALLOW' }), c('APPROVAL_REQUIRED'), 'same person, other case');
  assert.throws(() => advanceRedemption(e, 'REJECTED', {}), c('REJECTION_REASON_REQUIRED'));
});
test('missing amounts and people do not compare equal to missing evidence', () => {
  for (const o of [{ amountMinor: undefined }, { amountMinor: -5n }, { payoutMinor: undefined }, { payoutMinor: 0n }, { requestedBy: undefined }]) {
    assert.throws(() => advanceRedemption({ state: 'REQUESTED', amountMinor: 5n, payoutMinor: 9n, requestedBy: 'h', ...o }, 'ESCROWED', { escrowTxFinal: true, escrowedMinor: o.amountMinor ?? 5n }), c('BAD_REDEMPTION'));
  }
  const rej = { state: 'REJECTED', amountMinor: 5n, payoutMinor: 9n, requestedBy: 'h' };
  assert.throws(() => advanceRedemption(rej, 'RETURNED', { returnTxFinal: true, returnedMinor: 4n }), c('RETURN_NOT_FINAL'));
  assert.throws(() => advanceAsset({ assetId: 'a1', state: 'FROZEN', supplyMinor: 1n }, 'ACTIVE', { reconciliationDrift: 0n, approvedBy: 'a' }, now), c('UNFREEZE_EVIDENCE_REQUIRED'));
  assert.throws(() => advanceAsset({ ...draft, jurisdictions: [] }, 'LEGAL_APPROVED', legal, now), c('LEGAL_SIGNOFF_REQUIRED'));
});
test('mint gate: unsigned quantities, and the statement must be for this asset', () => {
  const t = (f, code) => { const g = good(); f(g); assert.throws(() => mintGate(g, now), c(code)); };
  t((g) => { g.pendingMintMinor = -50n; }, 'BAD_SUPPLY'); t((g) => { g.pendingMintMinor = undefined; }, 'BAD_SUPPLY');
  t((g) => { g.asset.supplyMinor = -1n; }, 'BAD_SUPPLY');
  t((g) => { g.attestation = att({ assetId: 'other' }); }, 'ATTESTATION_STALE');
  t((g) => { g.attestation = att({ assetId: undefined }); delete g.asset.assetId; }, 'ATTESTATION_STALE');
});
test('reserve check with unknown or negative supply, or another asset, asks for a pause', () => {
  for (const totalSupplyMinor of [undefined, -1n, 5]) assert.equal(reserveCheck({ assetId: 'a1', totalSupplyMinor, attestation: att() }, now).reason, 'SUPPLY_UNKNOWN');
  assert.equal(reserveCheck({ assetId: 'a2', totalSupplyMinor: 1n, attestation: att() }, now).ok, false);
});
