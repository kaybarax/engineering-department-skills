// Read-only risk grading for one operator set. Input is a snapshot taken at one block from the protocol's contracts.
// stake = minimum slashable stake for this set (pending deallocations and withdrawals already excluded by the
// source call), in one unit of account. It grades concentration, coverage, quorum and data freshness. It does
// not price slashing probability and is not investment advice.
const PPM = 1_000_000n;
const id = (o) => o.id.trim().toLowerCase();
const clientOf = (o) => (typeof o.client === 'string' && o.client.trim() ? o.client.trim().toLowerCase() : null);
const pos = (v) => typeof v === 'bigint' && v >= 0n;

export function validateThresholds(t) {
  for (const k of ['maxSingleSharePpm', 'maxTop3SharePpm', 'quorumPpm', 'minQuorumMarginPpm', 'minCoveragePpm', 'maxClientSharePpm']) if (!Number.isInteger(t[k]) || t[k] <= 0) throw new Error(`threshold ${k}`);
  for (const k of ['maxSingleSharePpm', 'maxTop3SharePpm', 'quorumPpm', 'maxClientSharePpm']) if (t[k] > 1_000_000) throw new Error(`threshold ${k} is above 100%`);
  for (const k of ['minOperators', 'maxSnapshotAgeSeconds', 'maxSharedSets']) if (!Number.isInteger(t[k]) || t[k] <= 0) throw new Error(`threshold ${k}`);
  return t;
}
/** snapshot: {takenAt, blockFinalized, securedValue|null, operators:[{id, stake, live, client|null, otherSets}]} */
export function grade(snapshot, thresholds, nowSeconds) {
  const t = validateThresholds(thresholds);
  const findings = [];
  const add = (severity, rule, detail) => findings.push({ severity, rule, detail });
  const ops = snapshot?.operators;
  const age = nowSeconds - snapshot?.takenAt;
  const valid = Array.isArray(ops) && ops.length > 0 && snapshot.blockFinalized === true && ops.every((o) => typeof o.id === 'string' && o.id.trim() && pos(o.stake) && typeof o.live === 'boolean')
    && new Set(ops.map(id)).size === ops.length;
  if (!valid || !(age >= 0 && age <= t.maxSnapshotAgeSeconds)) return { grade: 'UNKNOWN', findings: [{ severity: 'CRITICAL', rule: 'DATA', detail: valid ? `snapshot age ${age}s` : 'snapshot incomplete or not final' }] };
  const total = ops.reduce((a, o) => a + o.stake, 0n);
  if (total === 0n) return { grade: 'CRITICAL', findings: [{ severity: 'CRITICAL', rule: 'NO_SLASHABLE_STAKE', detail: '0' }] };
  const ppm = (v) => Number((v * PPM) / total);
  const sorted = [...ops].sort((a, b) => (b.stake > a.stake ? 1 : b.stake < a.stake ? -1 : 0));
  const staked = ops.filter((o) => o.stake > 0n);
  if (staked.length < t.minOperators) add('CRITICAL', 'OPERATOR_COUNT', `${staked.length}`);
  if (ppm(sorted[0].stake) > t.maxSingleSharePpm) add('ELEVATED', 'SINGLE_OPERATOR', `${sorted[0].id} ${ppm(sorted[0].stake)} ppm`);
  const top3 = sorted.slice(0, 3).reduce((a, o) => a + o.stake, 0n);
  if (ppm(top3) > t.maxTop3SharePpm) add('ELEVATED', 'TOP3', `${ppm(top3)} ppm`);
  // Smallest group that can stop the quorum from being reached.
  let acc = 0n; let blockers = 0;
  for (const o of sorted) { acc += o.stake; blockers += 1; if (ppm(acc) > 1_000_000 - t.quorumPpm) break; }
  if (blockers === 1) add('CRITICAL', 'ONE_OPERATOR_CAN_HALT', sorted[0].id);
  const live = ops.filter((o) => o.live).reduce((a, o) => a + o.stake, 0n);
  if (ppm(live) < t.quorumPpm) add('CRITICAL', 'QUORUM_LOST', `${ppm(live)} ppm live`);
  else if (ppm(live) * 1_000_000 < t.quorumPpm * t.minQuorumMarginPpm) add('ELEVATED', 'QUORUM_MARGIN', `${ppm(live)} ppm live`);
  if (!pos(snapshot.securedValue) || snapshot.securedValue === 0n) add('ELEVATED', 'COVERAGE_UNKNOWN', 'securedValue missing');
  else if (Number((total * PPM) / snapshot.securedValue) < t.minCoveragePpm) add('CRITICAL', 'COVERAGE', `${(total * PPM) / snapshot.securedValue} ppm`);
  const byClient = new Map();
  for (const o of staked) byClient.set(clientOf(o), (byClient.get(clientOf(o)) ?? 0n) + o.stake);
  for (const [client, v] of byClient) {
    if (client === null) add('ELEVATED', 'CLIENT_UNKNOWN', `${ppm(v)} ppm of stake`);
    else if (ppm(v) > t.maxClientSharePpm) add('ELEVATED', 'CLIENT_MONOCULTURE', `${client} ${ppm(v)} ppm`);
  }
  const shared = staked.filter((o) => !Number.isInteger(o.otherSets) || o.otherSets < 0 || o.otherSets > t.maxSharedSets);
  if (shared.length) add('ELEVATED', 'CORRELATED_OPERATORS', shared.map((o) => o.id).join(','));
  const worst = findings.some((f) => f.severity === 'CRITICAL') ? 'CRITICAL' : findings.length ? 'ELEVATED' : 'HEALTHY';
  return { grade: worst, findings, total, blockers };
}
