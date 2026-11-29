// Checks on the real repository content, not fixtures.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { loadBundles } from '../scripts/lib/catalog.mjs';
import { DEPARTMENTS, LISTING_BUDGET_CHARS, PLUGIN_MAX_FILES, PLUGIN_SKILL_ID_MAX } from '../scripts/lib/config.mjs';
import { planPlugins } from '../scripts/lib/plugins.mjs';
import { listFiles, loadSkills, resolveRequires } from '../scripts/lib/skills.mjs';
import { REPO } from './helpers.mjs';

const skills = readdirSync(join(REPO, 'skills')).filter((d) => existsSync(join(REPO, 'skills', d, 'SKILL.md')));

test('the orchestrator routes every skill', () => {
  const table = readFileSync(join(REPO, 'skills/engineering-department-orchestrator/references/routing.md'), 'utf8');
  assert.deepEqual(skills.filter((s) => !table.includes(`\`${s}\``)), []);
});

test('5: the adoption bundle brings the process skills and stays within the listing budget, also with another bundle', () => {
  const all = loadSkills(REPO);
  const of = (...names) => resolveRequires(all, names.flatMap((n) => loadBundles(REPO).find((b) => b.stem === n).data.skills));
  const size = (list) => list.reduce((n, s) => n + s.length + all.get(s).data.description.length, 0);
  const adoption = of('brownfield-adoption');
  for (const s of ['engineering-department-orchestrator', 'systematic-debugging-workflow', 'code-review-workflow', 'test-first-development', 'completion-verification']) assert.ok(adoption.includes(s), s);
  const slice = of('core-process', 'minimal-fullstack-standalone');
  for (const s of ['threat-modeling', 'repository-hygiene', 'toolchain-version-pinning', 'eslint-typescript-setup', 'prettier-formatting-setup', 'engineering-docs-adr-runbooks', 'code-review-workflow']) assert.ok(slice.includes(s), s);
  assert.ok(size(adoption) <= 5000, String(size(adoption)));
  assert.ok(size(slice) <= LISTING_BUDGET_CHARS, String(size(slice)));
  assert.ok(!of('brownfield-adoption').includes('vitest-jest-unit-integration-testing'), 'flaky-test-management brings no runner');
});

test('the React SPA and mobile bundles fit the listing budget together with core-process', () => {
  const all = loadSkills(REPO);
  for (const [bundle, must] of [['react-spa-web', 'react-vite-spa-bootstrap'], ['mobile-app', 'maestro-mobile-e2e']]) {
    const list = resolveRequires(all, ['core-process', bundle].flatMap((n) => loadBundles(REPO).find((b) => b.stem === n)?.data.skills ?? []));
    assert.ok(list.includes(must), `${bundle} brings ${must}`);
    const size = list.reduce((n, s) => n + s.length + all.get(s).data.description.length, 0);
    assert.ok(size <= LISTING_BUDGET_CHARS, `${bundle}: ${size}`);
  }
});

test('Playwright and Cypress ship the same test identity provider', () => {
  const read = (s) => readFileSync(join(REPO, 'skills', s, 'assets/e2e/oidc.sh'));
  assert.ok(read('cypress-web-e2e').equals(read('playwright-web-e2e')));
});

