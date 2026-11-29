// Tests for scripts/release-gate.sh with a stubbed gh. Run: node --test release-gate.test.mjs   (needs bash and jq)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const gate = [path.join(import.meta.dirname, '../scripts/release-gate.sh'), path.join(import.meta.dirname, 'release-gate.sh')].find((f) => existsSync(f));
const REPO = 'Org/svc';
const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const DIGEST = `sha256:${'c'.repeat(64)}`;
const IMAGE = 'ghcr.io/org/app';
const CONFIG = {
  ci: { workflow: 'ci.yml', check: 'verify' },
  build: { workflow: 'build-image.yml', registry: '' },
  environments: { preview: { reviewers: false, unmerged: true, events: ['push', 'workflow_dispatch'] }, 'npm-release': { events: ['push'] } },
  services: { app: { context: '.', dockerfile: 'Dockerfile' } },
};
const run = (over = {}) => ({ id: 7, run_number: 7, head_sha: SHA, event: 'push', status: 'completed', conclusion: 'success', head_repository: { full_name: REPO }, ...over });
const environment = (over = {}) => ({
  protection_rules: [{ type: 'required_reviewers', prevent_self_review: true, reviewers: [{ type: 'User' }] }, { type: 'branch_policy' }],
  deployment_branch_policy: { protected_branches: false, custom_branch_policies: true },
  ...over,
});
const statement = (name = IMAGE, sha256 = 'c'.repeat(64)) => [{ verificationResult: { statement: { subject: [{ name, digest: { sha256 } }] } } }];

// world: what the stubbed GitHub answers. A missing answer is a 404.
function world(over = {}) {
  return {
    repo: { default_branch: 'main' },
    runs: { workflow_runs: [run()] },
    jobs: { jobs: [{ name: 'verify', conclusion: 'success' }] },
    compare: { status: 'behind' },
    environment: environment(),
    policies: { branch_policies: [{ name: 'main', type: 'branch' }] },
    attestation: statement(),
    ...over,
  };
}
const STUB = `#!/usr/bin/env node
const w = JSON.parse(require('fs').readFileSync(process.env.STUB_WORLD, 'utf8'));
const a = process.argv.slice(2);
require('fs').appendFileSync(process.env.STUB_WORLD + '.log', a.join(' ') + '\\n');
let v;
if (a[0] === 'attestation') v = w.attestation;
else {
  const u = a[1];
  if (u === 'repos/${REPO}') v = w.repo;
  else if (u.includes('/deployment-branch-policies')) v = w.policies;
  else if (u.includes('/environments/')) v = w.environment;
  else if (u.includes('/compare/')) v = w.compare;
  else if (u.includes('/jobs')) v = w.jobs;
  else if (u.startsWith('repos/${REPO}/actions/workflows/' + (w.ciFile ?? 'ci.yml') + '/runs')) v = w.runs;
}
if (v === undefined || v === null) { console.error('HTTP 404'); process.exit(1); }
console.log(JSON.stringify(v));
`;
function call({ env = {}, config = CONFIG, w = world(), args = [] } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'gate-'));
  try {
    writeFileSync(path.join(dir, 'gh'), STUB);
    chmodSync(path.join(dir, 'gh'), 0o755);
    writeFileSync(path.join(dir, 'world'), JSON.stringify(w));
    writeFileSync(path.join(dir, 'config.json'), typeof config === 'string' ? config : JSON.stringify(config));
    const r = spawnSync('bash', [gate, ...args], {
      encoding: 'utf8',
      env: {
        PATH: `${dir}:${process.env.PATH}`, HOME: dir, STUB_WORLD: path.join(dir, 'world'), GATE_CONFIG: path.join(dir, 'config.json'),
        GATE_WAIT: '0', GITHUB_OUTPUT: path.join(dir, 'out'), GITHUB_STEP_SUMMARY: path.join(dir, 'sum'), GITHUB_REPOSITORY: REPO,
        GITHUB_REF: 'refs/heads/main', GITHUB_SHA: OTHER, GITHUB_EVENT_NAME: 'workflow_dispatch', GATE_ENVIRONMENT: 'production',
        GATE_COMMIT: SHA, GATE_IMAGE: 'true', GATE_DIGEST: DIGEST, ...env,
      },
    });
    const out = existsSync(path.join(dir, 'out')) ? Object.fromEntries(readFileSync(path.join(dir, 'out'), 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])) : {};
    const log = existsSync(path.join(dir, 'world.log')) ? readFileSync(path.join(dir, 'world.log'), 'utf8') : '';
    return { ...r, out, log };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const passes = (name, o, check) => test(`passes: ${name}`, () => {
  const r = call(o);
  assert.equal(r.status, 0, r.stderr);
  check?.(r);
});
const refuses = (name, o, why) => test(`refuses: ${name}`, () => {
  const r = call(o);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, why);
  assert.deepEqual(r.out, {}, 'nothing may be handed to the deploy job');
});
const push = { GITHUB_EVENT_NAME: 'push', GITHUB_SHA: SHA };
const noImage = { GATE_IMAGE: 'false', GATE_DIGEST: '' };

