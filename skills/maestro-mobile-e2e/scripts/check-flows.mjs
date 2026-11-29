#!/usr/bin/env node
// Static rules for Maestro flows. Reads text only: no device, no Maestro, no dependency. `maestro check-syntax` checks the YAML.
//
//   check-flows.mjs DIR [--max-wait MS] [--junit FILE]
//
// Every flow: an appId, one assert* command that always runs, no literal secret, no wait above --max-wait (default 30000),
// no hosted AI command. Files under DIR/subflows/ are helpers for runFlow: they need no assertion.
// --junit: after a device run, every flow must be in the report (a flow the config leaves out never fails), except flows
// tagged quarantine, which the gate excludes. Every flow in quarantine is a failure.
// Exit 0 clean, 1 problems or no flow found, 2 usage.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = { 'max-wait': '30000' };
let dir;
let usage = false;
while (args.length > 0) {
  const arg = args.shift();
  if (['--max-wait', '--junit'].includes(arg) && args.length > 0) opt[arg.slice(2)] = args.shift();
  else if (!arg.startsWith('-') && dir === undefined) dir = arg;
  else usage = true;
}
if (usage || dir === undefined || !/^\d+$/.test(opt['max-wait'])) {
  console.error('usage: check-flows.mjs DIR [--max-wait MS] [--junit FILE]');
  process.exit(2);
}

const SECRET_NAME = /\bpass(word|wd|phrase|code)?\b|password|secret|token|api[-_ ]?key|credential|\b(pin|otp|cvv|cvc)\b/i;
// JSON web tokens, PEM keys and the key formats of large providers. A general scanner (gitleaks) belongs to the project's hooks.
const SECRET_VALUE = /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}|-----BEGIN [A-Z ]*PRIVATE KEY|\b(AKIA|ASIA)[A-Z0-9]{16}\b|\bgh[pousr]_\w{30,}|\bsk_live_\w{10,}/;
const words = (text) => text.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.]/g, ' ');
const isSecretName = (text) => SECRET_NAME.test(words(text));
const bare = (value) => value.trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
const isVariable = (value) => /^\$\{[\w.]+\}$/.test(bare(value)); // a fallback such as ${A || "text"} is a literal

function walk(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((e) => {
    const at = path.join(folder, e.name);
    if (e.isDirectory()) return walk(at);
    return /\.ya?ml$/.test(e.name) && !/^config\.ya?ml$/.test(e.name) ? [at] : [];
  }).sort();
}

/** Removes a comment, leaving # inside quotes or words alone. */
function uncomment(line) {
  let quote = '';
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (quote) { if (c === quote && line[i - 1] !== '\\') quote = ''; }
    else if ((c === '"' || c === "'") && (i === 0 || /[\s:[{,]/.test(line[i - 1]))) quote = c;
    else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
  }
  return line;
}

/** One entry per "- command", with its own text and the lines that belong to it but not to a nested command. */
function commands(lines) {
  const all = [];
  const open = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const indent = /^ */.exec(line)[0].length;
    const item = /^ *- +([\w.]+)\s*(:?)(.*)$/.exec(line);
    while (open.length && open.at(-1).indent >= indent) open.pop();
    if (item) {
      const command = { indent, top: open.length === 0, name: item[1], value: item[2] ? item[3].trim() : '', text: line.trim() };
      open.push(command);
      all.push(command);
    } else if (open.length) open.at(-1).text += `\n${line.trim()}`;
  }
  return all;
}

const problems = [];
const maxWait = Number(opt['max-wait']);
const files = existsSync(dir) ? walk(dir) : [];
const isSubflow = (file) => path.relative(dir, file).split(path.sep)[0] === 'subflows';
const flows = files.filter((f) => !isSubflow(f));
if (flows.length === 0) problems.push(`no flow found in ${dir}`);

