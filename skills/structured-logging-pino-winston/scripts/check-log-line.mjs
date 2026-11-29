#!/usr/bin/env node
// Reads log lines on stdin and checks each against the log line of engineering-contract. No dependencies.
// Never prints a line or a value: only the line number, the key and what is wrong.
// usage: check-log-line.mjs [--service <name>] [--request-id <id>] [--forbid <text>]... [--min-lines <n>]
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const LEVELS = ['debug', 'info', 'warn', 'error'];
const SECRET_KEY = /passw|passphrase|secret|token$|apikey|authorization|cookie|credential|privatekey|sessionid/;
const PLACEHOLDER = /^(\[[^\]]*\]|\*+|redacted)?$/i;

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

function secretPaths(value, path = '') {
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([k, v]) => {
    const here = path ? `${path}.${k}` : k;
    const secret = SECRET_KEY.test(k.toLowerCase().replace(/[^a-z0-9]/g, ''));
    if (secret && typeof v === 'string') return PLACEHOLDER.test(v) ? [] : [here];
    return secretPaths(v, here);
  });
}

/** Returns a list of problems; empty means the line is right. */
export function checkLine(line, { service, forbid = [] } = {}) {
  const problems = [];
  for (const [i, text] of forbid.entries()) {
    if (line.includes(text) || line.includes(JSON.stringify(text).slice(1, -1))) problems.push(`contains forbidden text #${i + 1}`);
  }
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
    options = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`${e.message}\nusage: check-log-line.mjs [--service <name>] [--request-id <id>] [--forbid <text>]... [--min-lines <n>]`);
    return 2;
  }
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