passes('production image', {}, (r) => {
  assert.equal(r.out.image, `${IMAGE}@${DIGEST}`);
  assert.equal(r.out.environment, 'production');
  assert.match(r.log, /attestation verify oci:\/\/ghcr\.io\/org\/app@sha256:c{64} --repo Org\/svc --signer-workflow Org\/svc\/\.github\/workflows\/build-image\.yml --source-ref refs\/heads\/main --source-digest a{40} --deny-self-hosted-runners/);
});
passes('commit-only production', { env: noImage }, (r) => assert.equal(r.out.image, ''));
passes('preview on push without reviewers', { env: { ...push, ...noImage, GATE_ENVIRONMENT: 'preview' }, w: world({ environment: environment({ protection_rules: [] }) }) });
passes('release on push', { env: { ...push, ...noImage, GATE_ENVIRONMENT: 'npm-release', GATE_COMMIT: '' } }, (r) => assert.equal(r.out.commit, SHA));
passes('approved preview of an unmerged commit', { env: { ...noImage, GATE_ENVIRONMENT: 'preview' }, w: world({ compare: { status: 'diverged' }, runs: { workflow_runs: [run({ event: 'pull_request' })] } }) },
  (r) => assert.equal(r.out.on_default_branch, 'false'));
passes('CI workflow and check renamed in one place', { config: { ...CONFIG, ci: { workflow: 'pipeline.yaml', check: 'all-green' } }, w: world({ ciFile: 'pipeline.yaml', jobs: { jobs: [{ name: 'all-green', conclusion: 'success' }] } }) });
passes('build', { env: { ...push, GATE_MODE: 'build', GATE_ENVIRONMENT: '', GATE_COMMIT: '', GATE_IMAGE: 'false', GATE_DIGEST: '' } }, (r) =>
  assert.deepEqual(JSON.parse(r.out.services), [{ service: 'app', context: '.', dockerfile: 'Dockerfile', platforms: 'linux/amd64', target: '', image: IMAGE }]));
passes('verify-image', { args: ['verify-image', `${IMAGE}@${DIGEST}`, SHA] });

