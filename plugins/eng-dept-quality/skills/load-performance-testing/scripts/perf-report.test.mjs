import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./perf-report.mjs', import.meta.url));
const summary = {
  scenario: 'load', finishedAt: '2026-01-01T00:00:00Z', state: { testRunDurationMs: 60000 },
  metrics: {
    http_reqs: { values: { count: 100, rate: 1.5 } },
    http_req_duration: { values: { med: 10, 'p(95)': 20, 'p(99)': 30 }, thresholds: { 'p(95)<300': { ok: true } } },
    http_req_failed: { values: { rate: 0 } },
  },
};
const env = Object.fromEntries(['target', 'commit', 'cpu', 'memory', 'databasePool', 'generator', 'dataVolume'].map((k) => [k, 'x']));
const run = (notes) => {
  const dir = mkdtempSync(join(tmpdir(), 'perf-'));
  mkdirSync(join(dir, 'perf/results'), { recursive: true });
  writeFileSync(join(dir, 'perf/results/load.summary.json'), JSON.stringify(summary));
  writeFileSync(join(dir, 'perf/environment.json'), JSON.stringify(env));
  writeFileSync(join(dir, 'perf/notes.md'), notes);
  return spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8' });
};

for (const notes of ['It held 500 req/s.', 'It held twelve hundred requests per second.', 'Roughly FIVE thousand users.', 'About half failed.',
  'Throughput doubled.', 'twenty-five users', '_ten_ users', 'a dozen users', '½ of them', '٥٠٠ users', 'ok {{load.http_reqs.count}}\nand two more']) {
  test(`refuses: ${JSON.stringify(notes)}`, () => {
    const r = run(notes);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stderr, /notes\.md:\d+: (figure typed by hand|number written as a word)/);
  });
}
for (const notes of ['p95 was {{load.http_req_duration.p(95)}} ms per second on {{env.cpu}}.', 'Often someone saw weight and tension; the second run is not tested.']) {
  test(`accepts: ${notes}`, () => assert.equal(run(notes).status, 0, run(notes).stderr));
}
