import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { grade } from './risk-scorer.mjs';

const t = JSON.parse(readFileSync(new URL('./risk-thresholds.example.json', import.meta.url)));
const ops = () => Array.from({ length: 12 }, (_, n) => ({ id: `o${n}`, stake: 100n, live: true, client: n % 2 ? 'a' : 'b', otherSets: 1 }));
const snap = (f = () => {}) => { const s = { takenAt: 1000, blockFinalized: true, securedValue: 1000n, operators: ops() }; f(s); return s; };
const rules = (f, th = t, now = 1100) => { const r = grade(snap(f), th, now); return [r.grade, r.findings.map((x) => x.rule)]; };

test('healthy fixture is HEALTHY', () => assert.deepEqual(rules(), ['HEALTHY', []]));
test('bad or stale data is UNKNOWN, never HEALTHY', () => {
  for (const f of [(s) => { s.takenAt = 0; }, (s) => { s.takenAt = 5000; }, (s) => { s.operators = []; }, (s) => { s.blockFinalized = false; }, (s) => { s.operators[0].stake = 5; }, (s) => { s.operators[1].id = 'o0'; }, (s) => { delete s.operators[0].live; }]) assert.equal(rules(f)[0], 'UNKNOWN');
  assert.equal(grade(undefined, t, 1).grade, 'UNKNOWN');
});
test('each rule fires alone', () => {
  const only = (f, g, rule, th) => assert.deepEqual(rules(f, th), [g, [rule]]);
  only((s) => { s.securedValue = 1201n; }, 'CRITICAL', 'COVERAGE');
  only((s) => { s.securedValue = null; }, 'ELEVATED', 'COVERAGE_UNKNOWN');
  only((s) => { s.operators.slice(0, 2).forEach((o) => { o.live = false; }); s.operators[2].live = false; }, 'ELEVATED', 'QUORUM_MARGIN');
  only((s) => { s.operators.slice(0, 5).forEach((o) => { o.live = false; }); }, 'CRITICAL', 'QUORUM_LOST');
  only((s) => { s.operators.forEach((o) => { o.client = 'a'; }); }, 'ELEVATED', 'CLIENT_MONOCULTURE');
  only((s) => { s.operators[0].client = null; }, 'ELEVATED', 'CLIENT_UNKNOWN');
  only((s) => { s.operators[0].otherSets = 6; }, 'ELEVATED', 'CORRELATED_OPERATORS');
  only((s) => { s.operators[0].otherSets = undefined; }, 'ELEVATED', 'CORRELATED_OPERATORS');
  only((s) => { s.operators[0].stake = 200n; }, 'ELEVATED', 'SINGLE_OPERATOR', { ...t, maxTop3SharePpm: 400000, maxClientSharePpm: 600000 });
  only(() => {}, 'CRITICAL', 'OPERATOR_COUNT', { ...t, minOperators: 13 });
  only((s) => { s.operators[0].stake = 200n; }, 'ELEVATED', 'TOP3', { ...t, maxSingleSharePpm: 200000, maxTop3SharePpm: 300000, maxClientSharePpm: 600000 });
});
test('withdrawn stake and single-operator halt', () => {
  assert.equal(grade(snap((s) => s.operators.forEach((o) => { o.stake = 0n; })), t, 1100).findings[0].rule, 'NO_SLASHABLE_STAKE');
  const [g, r] = rules((s) => { s.operators[0].stake = 1000n; });
  assert.equal(g, 'CRITICAL'); assert.ok(r.includes('ONE_OPERATOR_CAN_HALT'));
});
test('missing threshold throws instead of passing', () => assert.throws(() => grade(snap(), { ...t, quorumPpm: undefined }, 1100)));

// Regression tests for review findings.
test('spelling does not hide concentration, and odd values are never healthy', () => {
  assert.equal(rules((s) => { s.operators[0].id = '0xAB'; s.operators[1].id = '0xab'; })[0], 'UNKNOWN', 'one operator listed twice');
  assert.deepEqual(rules((s) => { s.operators.forEach((o, n) => { o.client = n % 2 ? 'Geth' : ' geth'; }); }), ['ELEVATED', ['CLIENT_MONOCULTURE']]);
  for (const client of ['', ' ', 7]) assert.deepEqual(rules((s) => { s.operators[0].client = client; }), ['ELEVATED', ['CLIENT_UNKNOWN']]);
  assert.deepEqual(rules((s) => { s.operators[0].otherSets = -1; }), ['ELEVATED', ['CORRELATED_OPERATORS']]);
  for (const o of [{ stake: -1n }, { id: 7 }]) assert.equal(rules((s) => { Object.assign(s.operators[0], o); })[0], 'UNKNOWN');
  assert.equal(grade(snap(), t, NaN).grade, 'UNKNOWN');
});
test('thresholds that could never fire are refused', () => {
  for (const o of [{ maxSingleSharePpm: 1_000_001 }, { quorumPpm: 2_000_000 }, { maxClientSharePpm: 5_000_000 }, { maxTop3SharePpm: 1_000_001 }]) assert.throws(() => grade(snap(), { ...t, ...o }, 1100));
});
