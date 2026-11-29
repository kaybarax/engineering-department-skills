#!/usr/bin/env node
// Provider side: replays every pact against a running provider.
// Usage: node verify-pacts.mjs --pacts DIR --provider NAME --url http://127.0.0.1:PORT --states FILE
// Fails when there are no pacts, no interactions, or a provider state without a handler
// (the Pact verifier alone only warns about that).
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const opt = {};
for (let i = 2; i < process.argv.length; i += 2) opt[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const fail = (m) => { console.error(`FAIL: ${m}`); process.exit(1); };
for (const k of ['pacts', 'provider', 'url', 'states']) if (!opt[k]) { console.error('usage: verify-pacts.mjs --pacts DIR --provider NAME --url URL --states FILE'); process.exit(2); }
const { hostname } = new URL(opt.url);
if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) fail(`state handlers change data; refusing provider host ${hostname}`);
if (!['local', 'test'].includes(process.env.APP_ENV ?? '')) fail('APP_ENV must be local or test');
if (!existsSync(opt.pacts)) fail(`no directory ${opt.pacts}`);

const { stateHandlers } = await import(pathToFileURL(path.resolve(opt.states)).href);
const files = [];
const missing = new Set();
let interactions = 0;
for (const f of readdirSync(opt.pacts).filter((x) => x.endsWith('.json'))) {
  const pact = JSON.parse(readFileSync(path.join(opt.pacts, f), 'utf8'));
  if (pact.provider?.name !== opt.provider) continue;
  files.push(path.resolve(opt.pacts, f));
  for (const it of [...(pact.interactions ?? []), ...(pact.messages ?? [])]) {
    interactions += 1;
    const states = it.providerStates?.map((s) => s.name) ?? (it.providerState ? [it.providerState] : []);
    for (const s of states) if (typeof stateHandlers?.[s] !== 'function' && !stateHandlers?.[s]?.setup) missing.add(s);
  }
}
if (files.length === 0) fail(`no pact for provider "${opt.provider}" in ${opt.pacts}`);
if (interactions === 0) fail('pacts contain no interactions');
if (missing.size) fail(`no state handler for: ${[...missing].join(' | ')}`);

// A handler that throws does not fail the verifier by itself, so errors are collected here.
const handlerErrors = [];
const guard = (name, fn) => fn && (async (...args) => {
  try { return await fn(...args); } catch (e) { handlerErrors.push(`${name}: ${e.message}`); throw e; }
});
const wrapped = Object.fromEntries(Object.entries(stateHandlers).map(([name, h]) => [name,
  typeof h === 'function' ? guard(name, h) : { setup: guard(name, h.setup), teardown: guard(name, h.teardown) }]));

const { Verifier } = createRequire(path.resolve('package.json'))('@pact-foundation/pact');
try {
  await new Verifier({ provider: opt.provider, providerBaseUrl: opt.url, pactUrls: files, stateHandlers: wrapped, logLevel: 'warn' }).verifyProvider();
} catch (e) {
  fail(`provider does not meet the contract: ${e.message}`);
}
if (handlerErrors.length) fail(`provider state failed: ${handlerErrors.join(' | ')}`);
console.log(`OK: ${opt.provider} meets ${files.length} pact(s), ${interactions} interaction(s)`);
process.exit(0);