const names = new Map(); // the name Maestro reports: name, else the file name
const quarantined = new Set(); // tag quarantine (flaky-test-management): the gate leaves these out
for (const file of files) {
  const where = path.relative(dir, file).split(path.sep).join('/');
  const bad = (message) => problems.push(`${where}: ${message}`);
  const lines = readFileSync(file, 'utf8').split(/\r?\n/).map(uncomment);
  const cut = lines.findIndex((l) => /^---\s*$/.test(l));
  const header = cut < 0 ? [] : lines.slice(0, cut);
  const body = cut < 0 ? lines : lines.slice(cut + 1);
  const top = (key) => header.map((l) => new RegExp(`^${key}\\s*:\\s*(.+?)\\s*$`).exec(l)?.[1]).find(Boolean);

  // tags: [a, b], or one "- a" per line below tags:
  const at = header.findIndex((l) => /^tags\s*:/.test(l));
  const below = at < 0 ? [] : header.slice(at + 1);
  const end = below.findIndex((l) => l.trim() && !/^\s*-/.test(l));
  const tags = at < 0 ? [] : [...header[at].replace(/^tags\s*:/, '').replace(/[[\]]/g, '').split(','), ...below.slice(0, end < 0 ? undefined : end).map((l) => l.replace(/^\s*-/, ''))].map(bare);

  const appId = top('appId');
  if (top('url')) bad('this is a web flow (url); browser tests do not belong here');
  else if (!appId) bad('no appId above the --- line');
  else if (bare(appId) === 'com.example.app') bad('replace the placeholder appId com.example.app');

  const list = commands(body);
  if (!isSubflow(file)) {
    const real = list.filter((c) => c.top && /^assert/.test(c.name) && !/AI$/.test(c.name) && !/\boptional\s*:\s*true\b/.test(c.text));
    if (real.length === 0) bad('no assert command that always runs (top level, not optional)');
    const name = bare(top('name') ?? path.basename(file).replace(/\.ya?ml$/, ''));
    if (names.has(name)) bad(`same name "${name}" as ${names.get(name)}; the report could not tell them apart`);
    names.set(name, where);
    if (tags.includes('quarantine')) quarantined.add(name);
  }

  let target = ''; // the element the last tap selected
  for (const c of list) {
    const value = c.value.startsWith('{') ? /\btext\s*:\s*([^,}]*(?:\}[^,}]*)?)/.exec(c.value)?.[1] ?? '' : c.value || (/\n(?:text)\s*:\s*(.+)/.exec(c.text)?.[1] ?? '');
    if (/^(tapOn|doubleTapOn|longPressOn)$/.test(c.name)) target = c.text;
    if (c.name === 'inputText' && isSecretName(target) && !isVariable(value)) bad('literal secret: text typed after selecting a secret field must be a ${VARIABLE}');
    if (/AI$/.test(c.name)) bad(`${c.name} sends the screen to a hosted AI service`);
    if (c.name === 'extendedWaitUntil' && /\boptional\s*:\s*true\b/.test(c.text)) bad('optional extendedWaitUntil is a fixed wait; wait for something that must appear');
  }
  lines.forEach((line, n) => {
    const at = `line ${n + 1}`;
    const pair = /^\s*(?:- +)?["']?([\w.-]+)["']?\s*:\s+(.+?)\s*$/.exec(line);
    if (SECRET_VALUE.test(line)) bad(`${at}: literal secret`);
    else if (pair && !/^(id|text|label|name|visible|notVisible|appId|file|inputText)$/.test(pair[1]) && !/^(tapOn|doubleTapOn|longPressOn|assert\w*|copyTextFrom|scrollUntilVisible|evalScript|runScript|openLink)$/.test(pair[1])
      && isSecretName(pair[1]) && !isVariable(pair[2])) bad(`${at}: literal secret in ${pair[1]}; use a \${VARIABLE}`);
    for (const m of line.matchAll(/\btimeout["']?\s*:\s*["']?([\d_]+)/g)) {
      const ms = Number(m[1].replaceAll('_', ''));
      if (ms > maxWait) bad(`${at}: waits up to ${ms} ms, the limit is ${maxWait} ms`);
    }
    if (/\bwhile\s*\(.*\bDate\b/.test(line)) bad(`${at}: busy wait; use extendedWaitUntil`);
  });
}

if (flows.length > 0 && quarantined.size === flows.length) problems.push('every flow is in quarantine; the gate would test nothing');

if (opt.junit !== undefined) {
  if (!existsSync(opt.junit)) problems.push(`no report at ${opt.junit}`);
  else {
    const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&(apos|#39);/g, "'").replace(/&amp;/g, '&');
    const ran = new Set([...readFileSync(opt.junit, 'utf8').matchAll(/<testcase\b[^>]*?\sname="([^"]*)"/g)].map((m) => decode(m[1])));
    for (const [name, where] of names) if (!ran.has(name) && !quarantined.has(name)) problems.push(`${where}: did not run (no "${name}" in ${opt.junit}); check flows and tags in config.yaml`);
  }
}

for (const p of problems) console.error(`FAIL ${p}`);
if (problems.length > 0) process.exit(1);
console.log(`OK ${flows.length} flow(s), ${files.length - flows.length} sub-flow(s)${quarantined.size ? `, ${quarantined.size} quarantined` : ''}`);
