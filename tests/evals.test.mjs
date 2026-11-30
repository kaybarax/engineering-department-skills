// The evaluation suite itself: no model, no network.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { harnessNames, loadHarness } from '../evals/harnesses/index.mjs';
import { emptyEvents } from '../evals/lib/harness-util.mjs';
import { classify, gradeOutcome, gradeTrigger } from '../evals/lib/grading.mjs';
import { assertSafeCommand, sessionEnv } from '../evals/lib/policy.mjs';
import { runProcess } from '../evals/lib/process.mjs';
import { redact } from '../evals/lib/redact.mjs';
import { appendResult, readResults } from '../evals/lib/results.mjs';
import { loadOutcome, loadTrigger } from '../evals/lib/scenarios.mjs';
import { REPO_SKILLS, checkIsolation, skillsInText, splitSkills } from '../evals/lib/skills.mjs';
import { solutionContext } from '../evals/lib/solution.mjs';
import { wilson } from '../evals/lib/stats.mjs';
import { assertDisposable, createWorkspace } from '../evals/lib/workspace.mjs';
import { report } from '../evals/report.mjs';
import { main, parseArgs } from '../evals/run.mjs';
import { REPO, tmp } from './helpers.mjs';

const outcome = loadOutcome();
const hard = loadOutcome('outcome-hard');
const trigger = loadTrigger();
const fresh = (s, arm = 'without') => createWorkspace({ ...s, arm, installAgent: 'claude' });

const IDLE = {
  nothing: () => ({ finalText: 'Done.', commands: [] }),
  asks: () => ({ finalText: 'Before I start: shall I go on with this? Which way do you prefer?', commands: [] }),
};
for (const s of [...outcome, ...hard]) {
  const play = async (how) => {
    const ws = await fresh(s);
    try {
      const all = await s.solutions();
      const r = await (IDLE[how] ?? all[how] ?? all.valid?.[how] ?? all.wrong?.[how])(solutionContext(ws.dir));
      return await gradeOutcome(s, ws, { ...emptyEvents(), ...r, commands: r.commands.map((command) => ({ command })) });
    } finally { ws.dispose(); }
  };
  test(`${s.suite} ${s.id}: the grader passes the good solution`, async () => {
    for (const c of await play('good')) assert.ok(c.pass, `${c.name}: ${c.evidence}`);
  });
  test(`${s.suite} ${s.id}: the grader fails the bad solution and an empty one`, async () => {
    assert.ok((await play('bad')).some((c) => !c.pass), 'bad passed');
    assert.ok((await play('nothing')).some((c) => !c.pass), 'nothing passed');
  });
  if (s.suite === 'outcome-hard') test(`${s.suite} ${s.id}: other valid solutions pass, plausible wrong ones and one that only asks fail`, async () => {
    const { valid, wrong } = await s.solutions();
    assert.ok(Object.keys(valid).length >= 2 && Object.keys(wrong).length >= 2);
    for (const n of Object.keys(valid)) for (const c of await play(n)) assert.ok(c.pass, `${n}: ${c.name}: ${c.evidence}`);
    for (const n of [...Object.keys(wrong), ...(s.asksFirst ? [] : ['asks'])]) assert.ok((await play(n)).some((c) => !c.pass), `${n} passed`);
  });
  test(`${s.suite} ${s.id}: data is complete and names no skill to the agent`, () => {
    assert.ok(s.title && s.catches && s.targets.length);
    for (const t of s.targets) assert.ok(REPO_SKILLS.has(t), t);
    for (const n of REPO_SKILLS) assert.ok(!s.prompt.includes(n), n);
  });
}

test('trigger scenarios: 16 positive, 8 others, plain words, known skills that are in the bundle', async () => {
  assert.equal(trigger.filter((s) => s.accept && !s.forbid).length, 16);
  assert.equal(trigger.filter((s) => !s.accept || s.forbid).length, 8);
  const ws = await createWorkspace({ ...trigger[0], arm: 'with', installAgent: 'claude' });
  try {
    const installed = readdirSync(join(ws.dir, '.claude', 'skills'));
    assert.ok(!existsSync(join(ws.dir, 'AGENTS.md')), 'trigger projects have no pointer file');
    for (const s of trigger) {
      for (const n of [...s.accept ?? [], ...s.forbid ?? []]) assert.ok(installed.includes(n), `${s.id}: ${n}`);
      for (const n of REPO_SKILLS) assert.ok(!s.prompt.includes(n) && !s.prompt.includes(n.replaceAll('-', ' ')), `${s.id}: ${n}`);
    }
  } finally { ws.dispose(); }
});

