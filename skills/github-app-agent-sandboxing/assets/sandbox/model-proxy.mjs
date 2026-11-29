// Model egress proxy. The only thing the sandbox can reach.
// - holds the model key, so the agent never sees it
// - caps requests, bytes and output tokens (the hard cost limit)
// - refuses provider-side tools and URL fetches, which would be an exfiltration path
// Env: MODEL_API_KEY, MODEL_ALLOWLIST (comma list), MAX_REQUESTS, MAX_TOTAL_BYTES, MAX_OUTPUT_TOKENS,
//      UPSTREAM_ORIGIN, AUTH_HEADER (x-api-key | authorization), ALLOWED_PATHS, ALLOWED_FIELDS, ALLOWED_BETAS, PORT
// Body fields, beta values and headers are allowlists: the provider adds fields that cost more, move data or fetch
// (speed, service_tier, fallbacks, inference_geo, container, thread, ...), and a list of forbidden ones is always late.
import http from 'node:http';
import https from 'node:https';

const env = process.env;
const int = (name, fallback) => {
  const n = Number(env[name] ?? fallback);
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error(`${name} must be a positive integer`);
  return n;
};
const KEY = env.MODEL_API_KEY;
if (!KEY) throw new Error('MODEL_API_KEY is required');
const MODELS = (env.MODEL_ALLOWLIST ?? '').split(',').map((s) => s.trim()).filter(Boolean);
if (MODELS.length === 0) throw new Error('MODEL_ALLOWLIST is required');
const UPSTREAM = new URL(env.UPSTREAM_ORIGIN ?? 'https://api.anthropic.com');
if (UPSTREAM.protocol !== 'https:' && env.TEST_ALLOW_HTTP_UPSTREAM !== '1') throw new Error('UPSTREAM_ORIGIN must be https');
const AUTH_HEADER = (env.AUTH_HEADER ?? 'x-api-key').toLowerCase();
if (!['x-api-key', 'authorization'].includes(AUTH_HEADER)) throw new Error('AUTH_HEADER must be x-api-key or authorization');
const list = (v) => v.split(',').map((x) => x.trim()).filter(Boolean);
const MESSAGES_PATHS = ['/v1/messages', '/v1/messages/count_tokens'];
const PATHS = new Set(list(env.ALLOWED_PATHS || MESSAGES_PATHS.join()));
// Messages API fields needed by an agent loop (checked 2026-11-29: platform.claude.com/docs/en/api/messages/create).
const FIELDS = new Set(list(env.ALLOWED_FIELDS || 'model,max_tokens,messages,system,tools,tool_choice,thinking,stream,stop_sequences,temperature,top_p,top_k,metadata,cache_control,output_config'));
if (!env.ALLOWED_FIELDS && [...PATHS].some((p) => !MESSAGES_PATHS.includes(p))) throw new Error('ALLOWED_PATHS names another API: set ALLOWED_FIELDS too');
const OUTPUT_CONFIG = new Set(['effort', 'format']); // task_budget is advisory and needs a beta
const LIMITS = ['max_tokens', 'max_completion_tokens', 'max_output_tokens'].filter((k) => FIELDS.has(k));
if (LIMITS.length === 0) throw new Error('ALLOWED_FIELDS must contain an output token limit');
// What the pinned agent CLI sends with CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1. Others are dropped: fast mode, 1M context,
// server-side fallback, MCP and inline tools are all switched on by beta values.
const BETAS = new Set(list(env.ALLOWED_BETAS ?? 'claude-code-20250219,interleaved-thinking-2025-05-14,effort-2025-11-24'));
const MAX_REQUESTS = int('MAX_REQUESTS', 100);
const MAX_TOTAL_BYTES = int('MAX_TOTAL_BYTES', 20_000_000);
const MAX_OUTPUT_TOKENS = int('MAX_OUTPUT_TOKENS', 16_000);
const LOCAL_TOOL = /^(custom|function|(bash|text_editor|memory)_\d+)$/;