test('no extended-regex git grep uses \\b, which some Git builds never match', () => {
  const bad = [];
  for (const s of skills) for (const f of listFiles(join(REPO, 'skills', s)).filter((x) => /\.(md|sh|mjs|ya?ml)$/.test(x))) {
    readFileSync(join(REPO, 'skills', s, f), 'utf8').split('\n').forEach((l, i) => {
      if (/(git grep|^\s*src) (?:-\S+ )*-[a-zA-Z]*E/.test(l) && /\\[bB]/.test(l.replace(/#.*$/, ''))) bad.push(`${s}/${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});

test('14: process skills hold no command in a two-word variable, which zsh does not split', () => {
  const all = loadSkills(REPO);
  const scope = skills.filter((s) => all.get(s).data.metadata?.kind === 'process' || /^engineering-(contract|department)/.test(s));
  for (const s of scope) for (const f of listFiles(join(REPO, 'skills', s)).filter((x) => x.endsWith('.md'))) assert.doesNotMatch(readFileSync(join(REPO, 'skills', s, f), 'utf8'), /^\s*`?[A-Z]+="(node|bash|npx|pnpm) [^"]*"`?\s*(is\b|$)/m, `${s}/${f}`);
});

// Tests that need no package install, service or container.
const SELF_CONTAINED = [
  'engineering-docs-adr-runbooks/scripts/check-doc-links.test.mjs',
  'load-performance-testing/scripts/perf-report.test.mjs',
  'postgresql-migrations-orm/scripts/migration-timeouts.test.mjs',
  'blockchain-rwa-tokenization/scripts/check-admin-roles.test.mjs',
  'smart-contract-evm/scripts/chain-check.test.mjs',
  'smart-contract-evm/scripts/verify-addresses.test.mjs',
  'repository-hygiene/scripts/list-installed-skills.test.mjs',
  'ai-agent-github-workflows/scripts/audit-workflows.test.mjs',
  'vitest-jest-unit-integration-testing/assets/integration/assert-test-target.test.mjs',
  'notifications-email-service/assets/src/notifications.test.mjs',
  'github-app-agent-sandboxing/assets/sandbox/model-proxy.test.mjs',
  'ai-agent-github-workflows/assets/agent/agent.test.mjs',
  'blockchain-ai-agent-wallets/assets/agent-wallet.test.mjs',
  'blockchain-compliance-identity/assets/compliance.test.mjs',
  'blockchain-cross-chain-interop/assets/bridge.test.mjs',
  'blockchain-depin/assets/depin.test.mjs',
  'blockchain-modular-rollups/scripts/check-chain-profile.test.mjs',
  'blockchain-restaking-security/assets/risk-scorer.test.mjs',
  'blockchain-rwa-tokenization/assets/lifecycle.test.mjs',
  'blockchain-stablecoin-payments/assets/payment-intent.test.mjs',
  'completion-verification/scripts/check-integrity.test.mjs',
  'database-migration-safety/scripts/destructive-guard.test.mjs',
  'engineering-contract/scripts/manifest.test.mjs',
  'engineering-department-orchestrator/scripts/discover.test.mjs',
  'everyday-change-workflow/scripts/worktree-snapshot.test.mjs',
  'flaky-test-management/scripts/check-quarantine.test.mjs',
  'multi-agent-coordination/scripts/check-lanes.test.mjs',
  'cypress-web-e2e/scripts/merge-junit.test.mjs',
  'cypress-web-e2e/scripts/cypress-run.test.mjs',
  'maestro-mobile-e2e/scripts/check-flows.test.mjs',
  'structured-logging-pino-winston/scripts/check-log-line.test.mjs',
  'structured-logging-pino-winston/scripts/find-log-calls.test.mjs',
];
test('skill tests pass: schema-validation-zod-joi/scripts/find-unvalidated-input.test.sh', () => {
  const r = spawnSync('bash', [join(REPO, 'skills/schema-validation-zod-joi/scripts/find-unvalidated-input.test.sh')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

for (const f of SELF_CONTAINED) {
  test(`skill tests pass: ${f}`, { skip: Number(process.versions.node.split('.')[0]) < 22 && 'shipped modules need Node 22' }, () => {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ['--test', join(REPO, 'skills', f)], { encoding: 'utf8', env });
    assert.equal(r.status, 0, r.stdout.slice(-3000) + r.stderr.slice(-1000));
    assert.ok(!/^# pass 0$/m.test(r.stdout), 'no tests ran');
  });
}

// Plugin packs (shared/plugin-packs.json). Compare with the generated tree: node scripts/build-plugins.mjs --check.
const packOf = (plan, name) => plan.packs.find((p) => p.name === name);
let cached;
const plugins = () => (cached ??= planPlugins(REPO));

test('every department belongs to exactly one plugin pack', () => {
  assert.deepEqual(plugins().packs.flatMap((p) => p.departments).sort(), [...DEPARTMENTS].sort());
  assert.deepEqual([...new Set(plugins().packs.flatMap((p) => p.own))].sort(), [...skills].sort(), 'every skill is in a pack');
});

test('every plugin pack fits the listing budget and the file limit', () => {
  const plan = plugins();
  assert.deepEqual(plan.errors, []);
  assert.ok(plan.packs.length > 1);
  for (const p of plan.packs) {
    assert.ok(p.listingChars <= LISTING_BUDGET_CHARS, `${p.name}: ${p.listingChars}`);
    const files = plan.files.filter((f) => f.path.startsWith(`plugins/${p.name}/`)).length;
    assert.ok(files > p.skills.length && files <= PLUGIN_MAX_FILES, `${p.name}: ${files}`);
  }
});

test('the core pack carries the orchestrator and the process skills and stays under 5000 listing characters', () => {
  const core = packOf(plugins(), 'eng-dept-core');
  const all = loadSkills(REPO);
  const wanted = skills.filter((s) => ['engineering-foundations', 'engineering-process'].includes(all.get(s).data.metadata.department));
  assert.deepEqual([...core.own], wanted.sort());
  for (const s of ['engineering-department-orchestrator', 'systematic-debugging-workflow', 'code-review-workflow', 'test-first-development', 'completion-verification']) assert.ok(core.skills.includes(s), s);
  assert.ok(core.listingChars < 5000, String(core.listingChars));
});

test('every relative reference between skills resolves inside its pack', () => {
  let references = 0;
  for (const p of plugins().packs) {
    for (const s of p.skills) {
      for (const f of listFiles(join(REPO, 'skills', s)).filter((x) => x.endsWith('.md'))) {
        for (const [, target] of readFileSync(join(REPO, 'skills', s, f), 'utf8').matchAll(/\.\.\/([a-z0-9-]+)\/(?:SKILL\.md|scripts\/)/g)) {
          if (!skills.includes(target)) continue;
          references += 1;
          assert.ok(p.skills.includes(target), `${p.name}: ${s}/${f} -> ${target}`);
        }
      }
    }
  }
  assert.ok(references > 100, `only ${references} references seen`);
});

test('plugin:skill is 64 characters or fewer for every skill in every pack', () => {
  assert.ok(plugins().packs.length);
  for (const p of plugins().packs) for (const s of p.skills) assert.ok(`${p.name}:${s}`.length <= PLUGIN_SKILL_ID_MAX, `${p.name}:${s}`);
});