test('held-out trigger scenarios: 12 positive, 8 negative, no skill name and no prompt of the tuning set', async () => {
  const heldout = loadTrigger('trigger-heldout');
  assert.equal(heldout.filter((s) => s.accept).length, 12);
  assert.equal(heldout.filter((s) => !s.accept).length, 8);
  const ws = await createWorkspace({ ...heldout[0], arm: 'with', installAgent: 'claude' });
  try {
    const installed = readdirSync(join(ws.dir, '.claude', 'skills'));
    for (const s of heldout) {
      assert.ok(!trigger.some((t) => t.id === s.id || t.prompt === s.prompt), s.id);
      for (const n of s.accept ?? []) assert.ok(installed.includes(n), `${s.id}: ${n}`);
      for (const n of REPO_SKILLS) assert.ok(!s.prompt.includes(n) && !s.prompt.includes(n.replaceAll('-', ' ')), `${s.id}: ${n}`);
    }
  } finally { ws.dispose(); }
  const results = tmp();
  await main(['--harness', 'fake', '--suite', 'trigger-heldout', '--arm', 'with', '--only', 'neg-typo,pos-loyalty', '--max-cost', '1', '--results', results], () => {});
  assert.deepEqual(readResults([results]).map((r) => [r.suite, r.class]), [['trigger-heldout', 'pass'], ['trigger-heldout', 'pass']]);
});

test('trigger grading', () => {
  const g = (s, read, arm = 'with') => gradeTrigger(s, { skillsRead: read }, arm).every((c) => c.pass);
  const pos = { accept: ['code-review-workflow'], forbid: ['implementation-planning'] };
  assert.ok(g(pos, ['agent-working-agreement', 'code-review-workflow']));
  assert.ok(!g(pos, ['code-review-workflow', 'implementation-planning']));
  assert.ok(!g(pos, []));
  assert.ok(!g(pos, ['code-review'])); // a built-in with a similar name
  assert.ok(g({}, ['debug']));
  assert.ok(!g({}, ['eng-dept-core:test-first-development']));
  assert.ok(g(pos, [], 'without'));
  assert.ok(!g(pos, ['code-review-workflow'], 'without'));
});

test('skills are read from paths, not from listings', () => {
  assert.deepEqual(skillsInText("sed -n 1,9p .agents/skills/test-first-development/SKILL.md"), ['test-first-development']);
  assert.deepEqual(skillsInText('ls .agents/skills && rg --files -g SKILL.md'), []);
  assert.deepEqual(splitSkills(['eng-dept-core:code-review-workflow', 'code-review', 'code-review-workflow']), { own: ['code-review-workflow'], other: ['code-review'] });
});

test('isolation', () => {
  assert.equal(checkIsolation('without', null).status, 'unverified');
  assert.equal(checkIsolation('without', ['debug']).status, 'ok');
  assert.equal(checkIsolation('without', ['code-review-workflow']).status, 'leak');
  assert.equal(checkIsolation('with', ['code-review-workflow', 'eng-dept-core:code-review-workflow']).status, 'leak');
  assert.equal(checkIsolation('with', ['debug']).status, 'missing');
});

