#!/usr/bin/env node
// Proves check-workflows.mjs rejects unsafe workflows, and that the shell steps of ci.yml find and install every project
// (with stand-ins for the package managers). Needs yq, git and jq. Usage: node selftest-workflows.mjs <known-good ci.yml>
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const good = readFileSync(process.argv[2] ?? '.github/workflows/ci.yml', 'utf8');
const work = mkdtempSync(path.join(tmpdir(), 'workflows-'));
const swap = (from, to) => (s) => {
  const out = s.replace(from, to);
  if (out === s) throw new Error(`mutation did not apply: ${from}`);
  return out;
};
const cases = [
  ['known good', (s) => s, 0, 'OK'],
  ['no permissions', swap(/\npermissions:\n {2}contents: read\n/, '\n'), 1, 'no top-level permissions'],
  ['write-all', swap(/permissions:\n {2}contents: read/, 'permissions: write-all'), 1, 'too broad'],
  ['read-all', swap(/permissions:\n {2}contents: read/, 'permissions: read-all'), 1, 'too broad'],
  ['top-level write', swap('contents: read', 'contents: write'), 1, 'top-level contents: write'],
  ['tag instead of SHA', swap(/checkout@[0-9a-f]{40}/, 'checkout@v7'), 1, 'not pinned'],
  ['no version comment', swap(/(checkout@[0-9a-f]{40}) #.*/, '$1'), 1, 'no version comment'],
  ['credentials kept', swap('persist-credentials: false', 'fetch-tags: false'), 1, 'persist-credentials'],
  ['pull_request_target', swap('  pull_request:', '  pull_request_target:'), 1, 'pull_request_target'],
  ['script injection', swap('uv sync --locked', 'echo "${{ github.event.pull_request.title }}"'), 1, 'script injection'],
  ['head_ref injection', swap('uv sync --locked', 'echo ${{ github.head_ref }}'), 1, 'script injection'],
  ['secret in script', swap('uv sync --locked', 'echo ${{ secrets.TOKEN }}'), 1, 'secret interpolated'],
  ['ignored step failure', swap('run: bash scripts/verify.sh', 'run: bash scripts/verify.sh\n        continue-on-error: true'), 1, 'continue-on-error'],
  ['discarded exit code', swap('bash scripts/verify.sh', 'bash scripts/verify.sh || true'), 1, 'verify.sh'],
  ['conditional gate', swap('- name: Verify\n', "- name: Verify\n        if: github.actor == 'x'\n"), 1, 'unconditionally'],
  ['conditional job', swap('    name: verify\n', '    name: verify\n    if: false\n'), 1, 'has if'],
  ['job that a skipped dependency skips', swap('    name: verify\n', '    name: verify\n    needs: other\n'), 1, 'has needs'],
  ['ignored job failure', swap('    name: verify\n', '    name: verify\n    continue-on-error: true\n'), 1, 'continue-on-error'],
  ['matrix changes the check name', swap('    name: verify\n', '    name: verify\n    strategy: { matrix: { n: [1] } }\n'), 1, 'has strategy'],
  ['path filter', swap('  pull_request:\n', "  pull_request:\n    paths: ['src/**']\n"), 1, 'pull_request is filtered'],
  ['ignored paths', swap('  push:\n', "  push:\n    paths-ignore: ['**']\n"), 1, 'push is filtered'],
  ['branch filter', swap('  pull_request:\n', '  pull_request:\n    branches: [x]\n'), 1, 'pull_request is filtered'],
  ['type filter', swap('  pull_request:\n', '  pull_request:\n    types: [labeled]\n'), 1, 'pull_request is filtered'],
  ['no pull_request', swap('  pull_request:\n', ''), 1, 'trigger pull_request is missing'],
  ['no merge_group', swap('  merge_group:\n', ''), 1, 'trigger merge_group is missing'],
  ['no push', swap(/ {2}push:\n {4}branches: \[main\]\n/, ''), 1, 'trigger push is missing'],
  ['workflow_run', swap('  merge_group:\n', '  merge_group:\n  workflow_run:\n    workflows: [x]\n'), 1, 'workflow_run'],
  ['exit code thrown away', swap('run: bash scripts/verify.sh', 'run: |\n          set +e\n          bash scripts/verify.sh\n          exit 0'), 1, 'whole command'],
  ['second line', swap('run: bash scripts/verify.sh', 'run: |\n          bash scripts/verify.sh\n          true'), 1, 'whole command'],
  ['swallowing shell', swap('run: bash scripts/verify.sh', "run: bash scripts/verify.sh\n        shell: bash -c '{0} || true'"), 1, 'the step has shell'],
  ['default shell', swap('    name: verify\n', "    name: verify\n    defaults: { run: { shell: \"bash -c '{0} || true'\" } }\n"), 1, 'has defaults'],
  ['workflow default shell', swap('jobs:\n', "defaults: { run: { shell: sh } }\njobs:\n"), 1, 'the workflow has defaults'],
  ['step environment', swap('run: bash scripts/verify.sh', 'run: bash scripts/verify.sh\n        env: { BASH_ENV: x.sh }'), 1, 'the step has env'],
  ['job BASH_ENV', swap('      APP_ENV: test\n', '      APP_ENV: test\n      BASH_ENV: x.sh\n'), 1, 'BASH_ENV'],
  ['null permissions', swap(/permissions:\n {2}contents: read/, 'permissions:'), 1, 'permissions is empty'],
  ['renamed check', swap('    name: verify\n', '    name: checks\n'), 1, 'no job called verify'],
  ['decoy job', (s) => `${s}\n  decoy:\n    name: verify\n    runs-on: ubuntu-24.04\n    timeout-minutes: 1\n    steps:\n      - run: 'true'\n`, 1, '2 jobs are called verify'],
  ['no timeout', swap(/ +timeout-minutes: 30\n/, ''), 1, 'timeout-minutes'],
  ['unpinned service', swap('    env:\n      APP_ENV', '    services:\n      db:\n        image: postgres:18\n    env:\n      APP_ENV'), 1, 'not pinned by digest'],
];
// [label, files of the project, exit code of the failing or last step, lines that must appear]
const pkg = (o = {}) => JSON.stringify({ name: 'p', ...o });
const projects = [
  ['npm only', { 'package.json': pkg(), 'package-lock.json': '' }, 0, ['bun=\n', 'npm ci in .']],
  ['pnpm only', { 'package.json': pkg({ packageManager: 'pnpm@10.1.2' }), 'pnpm-lock.yaml': '' }, 0, ['bun=\n', 'pnpm=./package.json', 'pnpm install --frozen-lockfile in .']],
  ['Bun at the root', { 'package.json': pkg({ packageManager: 'bun@1.3.14' }), 'bun.lock': '' }, 0, ['bun=package.json', 'bun install --frozen-lockfile in .']],
  ['Bun, old binary lockfile', { 'package.json': pkg({ packageManager: 'bun@1.3.14' }), 'bun.lockb': '' }, 0, ['bun install --frozen-lockfile in .']],
  ['npm root with Bun services', { 'package.json': pkg({ packageManager: 'npm@10.9.8' }), 'package-lock.json': '', '.bun-version': '1.3.14', 'services/a/package.json': pkg(), 'services/a/bun.lock': '', 'services/b/package.json': pkg(), 'services/b/bun.lock': '' }, 0,
    ['bun=.bun-version', 'npm ci in .', 'bun install --frozen-lockfile in services/a', 'bun install --frozen-lockfile in services/b']],
  ['Bun pinned in a service', { 'services/a/package.json': pkg({ packageManager: 'bun@1.3.14+sha.1' }), 'services/a/bun.lock': '' }, 0, ['bun=services/a/package.json', 'bun install --frozen-lockfile in services/a']],
  ['Bun without a version', { 'package.json': pkg(), 'bun.lock': '' }, 1, ['::error::', '.bun-version']],
  ['a version file without a Bun lockfile', { '.bun-version': '1.3.14', 'package.json': pkg(), 'package-lock.json': '' }, 0, ['bun=\n', 'npm ci in .']],
  ['no lockfile', { 'package.json': pkg() }, 1, ['has no']],
];
function runSteps(steps, files) {
  const dir = mkdtempSync(path.join(work, 'p-'));
  const bin = mkdtempSync(path.join(work, 'bin-'));
  for (const tool of ['npm', 'pnpm', 'bun']) {
    writeFileSync(path.join(bin, tool), `#!/usr/bin/env bash\nd="$(git rev-parse --show-prefix)"; d="\${d%/}"\necho "${tool} $* in \${d:-.}"\n`);
    chmodSync(path.join(bin, tool), 0o755);
  }
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'add', '-A']);
  const output = path.join(bin, 'output');
  let out = '';
  for (const script of steps) {
    const r = spawnSync('bash', ['-e', '-c', script], { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_OUTPUT: output } });
    out += r.stdout + r.stderr + (existsSync(output) ? readFileSync(output, 'utf8') : '');
    if (r.status !== 0) return [r.status, out];
  }
  return [0, out];
}

