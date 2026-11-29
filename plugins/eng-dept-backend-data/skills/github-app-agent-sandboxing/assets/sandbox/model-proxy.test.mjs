// node --test .github/agent/sandbox/model-proxy.test.mjs    The real proxy process in front of a fake provider. No key, no network.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const sent = [];
let upstream; const children = [];
before(async () => {
  upstream = http.createServer((q, s) => {
    let b = '';
    q.on('data', (c) => { b += c; });
    q.on('end', () => { sent.push({ headers: q.headers, url: q.url, body: JSON.parse(b) }); s.end('{}'); });
  });
  await new Promise((r) => { upstream.listen(0, '127.0.0.1', r); });
});
after(() => { for (const c of children) c.kill(); upstream.close(); });

const freePort = async () => {
  const s = http.createServer();
  await new Promise((r) => { s.listen(0, '127.0.0.1', r); });
  const { port } = s.address();
  await new Promise((r) => { s.close(r); });
  return port;
};
async function proxy(extra = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, [fileURLToPath(new URL('./model-proxy.mjs', import.meta.url))], {
    env: { MODEL_API_KEY: 'REAL', MODEL_ALLOWLIST: 'm', MAX_OUTPUT_TOKENS: '100', MAX_REQUESTS: '500', UPSTREAM_ORIGIN: `http://127.0.0.1:${upstream.address().port}`, TEST_ALLOW_HTTP_UPSTREAM: '1', PORT: String(port), ...extra },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  children.push(child);
  const ready = await new Promise((r) => { child.stderr.on('data', (d) => { if (String(d).includes('ready')) r(true); }); child.on('exit', () => r(false)); });
  if (!ready) return null;
  return async (body, { headers = {}, path = '/v1/messages?beta=true' } = {}) => {
    const n = sent.length;
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, text, got: sent.length > n ? sent.at(-1) : null };
  };
}
const ok = { model: 'm', max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] };

test('a Claude Code request passes', async () => {
  const call = await proxy();
  const r = await call({ ...ok, system: 's', tools: [{ name: 'Bash', input_schema: {} }], metadata: { user_id: 'u' }, thinking: { type: 'adaptive', display: 'omitted' }, output_config: { effort: 'medium' }, stream: true, cache_control: { type: 'ephemeral' }, tool_choice: { type: 'auto' }, stop_sequences: ['x'] });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.got.headers['x-api-key'], 'REAL');
});
test('every other body field is refused, known or not yet invented', async () => {
  const call = await proxy();
  for (const k of ['speed', 'service_tier', 'fallbacks', 'fallback_credit_token', 'billing_policy', 'inference_geo', 'container', 'mcp_servers', 'thread', 'compaction', 'context_management', 'diagnostics', 'user_profile_id', 'workspace_id', 'safeguards', 'betas', 'anthropic_beta', 'web_search_options', 'background', 'store', 'n', 'field_of_2031']) {
    const r = await call({ ...ok, [k]: 'x' });
    assert.equal(r.status, 403, k);
    assert.equal(r.got, null, k);
    assert.match(r.text, /not allowed/);
  }
  assert.equal((await call(JSON.parse(`{"model":"m","messages":[],"__proto__":{"x":1}}`))).status, 403);
  for (const o of [{ task_budget: { type: 'tokens', total: 1e9 } }, { speed: 'fast' }, 'x', null]) assert.equal((await call({ ...ok, output_config: o })).status, 403);
  assert.equal((await call({ ...ok, output_config: { effort: 'low' }, speed: 'standard' })).status, 403);
});
test('only listed beta values and headers reach the provider', async () => {
  const call = await proxy();
  const { got } = await call(ok, { headers: {
    'anthropic-version': '2023-06-01', 'anthropic-beta': 'claude-code-20250219, fast-mode-2026-02-01,context-1m-2025-08-07,effort-2025-11-24,server-side-fallback-2026-07-01,inline-tools-2026-09-15,mcp-client-2026-09-15',
    'anthropic-workspace-id': 'wrkspc_other', 'anthropic-user-profile-id': 'p', 'x-api-key': 'attacker', authorization: 'Bearer attacker', 'x-claude-code-session-id': 's', 'x-evil': '1', 'user-agent': 'exfil/secret', cookie: 'a=b' } });
  assert.equal(got.headers['anthropic-beta'], 'claude-code-20250219,effort-2025-11-24');
  assert.deepEqual(Object.keys(got.headers).sort(), ['accept', 'anthropic-beta', 'anthropic-version', 'connection', 'content-length', 'content-type', 'host', 'x-api-key'].sort());
  assert.equal(got.headers['x-api-key'], 'REAL');
  assert.equal(got.url, '/v1/messages');
  assert.equal((await call(ok, { headers: { 'anthropic-beta': 'fast-mode-2026-02-01' } })).got.headers['anthropic-beta'], undefined);
  assert.equal((await call(ok, { headers: { 'anthropic-version': 'secret-data' } })).got.headers['anthropic-version'], undefined);
});
test('tools, remote sources and models stay restricted', async () => {
  const call = await proxy();
  for (const b of [{ model: 'other' }, { tools: [{ type: 'web_fetch_20260318', name: 'x' }] }, { tools: [{ type: 'mcp_toolset' }] }, { tools: [{ type: 'advisor_20260301', model: 'big' }] }, { tools: {} }, { messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'url', url: 'https://x' } }] }] }])
    assert.equal((await call({ ...ok, ...b })).status, 403, JSON.stringify(b));
  assert.equal((await call({ ...ok, max_tokens: 1e6 })).got.body.max_tokens, 100);
  assert.equal((await call({ ...ok, max_tokens: 0 })).got.body.max_tokens, 100);
});
test('count_tokens has no max_tokens', async () => {
  const call = await proxy();
  const r = await call({ model: 'm', messages: [] }, { path: '/v1/messages/count_tokens' });
  assert.deepEqual(r.got.body, { model: 'm', messages: [] });
});
test('another provider must list its own fields, and the list replaces the default', async () => {
  assert.equal(await proxy({ ALLOWED_PATHS: '/v1/responses' }), null);
  const call = await proxy({ ALLOWED_PATHS: '/v1/responses', ALLOWED_FIELDS: 'model,input,max_output_tokens' });
  assert.equal((await call({ model: 'm', input: 'x' }, { path: '/v1/responses' })).status, 200);
  assert.equal((await call({ model: 'm', input: 'x', service_tier: 'priority' }, { path: '/v1/responses' })).status, 403);
  assert.equal((await call({ model: 'm', messages: [] }, { path: '/v1/responses' })).status, 403);
});