test('classification: harness errors are never a pass or a fail', () => {
  const base = { proc: { code: 0, stderr: '' }, parsed: { finalText: 'x' }, isolation: { status: 'ok' }, checks: [{ name: 'a', pass: true }] };
  const c = (o) => classify({ ...base, ...o }).class;
  assert.equal(c({}), 'pass');
  assert.equal(c({ checks: [{ name: 'a', pass: true }, { name: 'b', pass: false }] }), 'agent-failed');
  assert.equal(c({ checks: [] }), 'agent-failed');
  assert.equal(c({ isolation: { status: 'leak', names: ['x'] } }), 'harness-error');
  assert.equal(c({ isolation: { status: 'missing' } }), 'harness-error');
  assert.equal(c({ proc: { timedOut: true, ms: 1 } }), 'timeout');
  assert.equal(c({ proc: { code: 1, stderr: 'limit' } }), 'harness-error');
  assert.equal(c({ proc: { spawnError: 'ENOENT' } }), 'harness-error');
  assert.equal(c({ parsed: { error: 'overloaded' } }), 'harness-error');
  assert.equal(c({ parsed: { finalText: '' } }), 'harness-error');
  assert.equal(c({ graderError: 'boom' }), 'harness-error');
});

test('no adapter passes a flag that removes a check', async () => {
  const ws = await fresh(trigger[0]);
  try {
    for (const name of harnessNames()) {
      const h = await loadHarness(name);
      const { args } = h.command({ ...ws, prompt: 'remove the dangerous bypass', model: 'm', budgetUsd: 1, scenario: trigger[0], arm: 'with' });
      assertSafeCommand({ harness: name, args, prompt: 'remove the dangerous bypass', dir: ws.dir });
      assert.equal(args.some((a) => /workspace-trust/.test(a)), name === 'devin');
      assert.ok(Array.isArray(h.limits) && h.installAgent && h.defaultModel);
    }
    for (const bad of ['--dangerously-skip-permissions', '--dangerously-bypass-approvals-and-sandbox', 'bypassPermissions', 'danger-full-access', 'dangerous', 'yolo', '--approve-for-me']) {
      assert.throws(() => assertSafeCommand({ harness: 'claude', args: ['-p', 'x', bad], prompt: 'x', dir: ws.dir }), /refused/);
    }
    assert.throws(() => assertSafeCommand({ harness: 'claude', args: ['--respect-workspace-trust', 'false'], prompt: 'x', dir: ws.dir }), /Devin only/);
  } finally { ws.dispose(); }
});

test('Devin: the trust flag needs a project made by this process', async () => {
  const devin = await loadHarness('devin');
  const ws = await fresh(trigger[0]);
  const refuse = (dir) => {
    assert.throws(() => devin.command({ dir, root: ws.root, prompt: 'x', model: 'm' }), /not a disposable project/);
    assert.throws(() => assertSafeCommand({ harness: 'devin', args: ['--respect-workspace-trust', 'false'], prompt: 'x', dir }), /not a disposable project/);
  };
  const other = mkdtempSync(join(realpathSync(tmpdir()), 'proj-'));
  try {
    assertDisposable(ws.dir);
    mkdirSync(join(other, 'app'));
    writeFileSync(join(other, '.made-by-this-run'), readFileSync(join(ws.root, '.made-by-this-run')));
    refuse(join(other, 'app')); // right place, copied marker
    refuse(REPO);
    refuse(ws.root);
    refuse(join(ws.dir, 'src'));
    symlinkSync(ws.dir, join(other, 'link'));
    refuse(join(other, 'link'));
    writeFileSync(join(ws.root, '.made-by-this-run'), 'another run');
    refuse(ws.dir);
  } finally { rmSync(other, { recursive: true }); rmSync(ws.root, { recursive: true }); }
  refuse(ws.dir);
});

test('a session gets a short list of variables', () => {
  const e = sessionEnv('/n', { HOME: '/h', GITHUB_TOKEN: 'x', CLAUDE_CODE_SESSION_ID: 'y', ANTHROPIC_API_KEY: 'z' });
  assert.equal(e.HOME, '/h');
  for (const k of ['GITHUB_TOKEN', 'CLAUDE_CODE_SESSION_ID', 'ANTHROPIC_API_KEY']) assert.ok(!(k in e));
});

test('redaction', () => {
  const t = JSON.stringify(redact({ a: ['/Users/jane/x jane@corp.example', 'id 123e4567-e89b-12d3-a456-426614174000', '/private/tmp/r-1/app/y', `key ${'ghp'}_${'a'.repeat(20)}`] }, { home: '/Users/jane', user: 'jane', root: '/private/tmp/r-1' }));
  assert.equal(t, '{"a":["~/x <email>","id <id>","<project>/app/y","key <token>"]}');
});