export function violation(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return 'body must be an object';
  if (!MODELS.includes(body.model)) return 'model not allowed';
  for (const k of Object.keys(body)) if (!FIELDS.has(k)) return `field not allowed: ${k.slice(0, 64)}`;
  if ('output_config' in body) {
    const o = body.output_config;
    if (o === null || typeof o !== 'object' || Array.isArray(o)) return 'output_config must be an object';
    for (const k of Object.keys(o)) if (!OUTPUT_CONFIG.has(k)) return `field not allowed: output_config.${k.slice(0, 64)}`;
  }
  if (body.tools !== undefined) {
    if (!Array.isArray(body.tools)) return 'tools must be an array';
    for (const t of body.tools) if (t?.type !== undefined && !LOCAL_TOOL.test(String(t.type))) return `tool type not allowed`;
  }
  const stack = [body.messages, body.system, body.input];
  while (stack.length) {
    const v = stack.pop();
    if (v === null || typeof v !== 'object') continue;
    if (!Array.isArray(v)) {
      if (v.type === 'url' || v.type === 'file') return 'remote source not allowed';
      if ('image_url' in v || 'file_url' in v || 'file_id' in v) return 'remote source not allowed';
    }
    stack.push(...Object.values(v));
  }
  for (const k of LIMITS)
    if (k in body && !(Number.isInteger(body[k]) && body[k] > 0 && body[k] <= MAX_OUTPUT_TOKENS)) body[k] = MAX_OUTPUT_TOKENS;
  if (!LIMITS.some((k) => k in body)) body[LIMITS[0]] = MAX_OUTPUT_TOKENS;
  return null;
}

// Built here, never copied: a header is also a way to choose a workspace, a price or a data region.
function upstreamHeaders(req) {
  const out = { 'content-type': 'application/json', accept: req.headers.accept === 'text/event-stream' ? 'text/event-stream' : 'application/json' };
  if (/^\d{4}-\d{2}-\d{2}$/.test(req.headers['anthropic-version'] ?? '')) out['anthropic-version'] = req.headers['anthropic-version'];
  const betas = list(String(req.headers['anthropic-beta'] ?? '')).filter((b) => BETAS.has(b));
  if (betas.length) out['anthropic-beta'] = betas.join(',');
  return { ...out, [AUTH_HEADER]: AUTH_HEADER === 'authorization' ? `Bearer ${KEY}` : KEY };
}

let requests = 0;
let bytes = 0;
const deny = (res, status, code) => {
  console.error(JSON.stringify({ denied: code, requests, bytes }));
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type: 'permission_error', message: code } }));
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://proxy');
  if (req.method !== 'POST' || !PATHS.has(url.pathname)) return deny(res, 403, 'path not allowed');
  if (++requests > MAX_REQUESTS) return deny(res, 403, 'request budget exhausted');
  const chunks = [];
  let stopped = false;
  req.on('data', (c) => {
    if (stopped) return;
    bytes += c.length;
    if (bytes > MAX_TOTAL_BYTES) { stopped = true; deny(res, 403, 'byte budget exhausted'); return; }
    chunks.push(c);
  });
  req.on('error', () => { stopped = true; });
  req.on('end', () => {
    if (stopped) return;
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return deny(res, 400, 'invalid JSON'); }
    const isCount = url.pathname.endsWith('/count_tokens');
    const why = violation(body);
    if (why) return deny(res, 403, why);
    if (isCount) delete body.max_tokens;
    const payload = Buffer.from(JSON.stringify(body)); // re-serialised: what was checked is what is sent
    const headers = { ...upstreamHeaders(req), 'content-length': payload.length };
    const client = UPSTREAM.protocol === 'https:' ? https : http;
    const up = client.request({ hostname: UPSTREAM.hostname, port: UPSTREAM.port || undefined, path: url.pathname, method: 'POST', headers, timeout: 600_000 }, (r) => {
      const out = {};
      for (const h of ['content-type', 'retry-after', 'request-id']) if (r.headers[h]) out[h] = r.headers[h];
      res.writeHead(r.statusCode ?? 502, out); // redirects are not followed
      r.pipe(res);
    });
    up.on('timeout', () => up.destroy(new Error('timeout')));
    up.on('error', () => { if (!res.headersSent) deny(res, 502, 'upstream error'); else res.destroy(); });
    up.end(payload);
  });
});
server.listen(int('PORT', 8080), '0.0.0.0', () => console.error('model-proxy ready'));
process.on('SIGTERM', () => { console.error(JSON.stringify({ requests, bytes })); process.exit(0); });