refuses('environment missing', { w: world({ environment: null }) }, /does not exist/);
refuses('no reviewers', { w: world({ environment: environment({ protection_rules: [{ type: 'branch_policy' }] }) }) }, /no required reviewers/);
refuses('reviewer rule without reviewers', { w: world({ environment: environment({ protection_rules: [{ type: 'required_reviewers', reviewers: [] }] }) }) }, /no required reviewers/);
refuses('unknown environment without reviewers', { env: { ...noImage, GATE_ENVIRONMENT: 'infra-dev' }, w: world({ environment: environment({ protection_rules: [] }) }) }, /no required reviewers/);
refuses('no branch rule', { w: world({ environment: environment({ deployment_branch_policy: null }) }) }, /limited to selected branches/);
refuses('protected-branches rule', { w: world({ environment: environment({ deployment_branch_policy: { protected_branches: true, custom_branch_policies: false } }) }) }, /limited to selected branches/);
refuses('wildcard branch rule', { w: world({ policies: { branch_policies: [{ name: 'main' }, { name: '*' }] } }) }, /nothing else/);
refuses('empty branch rules', { w: world({ policies: { branch_policies: [] } }) }, /nothing else/);
refuses('tag rule named like the branch', { w: world({ policies: { branch_policies: [{ name: 'main', type: 'tag' }] } }) }, /nothing else/);
refuses('branch rules unreadable', { w: world({ policies: null }) }, /cannot read the branch rules/);
for (const name of ['RELEASE', 'npm-Release', 'reLEASE', 'PRODUCTION', 'eu-PrOd']) {
  refuses(`${name} configured without reviewers`, { env: { GATE_ENVIRONMENT: name }, config: { ...CONFIG, environments: { [name]: { reviewers: false } } } }, /may not be configured/);
}
refuses('production configured without reviewers', { config: { ...CONFIG, environments: { production: { reviewers: false } } } }, /may not be configured/);
refuses('production configured for unmerged commits', { config: { ...CONFIG, environments: { production: { unmerged: true } } } }, /may not be configured/);
refuses('unmerged commit where the environment does not allow it', { env: { ...noImage, GATE_ENVIRONMENT: 'staging' }, w: world({ compare: { status: 'ahead' } }) }, /is not on main/);
refuses('production on push', { env: push }, /does not accept push/);
refuses('pull_request_target', { env: { GITHUB_EVENT_NAME: 'pull_request_target', GATE_ENVIRONMENT: 'preview', ...noImage } }, /does not accept/);
refuses('dispatch from another branch', { env: { GITHUB_REF: 'refs/heads/x' } }, /run this from main/);
refuses('short commit', { env: { GATE_COMMIT: 'abc' } }, /40-character/);
refuses('path in environment', { env: { GATE_ENVIRONMENT: '../x' } }, /invalid name/);
refuses('unmerged commit to production', { w: world({ compare: { status: 'ahead' } }) }, /is not on main/);
refuses('unmerged commit to an unapproved preview', { env: { ...noImage, GATE_ENVIRONMENT: 'preview' }, w: world({ compare: { status: 'ahead' }, environment: environment({ protection_rules: [] }) }) }, /no required reviewers/);
refuses('compare unreadable', { w: world({ compare: null }) }, /cannot compare/);
refuses('no CI run', { w: world({ runs: { workflow_runs: [] } }) }, /missing/);
refuses('CI failed', { w: world({ runs: { workflow_runs: [run({ conclusion: 'failure' })] } }) }, /is failure/);
refuses('CI cancelled after an earlier success', { w: world({ runs: { workflow_runs: [run(), run({ id: 8, run_number: 8, conclusion: 'cancelled' })] } }) }, /is cancelled/);
refuses('CI unfinished', { w: world({ runs: { workflow_runs: [run({ status: 'in_progress', conclusion: null })] } }) }, /unfinished/);
refuses('CI of a fork', { w: world({ runs: { workflow_runs: [run({ head_repository: { full_name: 'evil/svc' } })] } }) }, /missing/);
refuses('only a pull request run for a merged commit', { w: world({ runs: { workflow_runs: [run({ event: 'pull_request' })] } }) }, /missing/);
refuses('CI of another commit', { w: world({ runs: { workflow_runs: [run({ head_sha: OTHER })] } }) }, /missing/);
refuses('green run without the check', { w: world({ jobs: { jobs: [{ name: 'lint', conclusion: 'success' }] } }) }, /check 'verify'/);
refuses('skipped check', { w: world({ jobs: { jobs: [{ name: 'verify', conclusion: 'skipped' }] } }) }, /check 'verify'/);
refuses('runs unreadable', { w: world({ runs: null }) }, /cannot read the runs|::error/);
refuses('no attestation', { w: world({ attestation: null }) }, /no valid attestation/);
refuses('attestation about another image', { w: world({ attestation: statement('ghcr.io/org/other') }) }, /not about/);
refuses('attestation about another digest', { w: world({ attestation: statement(IMAGE, 'd'.repeat(64)) }) }, /not about/);
refuses('empty attestation list', { w: world({ attestation: [] }) }, /not about/);
refuses('tag instead of digest', { env: { GATE_DIGEST: 'v1.2.3' } }, /image_digest must be/);
refuses('image deploy without digest', { env: { GATE_DIGEST: '' } }, /image_digest must be/);
refuses('digest given to a commit-only deploy', { env: { GATE_IMAGE: 'false' } }, /does not deploy an image/);
refuses('service not configured', { env: { GATE_SERVICE: 'ghost' } }, /no valid service/);
refuses('two services and none named', { config: { ...CONFIG, services: { a: {}, b: {} } } }, /name one/);
refuses('building another commit', { env: { GATE_MODE: 'build' } }, /only the commit of this run/);
refuses('build without green CI', { env: { ...push, GATE_MODE: 'build', GATE_COMMIT: '' }, w: world({ runs: { workflow_runs: [run({ conclusion: 'failure' })] } }) }, /is failure/);
refuses('unknown mode', { env: { GATE_MODE: 'x' } }, /unknown mode/);
refuses('broken config', { config: '{' }, /cannot read/);
refuses('config without check', { config: { ...CONFIG, ci: { workflow: 'ci.yml' } } }, /no \.ci\.check/);
refuses('workflow path tricks', { config: { ...CONFIG, ci: { workflow: '../x.yml/..', check: 'v' } } }, /file name/);
refuses('verify-image with a tag', { args: ['verify-image', `${IMAGE}:v1`, SHA] }, /usage/);