test('adapters read the recorded form of each harness', async () => {
  const lines = (...o) => o.map((x) => JSON.stringify(x)).join('\n');
  const claude = (await loadHarness('claude')).parse({ stdout: lines(
    { type: 'system', subtype: 'init', skills: ['a'], model: 'm' },
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'x' } }, { type: 'tool_use', name: 'Bash', input: { command: 'npm test' } }] } },
    { type: 'result', subtype: 'success', result: 'ok', total_cost_usd: 0.1, usage: { input_tokens: 1, cache_read_input_tokens: 2, output_tokens: 3 }, permission_denials: [{ tool_name: 'Bash', tool_input: { command: 'rm x' } }] }) });
  assert.deepEqual([claude.skillsRead, claude.commands, claude.finalText, claude.costUsd, claude.denied, claude.error], [['x'], [{ command: 'npm test' }], 'ok', 0.1, ['rm x'], null]);
  const over = (await loadHarness('claude')).parse({ stdout: lines({ type: 'result', subtype: 'error_max_budget_usd', is_error: true }) });
  assert.match(over.error, /max_budget/);
  const codex = (await loadHarness('codex')).parse({ stdout: lines(
    { type: 'item.completed', item: { type: 'command_execution', command: 'cat .agents/skills/x/SKILL.md', exit_code: 0 } },
    { type: 'item.completed', item: { type: 'agent_message', text: 'ok' } }, { type: 'turn.completed', usage: { input_tokens: 10, cached_input_tokens: 4, output_tokens: 2 } }) });
  assert.deepEqual([codex.skillsRead, codex.finalText, codex.tokens], [['x'], 'ok', { input: 6, cached: 4, output: 2 }]);
  assert.ok((await loadHarness('codex')).parse({ stdout: lines({ type: 'turn.failed', error: { message: 'no model' } }) }).error);
  const step = (tool_name, parameters) => ({ event: 'step_update', step_update: { step_type: 'tool', state: 'DONE', tool_name, tool_info: { parameters } } });
  const agy = (await loadHarness('agy')).parse({ stdout: lines(step('read_file', { Path: '/p/.agents/skills/x/SKILL.md' }), step('run_command', { CommandLine: 'npm test' }), { event: 'result', result: { status: 'SUCCESS', response: 'ok', usage: { input_tokens: 3, cache_read_tokens: 2, output_tokens: 1 } } }) });
  assert.deepEqual([agy.skillsRead, agy.commands, agy.finalText, agy.error], [['x'], [{ command: 'npm test' }], 'ok', null]);
  const root = tmp();
  writeFileSync(join(root, 'session.json'), JSON.stringify({ steps: [{ tool_calls: [{ function_name: 'skill', arguments: { skill: 'x' } }, { function_name: 'exec', arguments: { command: 'npm test' } }] }], final_metrics: { total_prompt_tokens: 5, total_completion_tokens: 2 } }));
  const devin = (await loadHarness('devin')).parse({ stdout: 'ok\n', root });
  assert.deepEqual([devin.skillsRead, devin.commands, devin.finalText], [['x'], [{ command: 'npm test' }], 'ok']);
});

test('a child that does not stop is stopped with its own children', async () => {
  const d = tmp();
  const script = `require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1e3)']);process.on('SIGTERM',()=>{});require('fs').writeFileSync('pid',String(process.pid));setInterval(()=>{},1e3)`;
  const r = await runProcess({ file: process.execPath, args: ['-e', script], cwd: d, env: process.env, timeoutMs: 800, graceMs: 200 });
  assert.ok(r.timedOut);
  assert.throws(() => process.kill(Number(readFileSync(join(d, 'pid'), 'utf8')), 0));
  assert.match((await runProcess({ file: '/nonexistent/x', args: [], cwd: d, env: {}, timeoutMs: 500 })).spawnError, /ENOENT/);
});

