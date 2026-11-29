// node --test scripts/audit-workflows.test.mjs    Every unsafe fixture must be reported, every safe one must pass.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./audit-workflows.sh', import.meta.url));
const audit = (text) => {
  const dir = mkdtempSync(join(tmpdir(), 'audit-'));
  writeFileSync(join(dir, 'x.yml'), text);
  return spawnSync('bash', [script, dir], { encoding: 'utf8' });
};
const E = (x) => '${{ ' + x + ' }}';
const wf = (on, steps, { perms = 'permissions: {}', job = '' } = {}) =>
  `name: x\non:\n${on}\n${perms}\njobs:\n  a:\n    runs-on: ubuntu-24.04\n${job}    steps:\n${steps}\n`;
const comment = '  issue_comment:\n    types: [created]';
const push = '  push:\n    branches: [main]';
const pr = '  pull_request:';
const onRun = '  workflow_run:\n    workflows: [ci]\n    types: [completed]';
const agent = `      - run: claude -p "fix"\n        env:\n          K: ${E('secrets.MODEL_KEY')}`;
const member = "    if: contains(fromJSON('[\"OWNER\",\"COLLABORATOR\"]'), github.event.comment.author_association)\n";
const run = (cmd) => `      - run: ${cmd}`;

const unsafe = {
  'comment agent, no author check': [wf(comment, agent), /no author check/],
  'author check only in a comment': [wf(comment, `${agent}\n        # author_association`), /no author check/],
  'inline trigger list': [wf('', agent).replace('on:\n\n', 'on: [issue_comment]\n'), /no author check/],
  'quoted on key': [wf(comment, agent).replace('on:', '"on":'), /no author check/],
  'issues agent': [wf('  issues:\n    types: [opened]', agent), /no author check/],
  'review comment agent': [wf('  pull_request_review_comment:', agent), /no author check/],
  'write token, no secret': [wf(comment, run('./triage'), { perms: 'permissions:\n  issues: write' }), /no author check/],
  'contents write plus secret': [wf(comment, agent, { job: member, perms: 'permissions:\n  contents: write' }), /contents write and a secret/],
  'contents write plus secret, flow style': [wf(comment, agent, { job: member, perms: 'permissions: {contents: write}' }), /contents write and a secret/],
  'pull_request_target': [wf('  pull_request_target:', run('true')), /pull_request_target/],
  'workflow_run without origin check': [wf(onRun, run('./deploy')), /workflow_run/],
  'workflow_run checks out the head': [wf(onRun, `      - uses: actions/checkout@${'a'.repeat(40)}\n        with:\n          ref: ${E('github.event.workflow_run.head_sha')}`, { job: "    if: github.event.workflow_run.head_repository.full_name == github.repository\n" }), /workflow_run.*checks out/],
  'plain merge': [wf(push, run('gh pr merge "$N" --squash')), /--match-head-commit/],
  'auto merge': [wf(push, run('gh pr merge --auto "$N"')), /--match-head-commit/],
  'merge over two lines': [wf(push, '      - run: |\n          gh pr merge "$N" \\\n            --squash'), /--match-head-commit/],
  'second merge unguarded': [wf(push, '      - run: |\n          gh pr merge 1 --match-head-commit "$S"\n          gh pr merge 2'), /--match-head-commit/],
  'merge API without sha': [wf(push, run('gh api -X PUT "repos/o/r/pulls/$N/merge"')), /--match-head-commit/],
  'script merge without sha': [wf(push, '      - uses: ./x\n        with:\n          script: |\n            await github.rest.pulls.merge({ owner, repo, pull_number })'), /--match-head-commit/],
  'model key on pull_request': [wf(pr, agent), /reads secrets/],
  unpinned: [wf(push, '      - uses: actions/checkout@v7'), /unpinned/],
  'no permissions': [wf(push, run('true'), { perms: '' }), /no top-level permissions/],
  'event text as agent prompt': [wf(push, `      - uses: ./agent\n        with:\n          prompt: ${E('github.event.issue.body')}`), /event text/],
};
for (const x of ['github.head_ref', "github['head_ref']", 'github.HEAD_REF', 'github.ref_name', 'github.event.issue.title', 'github.event.comment.body', 'github.event.pull_request.head.ref', 'github.event.pull_request.head.label', 'github.event.review.body', 'github.event.discussion.title', 'github.event.head_commit.message', 'github.event.commits[0].message', 'github.event.workflow_run.head_branch', 'github.event.workflow_run.display_title', 'github.event.pages[0].page_name', 'github.event.inputs.x', 'inputs.x', 'toJSON(github.event)', 'toJSON(github)', "format('{0}', github.head_ref)"]) {
  unsafe[`injection, inline run: ${x}`] = [wf(push, run(`echo "${E(x)}"`)), /inside run/];
  unsafe[`injection, block run: ${x}`] = [wf(push, `      - name: n\n        run: |\n          set -e\n          echo ${E(x)}\n        env:\n          A: b`), /inside run/];
}
unsafe['injection in github-script'] = [wf(push, `      - uses: ./x\n        with:\n          script: |\n            const t = "${E('github.head_ref')}"`), /inside run/];
unsafe['injection, expression over two lines'] = [wf(push, '      - run: |\n          echo ${{\n            github.head_ref }}'), /inside run/];
unsafe['injection in a shell comment'] = [wf(push, `      - run: |\n          # ${E('github.head_ref')}\n          true`), /inside run/];

for (const [name, [text, re]] of Object.entries(unsafe)) test(`reports: ${name}`, () => {
  const r = audit(text);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, re);
});

const safe = {
  'comment agent with author check': wf(comment, agent, { job: member }),
  'comment agent with the shipped gate': wf(comment, `${agent}\n      - run: node .github/agent/gate.mjs`),
  'comment trigger that holds nothing': wf(comment, run('echo hi')),
  'event text through env': wf(push, `      - run: echo "$T"\n        env:\n          T: ${E('github.head_ref')}\n          B: ${E('github.event.issue.body')}`),
  'guarded merge': wf(push, '      - run: |\n          gh pr merge "$N" \\\n            --squash --match-head-commit "$S"'),
  'merge API with sha': wf(push, run('gh api -X PUT "repos/o/r/pulls/$N/merge" -f sha="$S"')),
  'workflow_run from this repository': wf(onRun, run('./deploy'), { job: "    if: github.event.workflow_run.head_repository.full_name == github.repository && github.event.workflow_run.event == 'push'\n" }),
  'trusted expressions in run': wf(push, run(`echo ${E('github.sha')} ${E('github.run_id')}`)),
};
for (const [name, text] of Object.entries(safe)) test(`passes: ${name}`, () => {
  const r = audit(text);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
test('the shipped workflows pass, an empty directory is an error', () => {
  assert.equal(spawnSync('bash', [script, fileURLToPath(new URL('../assets/workflows', import.meta.url))], { encoding: 'utf8' }).stdout, '');
  assert.equal(spawnSync('bash', [script, mkdtempSync(join(tmpdir(), 'audit-'))]).status, 2);
});
