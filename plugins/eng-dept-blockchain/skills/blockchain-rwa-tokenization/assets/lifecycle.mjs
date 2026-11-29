// Off-chain issuance and redemption gates for a tokenized asset. It prepares requests for a person to sign;
// it holds no keys. Persist each step with the evidence object, append-only.
export class RwaError extends Error { constructor(code) { super(code); this.code = code; } }
const need = (cond, code) => { if (!cond) throw new RwaError(code); };
const minor = (v) => typeof v === 'bigint' && v > 0n;
const nonNegative = (v) => typeof v === 'bigint' && v >= 0n;
const person = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
/** Person ids come from the verified token (`sub`). Both must be present and must differ. */
const twoPeople = (a, b) => person(a) !== '' && person(b) !== '' && person(a) !== person(b);

export const ASSET_NEXT = Object.freeze({
  DRAFT: ['LEGAL_APPROVED'], LEGAL_APPROVED: ['ATTESTED', 'DRAFT'], ATTESTED: ['ACTIVE', 'DRAFT'],
  ACTIVE: ['FROZEN', 'MATURED'], FROZEN: ['ACTIVE', 'MATURED'], MATURED: ['CLOSED'], CLOSED: [],
});
/** asset: {assetId, state, jurisdictions[], supplyMinor, totalAttestedMinor}. evidence differs per target state. */
export function advanceAsset(asset, to, evidence = {}, now) {
  need(ASSET_NEXT[asset.state]?.includes(to), 'ILLEGAL_TRANSITION');
  if (to === 'LEGAL_APPROVED') need(evidence.signoffId && evidence.signoffExpiresAt > now && evidence.signoffGateExitCode === 0 && asset.jurisdictions?.length > 0 && asset.jurisdictions.every((j) => evidence.jurisdictions?.includes(j)), 'LEGAL_SIGNOFF_REQUIRED');
  if (to === 'ATTESTED') need(attestationFresh(evidence.attestation, asset.assetId, now), 'ATTESTATION_REQUIRED');
  if (to === 'ACTIVE' && asset.state === 'ATTESTED') need(evidence.auditReportSha256 && evidence.rolesCheckExitCode === 0 && person(evidence.approvedBy), 'LAUNCH_EVIDENCE_REQUIRED');
  if (to === 'ACTIVE' && asset.state === 'FROZEN') need(evidence.reconciliationDrift === 0n && twoPeople(evidence.approvedBy, evidence.requestedBy), 'UNFREEZE_EVIDENCE_REQUIRED');
  if (to === 'CLOSED') need(asset.supplyMinor === 0n, 'SUPPLY_OUTSTANDING');
  return { ...asset, state: to, ...(to === 'LEGAL_APPROVED' ? { signoffId: evidence.signoffId, signoffExpiresAt: evidence.signoffExpiresAt } : {}) };
}
/** A statement counts only for the asset it names. */
const attestationFresh = (a, assetId, now) => Boolean(a && assetId && a.assetId === assetId && minor(a.backedMinor) && a.issuedAt <= now && a.expiresAt > now && a.documentSha256 && a.signatureVerified === true);

/** Every condition must hold at request time AND again when a person signs. */
export function mintGate({ asset, request, attestation, investor, pendingMintMinor }, now) {
  need(asset.state === 'ACTIVE', 'ASSET_NOT_ACTIVE');
  need(asset.signoffId && asset.signoffExpiresAt > now, 'LEGAL_SIGNOFF_EXPIRED');
  need(minor(request.amountMinor), 'BAD_AMOUNT');
  need(attestationFresh(attestation, asset.assetId, now), 'ATTESTATION_STALE');
  need(nonNegative(asset.supplyMinor) && nonNegative(pendingMintMinor), 'BAD_SUPPLY');
  need(asset.supplyMinor + pendingMintMinor + request.amountMinor <= attestation.backedMinor, 'EXCEEDS_BACKING');
  need(investor.decision === 'ALLOW' && investor.expiresAt > now && investor.wallet.toLowerCase() === request.to.toLowerCase(), 'INVESTOR_NOT_CLEARED');
  need(request.subscriptionFundsFinal === true, 'FUNDS_NOT_FINAL');
  return { type: 'mint', to: request.to, amountMinor: request.amountMinor, requires: 'HUMAN_SIGNATURE' };
}

export const REDEMPTION_NEXT = Object.freeze({
  REQUESTED: ['ESCROWED', 'CANCELLED'], ESCROWED: ['APPROVED', 'REJECTED'], APPROVED: ['PAID', 'REJECTED'],
  PAID: ['BURNED'], REJECTED: ['RETURNED'], BURNED: [], RETURNED: [], CANCELLED: [],
});
/** The only fields a step may add. Anything else is refused, so evidence can never rewrite the request. */
export const REDEMPTION_EVIDENCE = Object.freeze({
  ESCROWED: ['escrowTxFinal', 'escrowedMinor', 'escrowTxHash'], APPROVED: ['approvedBy', 'holderDecision'],
  PAID: ['paymentReference', 'paymentFinal', 'paidMinor'], BURNED: ['burnTxFinal', 'burnedMinor', 'burnTxHash'],
  REJECTED: ['rejectedBy', 'reason'], RETURNED: ['returnTxFinal', 'returnedMinor', 'returnTxHash'], CANCELLED: ['cancelledBy'],
});
/** Tokens are escrowed before approval, paid before burning, returned when rejected. */
export function advanceRedemption(r, to, e = {}) {
  need(REDEMPTION_NEXT[r.state]?.includes(to), 'ILLEGAL_TRANSITION');
  need(minor(r.amountMinor) && minor(r.payoutMinor) && person(r.requestedBy), 'BAD_REDEMPTION');
  need(Object.keys(e).every((k) => REDEMPTION_EVIDENCE[to].includes(k)), 'UNEXPECTED_EVIDENCE');
  if (to === 'ESCROWED') need(e.escrowTxFinal === true && e.escrowedMinor === r.amountMinor, 'ESCROW_NOT_FINAL');
  if (to === 'APPROVED') need(twoPeople(e.approvedBy, r.requestedBy) && e.holderDecision === 'ALLOW', 'APPROVAL_REQUIRED');
  if (to === 'PAID') need(e.paymentReference && e.paymentFinal === true && e.paidMinor === r.payoutMinor, 'PAYMENT_NOT_FINAL');
  if (to === 'BURNED') need(e.burnTxFinal === true && e.burnedMinor === r.amountMinor, 'BURN_NOT_FINAL');
  if (to === 'REJECTED') need(person(e.rejectedBy) && e.reason, 'REJECTION_REASON_REQUIRED');
  if (to === 'RETURNED') need(e.returnTxFinal === true && e.returnedMinor === r.amountMinor, 'RETURN_NOT_FINAL');
  return { ...r, ...e, state: to };
}

/** Run on a schedule. A stale statement is treated like a shortfall: request a pause, a person signs it. */
export function reserveCheck({ assetId, totalSupplyMinor, attestation }, now) {
  if (!nonNegative(totalSupplyMinor)) return { ok: false, action: 'REQUEST_PAUSE', reason: 'SUPPLY_UNKNOWN' };
  if (!attestationFresh(attestation, assetId, now)) return { ok: false, action: 'REQUEST_PAUSE', reason: 'ATTESTATION_STALE' };
  if (totalSupplyMinor > attestation.backedMinor) return { ok: false, action: 'REQUEST_PAUSE', reason: 'UNDER_RESERVED' };
  return { ok: true, action: 'NONE', reason: 'OK' };
}
