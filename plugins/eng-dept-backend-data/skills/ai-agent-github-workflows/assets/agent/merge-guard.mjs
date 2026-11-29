#!/usr/bin/env node
// Refuse a merge unless a human approved the exact head commit and every required check passed on it.
// Env: GH_TOKEN GITHUB_REPOSITORY PR_NUMBER EXPECTED_SHA REQUIRED_CHECKS (newline or comma list) REQUIRED_CHECKS_APP_ID (default 15368, GitHub Actions) AGENT_MERGE_ENABLED AGENT_APP_LOGIN DEFAULT_BRANCH
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AGENT_BRANCH, SHA, makeApi } from './lib.mjs';

export async function problems({ api, env }) {
  const bad = [];
  if (env.AGENT_MERGE_ENABLED !== 'true') return ['merge kill switch is off'];
  const n = Number(env.PR_NUMBER);
  if (!Number.isSafeInteger(n) || n < 1) return ['bad pull request number'];
  const sha = env.EXPECTED_SHA ?? '';
  if (!SHA.test(sha)) return ['EXPECTED_SHA must be a full commit SHA'];
  const required = (env.REQUIRED_CHECKS ?? '').split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
  if (required.length === 0) return ['REQUIRED_CHECKS is empty'];

  // Any account or token with write access can post a commit status, and any app can name its check run "verify".
  // Only the app id ties a result to the CI that produced it.
  const appId = Number(env.REQUIRED_CHECKS_APP_ID || 15368);
  if (!Number.isSafeInteger(appId) || appId < 1) return ['REQUIRED_CHECKS_APP_ID must be an app id'];

  const pr = await api.get(`/pulls/${n}`);
  if (pr.state !== 'open' || pr.draft !== false) bad.push('not open and ready');
  if (pr.head?.sha !== sha) bad.push('head moved since approval was requested');
  if (!pr.head?.repo || pr.head.repo.id !== pr.base?.repo?.id) bad.push('fork');
  if (pr.base?.ref !== env.DEFAULT_BRANCH) bad.push('wrong base branch');
  if (!AGENT_BRANCH.test(pr.head?.ref ?? '')) bad.push('not an agent branch');
  if (!env.AGENT_APP_LOGIN || pr.user?.login !== env.AGENT_APP_LOGIN || pr.user?.type !== 'Bot') bad.push('not opened by the agent app');
  if (pr.mergeable !== true) bad.push(`mergeable is ${pr.mergeable}`);
  if (!pr.labels?.some((l) => l.name === 'agent:merge')) bad.push('missing agent:merge label');

  // Who pushed commits: nobody may approve their own commit.
  const commits = await api.all(`/pulls/${n}/commits`);
  if (commits.at(-1)?.sha !== sha) bad.push('last commit is not the expected head');
  const authors = new Set(commits.flatMap((c) => [c.author?.id, c.committer?.id]).filter(Boolean));

  // Latest decisive review per person; a comment does not cancel an approval.
  const latest = new Map();
  for (const r of await api.all(`/pulls/${n}/reviews`))
    if (r.user && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state)) latest.set(r.user.id, r);
  let approvals = 0;
  for (const r of latest.values()) {
    if (r.state === 'DISMISSED') continue;
    if (!(await api.trusted(r.user))) continue;
    if (r.state === 'CHANGES_REQUESTED') bad.push('changes requested');
    else if (r.commit_id === sha && !authors.has(r.user.id)) approvals++;
  }
  if (approvals < 1) bad.push('no human approval on this exact commit');

  // Check runs and legacy commit statuses are separate APIs; both are paginated. A status can block, never satisfy.
  const runs = await api.all(`/commits/${sha}/check-runs?filter=latest`, (x) => x.check_runs);
  const statuses = await api.all(`/commits/${sha}/status`, (x) => x.statuses);
  const good = (r) => r.status === 'completed' && r.conclusion === 'success';
  for (const name of required) {
    const named = runs.filter((r) => r.name === name);
    if (!named.some((r) => r.app?.id === appId)) bad.push(`missing check from app ${appId}: ${name}`);
    else if (!named.every((r) => good(r) && r.app?.id === appId)) bad.push(`check not successful: ${name}`);
  }
  for (const r of runs) if (!(r.status === 'completed' && ['success', 'neutral', 'skipped'].includes(r.conclusion))) bad.push(`check not successful: ${r.name}`);
  for (const s of statuses) if (s.state !== 'success') bad.push(`status not successful: ${s.context}`);
  return [...new Set(bad)];
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const env = process.env;
  const bad = await problems({ api: makeApi({ token: env.GH_TOKEN, repo: env.GITHUB_REPOSITORY, base: env.GITHUB_API_URL }), env });
  if (bad.length) { console.error(`merge refused:\n${bad.join('\n')}`); process.exit(1); }
  console.log('merge allowed');
}