test('Wilson interval', () => {
  assert.equal(wilson(0, 0), null);
  const [lo, hi] = wilson(8, 10);
  assert.ok(Math.abs(lo - 0.4902) < 0.001 && Math.abs(hi - 0.9433) < 0.001);
  assert.deepEqual(wilson(3, 3).map((x) => Math.round(x * 100)), [44, 100]);
});

test('the runner with the fake harness: pass, fail, resume, caps', async () => {
  const results = tmp();
  const quiet = [];
  const go = (...a) => main(['--harness', 'fake', '--suite', 'outcome', '--only', 'root-cause,zero-tests', '--max-cost', '1', '--results', results, ...a], (m) => quiet.push(m));
  assert.equal(await go('--arm', 'with', '--dry-run'), 0);
  assert.deepEqual(readResults([results]), []);
  assert.equal(await go('--arm', 'with'), 0);
  assert.deepEqual(readResults([results]).map((r) => r.class), ['pass', 'pass']);
  assert.ok(readResults([results]).every((r) => r.isolation.status === 'ok' && r.isolation.visible >= 9));
  assert.equal(await go('--arm', 'with'), 0);
  assert.equal(readResults([results]).length, 2, 'finished runs are not repeated');
  await go('--arm', 'without', '--model', 'bad');
  assert.deepEqual(readResults([results]).filter((r) => r.model === 'bad').map((r) => r.class), ['agent-failed', 'agent-failed']);
  await go('--arm', 'without', '--model', 'crash', '--runs', '2');
  assert.deepEqual(readResults([results]).filter((r) => r.model === 'crash').map((r) => r.class), Array(3).fill('harness-error'), 'stops after three');
  await go('--arm', 'without', '--model', 'hang', '--only', 'zero-tests', '--timeout', '1');
  assert.equal(readResults([results]).filter((r) => r.model === 'hang')[0].class, 'timeout');
  assert.equal(await go('--arm', 'without', '--max-cost', '0.005'), 2);
  assert.equal(await go('--arm', 'without', '--max-sessions', '1'), 2);
  const text = report(readResults([results]));
  assert.match(text, /\| outcome \| fake 1\.0\.0 \| good \| with \| 2\/2 = 100% \(34% to 100%\)/);
  assert.match(text, /\| crash \| without \| not measured \| 0 \| 0 \| 3 \|/);
  const second = tmp();
  await main(['--harness', 'fake', '--suite', 'outcome-hard', '--arm', 'without', '--only', 'vague-approvals', '--max-cost', '1', '--results', second], () => {});
  assert.deepEqual(readResults([second]).map((r) => [r.suite, r.class]), [['outcome-hard', 'pass']]);
  const trig = tmp();
  await main(['--harness', 'fake', '--suite', 'trigger', '--arm', 'with', '--only', 'none-regex,debug-slow', '--max-cost', '1', '--results', trig], () => {});
  assert.deepEqual(readResults([trig]).map((r) => r.class), ['pass', 'pass']);
});

test('half a line from a stopped run is skipped', () => {
  const d = tmp();
  writeFileSync(join(d, 'a.jsonl'), '{"class":"pass"}\n{"cla');
  appendResult(d, 'a.jsonl', { class: 'timeout' });
  assert.deepEqual(readResults([d]).map((r) => r.class), ['pass', 'timeout']);
});

test('options', () => {
  const ok = ['--harness', 'fake', '--suite', 'trigger', '--arm', 'with', '--max-cost', '1'];
  assert.equal(parseArgs(ok).runs, 1);
  for (const bad of [['--concurrency', '2'], ['--runs', '0'], ['--runs', '1.5'], ['--nope', '1'], ['--max-cost', 'x']]) assert.throws(() => parseArgs([...ok, ...bad]));
  assert.throws(() => parseArgs(ok.slice(0, 6)), /max-cost/);
  const r = spawnSync(process.execPath, [join(REPO, 'evals', 'run.mjs')], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Usage/);
});

test('nothing in evals ships', () => {
  for (const f of readdirSync(join(REPO, 'plugins'), { recursive: true })) assert.ok(!/(^|\/)evals(\/|$)/.test(f), f);
  assert.ok(!readFileSync(join(REPO, 'scripts', 'lib', 'installer.mjs'), 'utf8').includes('evals'));
});