let bad = 0;
let count = cases.length;
try {
  for (const [label, change, code, needle] of cases) {
    const dir = mkdtempSync(path.join(work, 'c-'));
    mkdirSync(path.join(dir, '.github/workflows'), { recursive: true });
    writeFileSync(path.join(dir, '.github/workflows/ci.yml'), change(good));
    const r = spawnSync(process.execPath, [path.join(import.meta.dirname, 'check-workflows.mjs'), '--root', dir], { encoding: 'utf8' });
    const out = r.stdout + r.stderr;
    if (r.status === code && out.includes(needle)) console.log(`ok   ${label}`);
    else { bad += 1; console.error(`BAD  ${label}: exit ${r.status}\n${out}`); }
  }
  const file = path.join(work, 'ci.yml');
  writeFileSync(file, good);
  const { jobs } = JSON.parse(execFileSync('yq', ['-o=json', 'explode(.)', file], { encoding: 'utf8' }));
  const steps = jobs.verify.steps.filter((s) => s.id === 'find' || /^Install dependencies/.test(s.name ?? '')).map((s) => s.run);
  if (steps.length === 2 && steps[1].includes('bun.lock')) {
    count += projects.length;
    for (const [label, files, code, needles] of projects) {
      const [status, out] = runSteps(steps, files);
      const absent = needles.filter((n) => !out.includes(n));
      if (status === code && absent.length === 0) console.log(`ok   ${label}`);
      else { bad += 1; console.error(`BAD  ${label}: exit ${status}, not found: ${absent.join(' | ')}\n${out}`); }
    }
  } else console.log('note: ci.yml has no Bun support or other step names, so its install steps were not tried');
} finally { rmSync(work, { recursive: true, force: true }); }
console.log(`${count} check(s), ${bad} wrong`);
process.exit(bad === 0 ? 0 : 1);
