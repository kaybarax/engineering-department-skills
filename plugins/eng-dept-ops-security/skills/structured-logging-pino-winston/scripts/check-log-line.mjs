#!/usr/bin/env node
// Reads log lines on stdin and checks each against the log line of engineering-contract. No dependencies.
// Never prints a line or a value: only the line number, the key and what is wrong.
// Values of environment variables with a secret name must not appear in a line either: run it with the service's variables.
// Not searched for: variables of the shell, paths, values below 8 characters and (named on stderr) one plain word. Use --forbid.
// usage: check-log-line.mjs [--service <name>] [--request-id <id>] [--forbid <text>]... [--min-lines <n>]
import { existsSync, realpathSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const LEVELS = ['debug', 'info', 'warn', 'error'];
const PLACEHOLDER = /^(\[(redacted|omitted|truncated|circular|unreadable|binary \d+ bytes)\]|\*+|redacted)?$/i;

// key-rules:start. The same text as in src/logging/redact.ts without types; the test compares them.
// A key is judged by its words: X-Api-Key, api_key, apiKey and APIKey are all "api key".
/** Found anywhere in a key, also in keys written without separators. */
const SECRET_STEM = /passwo|passwd|passphrase|passcode|secret|token|apikey|accesskey|authorization|authheader|basicauth|cookie|credential|sessionid|sessionkey|signature|mnemonic|seedphrase|connectionstring|connstr|bearer|otpcode|mfacode|verificationcode|codeverifier/;
/** Too short or too common to look for inside words: must be the last word, after CARRIER words are taken off. */
const SECRET_WORD = /^(?:(?:pg|db|my|sql|smtp|user|root|admin)?(?:pass|passw|pwd|pw)|auth|auth[nz]|creds?|pin|[th]?otp|mfa|sid|cvv|cvc|ssn|jwt|dsn|psk|sig|[cx]srf|sess|session|refresh|verifier)$/;
const CARRIER = /^(?:codes?|data|digest|hash|header|ids?|json|raw|string|text|values?)$/;
/** The key says something about a secret: passwordChangedAt, cookieConsent, tokenCount. */
const ABOUT = /^(?:age|at|consent|count|disabled|enabled|expiration|expired|expires|expiry|in|length|limit|name|policy|present|required|size|status|ttl|type|usage|used|valid|version)$/;
/** Every "... key" is a secret, except names of things that are not. */
const KEY = /.keys?$/;
const PLAIN_KEY = /(?:^s|cache|composite|duplicate|feature|foreign|group|hash|idempotency|index|lookup|missing|natural|object|order|partition|primary|public|range|routing|row|sort|translation|unique|unknown|^don|^hoc|^hot|^joc|^mon|^tur|^whis)keys?$/;
const SECRET_URL = /(?:amqp|database\w*|db|mongo|mongodb|mysql|postgres|postgresql|rabbitmq|redis)ur[il]$/;
/** Parts of a request or process. Too much to check field by field, so nothing of them is written. */
const WHOLE_PART = /^(?:raw|req|res|request|response)?(?:body|headers|trailers)$/;
const OBJECT_PART = /^(?:argv|config|cookies|env|processenv|req|request|res|response|socket)$/;

function wordsOf(key) {
  const spaced = key.normalize('NFKD').replace(/\p{M}/gu, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');
  return spaced.toLowerCase().split(/[^a-z]+/).filter((w) => w !== '' && !/^secretar(?:y|ies|iat)$/.test(w));
}

/** 'secret', 'part' or 'plain'. */
export function kindOf(key, value) {
  if (value === undefined || value === null || typeof value === 'boolean') return 'plain';
  if (key.length > 256) return 'secret';
  const words = wordsOf(key);
  const joined = words.join('');
  if (ABOUT.test(words.at(-1) ?? '')) return 'plain';
  while (words.length > 1 && CARRIER.test(words.at(-1) ?? '')) words.pop();
  const last = words.at(-1) ?? '';
  if (WHOLE_PART.test(last) || (typeof value === 'object' && OBJECT_PART.test(last))) return 'part';
  if (typeof value === 'number' && /tokens$/.test(joined)) return 'plain'; // a count: maxTokens
  if (SECRET_STEM.test(joined) || SECRET_WORD.test(last) || SECRET_URL.test(joined)) return 'secret';
  return KEY.test(joined) && !PLAIN_KEY.test(joined) ? 'secret' : 'plain';
}
// key-rules:end

/** Keys of the outermost object, with repeats: JSON.parse keeps only the last of two equal keys. */
export function topLevelKeys(json) {
  const keys = [];
  let depth = 0;
  for (const m of json.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth += 1;
    else if (m[0] === '}' || m[0] === ']') depth -= 1;
    else if (m[1] && depth === 1) keys.push(JSON.parse(m[0].slice(0, m[0].length - m[1].length)));
  }
  return keys;
}

const isHidden = (v) => {
  if (typeof v === 'object' && v !== null) return Object.values(v).every(isHidden);
  return typeof v === 'string' ? PLACEHOLDER.test(v) : typeof v !== 'number';
};

function secretPaths(value, path = '') {
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([k, v]) => {
    const here = path ? `${path}.${k}` : k;
    if (kindOf(k, v) !== 'plain') return isHidden(v) ? [] : [here];
    return secretPaths(v, here);
  });
}

/** Set by the shell, the terminal or the desktop, whatever service is run. */
const AMBIENT = /^(?:OLD)?PWD$|SESSION_?ID$|^DESKTOP_SESSION$/i;
/** A secret may start with a slash too, so a path also has to exist, have a file extension or be named one. */
const isPath = (name, v) => /^(?:~|\.{1,2})?\/|^[a-z]:\\/i.test(v) && (/(?:file|path|dir)$/i.test(name) || /\.[a-z]{1,5}$/i.test(v) || existsSync(v));
/** One ordinary word, such as the development password `postgres`: it is in lines that are right. */
const isWord = (v) => v.length < 12 && /^(?:[A-Z]?[a-z]+|[A-Z]+)$/.test(v);

const candidates = (env) => Object.entries(env).filter(([name, v]) => v && v.length >= 8 && kindOf(name, v) === 'secret' && !AMBIENT.test(name) && !isPath(name, v));
/** Names and values of variables that hold secrets. Short values would match by chance. */
export const secretsOf = (env) => candidates(env).filter(([, v]) => !isWord(v));

const contains = (line, text) => line.includes(text) || line.includes(JSON.stringify(text).slice(1, -1));

/** Returns a list of problems; empty means the line is right. */
export function checkLine(line, { service, forbid = [], secrets = [] } = {}) {
  const problems = [];
  for (const [i, text] of forbid.entries()) {
    if (contains(line, text)) problems.push(`contains forbidden text #${i + 1}`);
  }
  for (const [name, value] of secrets) if (contains(line, value)) problems.push(`contains the value of ${name}`);
  let o;
  try {
    o = JSON.parse(line);
  } catch {
    return [...problems, 'not JSON'];
  }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return [...problems, 'not a JSON object'];
  const need = (key, ok, what) => {
    if (!Object.hasOwn(o, key)) problems.push(`${key}: missing`);
    else if (!ok(o[key])) problems.push(`${key}: ${what}`);
  };
  need('time', (v) => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(v) && !Number.isNaN(Date.parse(v)), 'not ISO 8601 UTC text');
  need('level', (v) => LEVELS.includes(v), `not one of ${LEVELS.join(', ')}`);
  need('service', (v) => typeof v === 'string' && v !== '' && (service === undefined || v === service), service === undefined ? 'not text' : 'not the expected service');
  need('msg', (v) => typeof v === 'string', 'not text');
  if (Object.hasOwn(o, 'requestId')) need('requestId', (v) => typeof v === 'string' && /^[\w-]{8,128}$/.test(v), 'does not match the contract pattern');
  if (Object.hasOwn(o, 'trace_id') || Object.hasOwn(o, 'span_id')) {
    need('trace_id', (v) => /^(?!0{32})[0-9a-f]{32}$/.test(v), 'not 32 hex digits');
    need('span_id', (v) => /^(?!0{16})[0-9a-f]{16}$/.test(v), 'not 16 hex digits');
  }
  const keys = topLevelKeys(line);
  for (const k of new Set(keys.filter((key, i) => keys.indexOf(key) !== i))) problems.push(`${k}: written twice`);
  for (const p of secretPaths(o)) problems.push(`${p}: looks like an unredacted secret`);
  return problems;
}

function parseArgs(args) {
  const out = { forbid: [], minLines: 1 };
  for (let i = 0; i < args.length; i += 2) {
    const [flag, value] = [args[i], args[i + 1]];
    if (value === undefined || value === '') throw new Error(`${flag} needs a value`);
    if (flag === '--service') out.service = value;
    else if (flag === '--request-id') out.requestId = value;
    else if (flag === '--forbid') out.forbid.push(value);
    else if (flag === '--min-lines' && /^[1-9]\d*$/.test(value)) out.minLines = Number(value);
    else throw new Error(`unknown or wrong argument: ${flag}`);
  }
  return out;
}

async function main() {
  let options;
  try {
    options = { ...parseArgs(process.argv.slice(2)), secrets: secretsOf(process.env) };
  } catch (e) {
    console.error(`${e.message}\nusage: check-log-line.mjs [--service <name>] [--request-id <id>] [--forbid <text>]... [--min-lines <n>]`);
    return 2;
  }
  const words = candidates(process.env).filter(([, v]) => isWord(v)).map(([name]) => name);
  if (words.length > 0) console.error(`not searched for, the value is one plain word: ${words.join(', ')}. Use --forbid`);
  let lines = 0;
  let bad = 0;
  let seen = options.requestId === undefined;
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (line.trim() === '') continue;
    lines += 1;
    const problems = checkLine(line, options);
    if (problems.length > 0) {
      bad += 1;
      if (bad <= 20) console.error(`line ${lines}: ${problems.join('; ')}`);
    } else if (!seen) seen = JSON.parse(line).requestId === options.requestId;
  }
  if (lines < options.minLines) console.error(`FAIL: ${lines} line(s), expected at least ${options.minLines}`);
  if (!seen) console.error('FAIL: no correct line carries the request ID');
  if (bad > 0) console.error(`FAIL: ${bad} of ${lines} line(s)`);
  if (bad > 0 || !seen || lines < options.minLines) return 1;
  console.log(`OK: ${lines} line(s)`);
  return 0;
}

// Both sides resolved: with a symlinked path a plain comparison is false and the check would pass without running.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = await main();
