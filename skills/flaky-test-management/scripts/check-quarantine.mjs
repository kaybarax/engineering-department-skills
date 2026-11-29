#!/usr/bin/env node
// Every quarantined test file (*.quarantined.* in JavaScript and TypeScript, test_*_quarantined.py, *_quarantined_test.py,
// *_quarantined_test.go) and every Maestro flow in .maestro/ with the tag `quarantine` must have a complete, unexpired, approved entry in quarantine.json, and the reverse.
// Usage: node check-quarantine.mjs [--root DIR]     exit 0 clean, 1 violations
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

// flow-yaml:start  The same block is in check-flows.mjs (maestro-mobile-e2e) and check-quarantine.mjs (flaky-test-management); a test compares them.
// A strict reader for the YAML of Maestro flows: block and flow maps and lists, plain and quoted text, | and > blocks, comments.
// It throws on anything else (anchors, aliases, tags, merge and explicit keys, duplicate keys, tabs, directives, ...), so a spelling
// it does not know is refused and never ignored. A node is {type: map|list|text|null, line, ...}; text is never converted.
class YamlError extends Error {}
/** The documents of a file, split at the --- lines: [{text, line}]. Nothing but comments before the first --- is no document. */
function yamlDocuments(source) {
  const text = source.replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
  const odd = /[\0-\x08\x0b-\x1f\x7f\x85\u2028\u2029\ufeff\ufffe\uffff]/.exec(text);
  if (odd) throw new YamlError(`line ${text.slice(0, odd.index).split('\n').length}: control character or unusual line break`);
  const documents = [{ lines: [], line: 1 }];
  text.split('\n').forEach((line, n) => {
    if (/^\.\.\.(\s|$)/.test(line)) throw new YamlError(`line ${n + 1}: document end (...) is not supported`);
    if (line.startsWith('%')) throw new YamlError(`line ${n + 1}: directive (%) is not supported`);
    const mark = /^---(?: +(.*))?$/.exec(line);
    if (!mark && line.startsWith('---')) throw new YamlError(`line ${n + 1}: --- must be alone on its line`);
    if (!mark) documents.at(-1).lines.push(line);
    else if (mark[1] && !mark[1].startsWith('#')) throw new YamlError(`line ${n + 1}: text after ---`);
    else documents.push({ lines: [''], line: n + 1 });
  });
  if (documents[0].lines.every((l) => /^ *(#.*)?$/.test(l)) && documents.length > 1) documents.shift();
  return documents.map((d) => ({ text: d.lines.join('\n'), line: d.line }));
}
function readYaml({ text, line: first }) {
  let p = 0;
  const lineOf = (at = p) => first + text.slice(0, at).split('\n').length - 1;
  const fail = (message) => { throw new YamlError(`line ${lineOf()}: ${message}`); };
  const column = () => p - (text.lastIndexOf('\n', p - 1) + 1);
  const eof = () => p >= text.length;
  const blank = (c) => c === undefined || c === ' ' || c === '\n';
  const isDash = () => text[p] === '-' && blank(text[p + 1]);
  const spaces = () => { while (text[p] === ' ') p += 1; if (text[p] === '\t') fail('tab; use spaces'); };
  const comment = () => { if (text[p] === '#' && (p === 0 || blank(text[p - 1]))) while (!eof() && text[p] !== '\n') p += 1; };
  /** Goes to the next token, over blank lines and comments. */
  const skip = () => { for (;;) { spaces(); comment(); if (text[p] !== '\n') return; p += 1; } };
  /** After a value: only a comment may follow on its line. */
  const endOfLine = () => { spaces(); comment(); if (!eof() && text[p] !== '\n') fail('unexpected text after a value'); };
  const none = () => ({ type: 'null', line: lineOf() });
  const REFUSED = { '&': 'anchor (&) is not supported', '*': 'alias (*) is not supported; quote the text', '!': 'YAML tag (!) is not supported; quote the text', '%': 'text cannot start with %', '@': 'text cannot start with @', '`': 'text cannot start with a backtick' };
  const refuse = () => {
    if (REFUSED[text[p]]) fail(REFUSED[text[p]]);
    if (text[p] === '?' && blank(text[p + 1])) fail('explicit key (?) is not supported');
  };

  const ESCAPES = { 0: '\0', a: '\x07', b: '\b', t: '\t', n: '\n', v: '\v', f: '\f', r: '\r', e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0', L: '\u2028', P: '\u2029' };
  function quoted() {
    const quote = text[p];
    const start = p;
    let value = '';
    for (p += 1; ; p += 1) {
      const c = text[p];
      if (c === undefined) { p = start; fail('quote is not closed'); }
      if (c === quote && quote === "'" && text[p + 1] === "'") { value += "'"; p += 1; }
      else if (c === quote) { p += 1; return value; }
      else if (c === '\n') { // one line break is a space, more are line breaks
        if (/\\.?[ \t]*$/.test(text.slice(start, p))) fail('escape at the end of a line is not supported');
        value = value.replace(/[ \t]+$/, '');
        let breaks = 0;
        while (/[ \t\n]/.test(text[p] ?? '')) { if (text[p] === '\n') breaks += 1; p += 1; }
        p -= 1;
        value += breaks === 1 ? ' ' : '\n'.repeat(breaks - 1);
      } else if (c === '\\' && quote === '"') {
        p += 1;
        const size = { x: 2, u: 4, U: 8 }[text[p]];
        const hex = size && new RegExp(`^[0-9a-fA-F]{${size}}`).exec(text.slice(p + 1))?.[0];
        if (hex && parseInt(hex, 16) <= 0x10ffff) { value += String.fromCodePoint(parseInt(hex, 16)); p += size; }
        else if (Object.hasOwn(ESCAPES, text[p])) value += ESCAPES[text[p]];
        else fail('unknown escape in quoted text');
      } else value += c;
    }
  }
  /** Plain text to the end of the line, a comment, ": ", or in a flow collection one of , [ ] { }. */
  function plain(inFlow) {
    refuse();
    if (/[\]},|>#]/.test(text[p]) || (/[-:]/.test(text[p]) && blank(text[p + 1])) || (inFlow && text[p] === ':')) fail(`unexpected ${JSON.stringify(text[p])}; quote the text`);
    const start = p;
    while (!eof() && text[p] !== '\n') {
      if (text[p] === '\t') fail('tab; use spaces');
      if (text[p] === '#' && text[p - 1] === ' ') break;
      if (text[p] === ':' && (blank(text[p + 1]) || (inFlow && /[,[\]{}]/.test(text[p + 1])))) break;
      if (inFlow && /[,[\]{}]/.test(text[p])) break;
      if (inFlow && text[p] === '?') fail('? in a flow collection; quote the text');
      p += 1;
    }
    return text.slice(start, p).replace(/ +$/, '');
  }
  const key = (inFlow) => {
    const start = p;
    const value = /["']/.test(text[p]) ? quoted() : plain(inFlow);
    if (text.slice(start, p).includes('\n')) fail('a key over several lines is not supported');
    if (value === '<<') fail('merge key (<<) is not supported');
    return value;
  };
  const add = (map, entry) => { if (map.entries.some((e) => e.key === entry.key)) fail(`key "${entry.key}" is there twice`); map.entries.push(entry); };

  function flow() {
    const line = lineOf();
    const close = text[p] === '[' ? ']' : '}';
    const node = close === ']' ? { type: 'list', items: [], line } : { type: 'map', entries: [], line };
    const step = () => { skip(); if (eof()) fail(`flow collection without ${close}`); };
    p += 1;
    for (;;) {
      step();
      if (text[p] === close) { p += 1; return node; }
      if (close === ']') node.items.push(flowValue());
      else {
        if (/[[{]/.test(text[p])) fail('a flow collection as a key is not supported');
        const at = lineOf();
        const wasQuoted = /["']/.test(text[p]);
        const name = key(true);
        spaces();
        if (text[p] !== ':' || !(wasQuoted || blank(text[p + 1]) || /[,}]/.test(text[p + 1]))) fail(`flow map: no ":" after a key`);
        p += 1;
        step();
        add(node, { key: name, line: at, value: /[,}]/.test(text[p]) ? none() : flowValue() });
      }
      step();
      if (text[p] === ',') p += 1;
      else if (text[p] !== close) fail(`flow collection: expected , or ${close}`);
    }
  }
  function flowValue() {
    refuse();
    if (/[[{]/.test(text[p])) return flow();
    const line = lineOf();
    const value = /["']/.test(text[p]) ? quoted() : plain(true);
    return { type: 'text', value, line };
  }
  /** | and >: the lines that are indented more than the parent. */
  function blockText(parent) {
    const line = lineOf();
    const head = /^([|>])(-?)(?: +#.*| *)$/.exec(text.slice(p).split('\n', 1)[0]);
    if (!head) fail('this form of | or > is not supported');
    const lines = [];
    let indent = -1;
    while (!eof() && text[p] !== '\n') p += 1;
    for (p += 1; !eof();) {
      const raw = text.slice(p).split('\n', 1)[0];
      const own = /^ */.exec(raw)[0].length;
      if (own === raw.length && (indent < 0 || own <= indent)) {
        if (indent < 0 && own > 0) fail('spaces before the first line of a block');
        lines.push('');
      } else {
        if (indent < 0 && own > parent) indent = own;
        if (indent < 0 || own < indent) break;
        lines.push(raw.slice(indent));
      }
      p += raw.length + 1;
    }
    p = Math.min(p, text.length);
    while (lines.at(-1) === '') lines.pop();
    let value = lines[0] ?? '';
    const apart = (l) => /^[ \t]/.test(l);
    for (let i = 1, last = value === '' ? -1 : 0; i < lines.length; i += 1) {
      if (head[1] === '|') value += `\n${lines[i]}`;
      else if (lines[i] !== '') { // folded: one line break is a space, unless a line is indented more
        const breaks = i - last;
        if (last < 0) value = '\n'.repeat(i);
        else value += apart(lines[i]) || apart(lines[last]) ? '\n'.repeat(breaks) : breaks === 1 ? ' ' : '\n'.repeat(breaks - 1);
        value += lines[i];
        last = i;
      }
    }
    return { type: 'text', value: head[2] || value === '' ? value : `${value}\n`, line };
  }
  /** Text after "key:" or "- ", or alone: it may go on in lines indented more than the parent. */
  function inline(parent) {
    const line = lineOf();
    refuse();
    if (/[|>]/.test(text[p])) return blockText(parent);
    if (/[[{]/.test(text[p])) { const node = flow(); endOfLine(); return node; }
    if (/["']/.test(text[p])) { const value = quoted(); endOfLine(); return { type: 'text', value, line }; }
    let value = plain(false);
    for (;;) {
      spaces();
      if (text[p] !== '\n') { endOfLine(); break; } // a comment ends the text
      const back = p;
      let breaks = 0;
      for (; text[p] === '\n'; spaces()) { breaks += 1; p += 1; }
      if (eof() || column() <= parent || text[p] === '#') { p = back; break; }
      const start = p;
      while (!eof() && text[p] !== '\n' && !(text[p] === '#' && text[p - 1] === ' ')) {
        if (text[p] === '\t') fail('tab; use spaces');
        if (text[p] === ':' && blank(text[p + 1])) fail('a map cannot start inside text; quote the text or fix the indentation');
        p += 1;
      }
      value += (breaks === 1 ? ' ' : '\n'.repeat(breaks - 1)) + text.slice(start, p).replace(/ +$/, '');
    }
    return { type: 'text', value, line };
  }
  /** Is there "key:" at this position? Keys are on one line. */
  function atKey() {
    const back = p;
    let is = false;
    if (/["']/.test(text[p])) { quoted(); is = !text.slice(back, p).includes('\n'); spaces(); is &&= text[p] === ':' && blank(text[p + 1]); }
    else if (!/[[{|>]/.test(text[p])) { plain(false); is = text[p] === ':' && blank(text[p + 1]); }
    p = back;
    return is;
  }
  /** The value after "key:" or "-" at this column. */
  function after(col, listAllowed, compact) {
    spaces();
    comment();
    if (!eof() && text[p] !== '\n') {
      refuse();
      if (compact) return block(col);
      if (isDash()) fail('a list cannot start on the line of its key');
      return inline(col);
    }
    skip();
    if (eof()) return none();
    if (column() > col || (listAllowed && column() === col && isDash())) return block(listAllowed && column() === col ? col - 1 : col);
    return none();
  }
  function block(parent) {
    const col = column();
    const line = lineOf();
    refuse();
    if (isDash()) {
      const node = { type: 'list', items: [], line };
      while (!eof() && column() === col && isDash()) { p += 1; node.items.push(after(col, false, true)); skip(); }
      if (!eof() && column() > col) fail('indentation');
      return node;
    }
    if (!atKey()) return inline(parent);
    const node = { type: 'map', entries: [], line };
    while (!eof() && column() === col && !isDash()) {
      refuse();
      if (!atKey()) fail('expected "key: value"');
      const at = lineOf();
      const name = key(false);
      spaces();
      p += 1;
      add(node, { key: name, line: at, value: after(col, true, false) });
      skip();
    }
    if (!eof() && column() > col) fail('indentation');
    return node;
  }

  skip();
  if (eof()) return none();
  const node = block(-1);
  skip();
  if (!eof()) fail('indentation, or text after the value');
  return node;
}
/** The value of a key in a map node, or undefined. */
const child = (node, name) => (node?.type === 'map' ? node.entries.find((e) => e.key === name)?.value : undefined);
/** The tags of a flow's header. Maestro accepts only a list. */
function flowTags(header) {
  const tags = child(header, 'tags');
  if (tags === undefined || tags.type === 'null') return [];
  if (tags.type !== 'list' || tags.items.some((t) => t.type !== 'text')) throw new YamlError(`line ${tags.line}: tags must be a list of words`);
  return tags.items.map((t) => t.value);
}
// flow-yaml:end

const i = process.argv.indexOf('--root');
const root = path.resolve(i >= 0 ? process.argv[i + 1] : '.');
const MAX_DAYS = 14;
const MAX_FILES = 5;
const problems = [];
const out = execFileSync('git', ['-C', root, 'ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8' });
const QUARANTINED = /\.quarantined\.(\w+\.)*[cm]?[jt]sx?$|(^|\/)test_[^/]*_quarantined\.py$|_quarantined_test\.(py|go)$/;
const FLOW = /(^|\/)\.maestro\/(?!(.*\/)?config\.ya?ml$).*\.ya?ml$/;
/** A flow whose header has the tag. A header that cannot be read fails: it could hide the tag. */
const taggedFlow = (f) => {
  try {
    const documents = yamlDocuments(readFileSync(path.join(root, f), 'utf8'));
    return documents.length > 1 && flowTags(readYaml(documents[0])).includes('quarantine');
  } catch (e) {
    if (!(e instanceof YamlError || e instanceof RangeError)) throw e;
    problems.push(`${f}: ${/tags must/.test(e.message) ? e.message.replace(/^line \d+: /, '') : `cannot read the header: ${e.message}`}`);
    return false;
  }
};
const files = out.split('\0').filter((f) => existsSync(path.join(root, f)) && (QUARANTINED.test(f) || (FLOW.test(f) && taggedFlow(f))));
// A Go file without the build tag still runs in the main suite, so it is not quarantined.
for (const f of files) if (f.endsWith('.go') && !/^\/\/go:build quarantine\s*$/m.test(readFileSync(path.join(root, f), 'utf8').split(/^package /m)[0])) problems.push(`${f}: needs the line "//go:build quarantine" before "package"`);

let entries = [];
const list = path.join(root, 'quarantine.json');
if (existsSync(list)) {
  try { entries = JSON.parse(readFileSync(list, 'utf8')).entries; } catch (e) { problems.push(`quarantine.json: ${e.message}`); }
  if (!Array.isArray(entries)) { problems.push('quarantine.json: "entries" must be an array'); entries = []; }
}
const day = 86_400_000;
const today = Date.parse(new Date().toISOString().slice(0, 10));
for (const e of entries) {
  const at = `quarantine.json ${e.file ?? '(no file)'}`;
  for (const k of ['file', 'issue', 'owner', 'approvedBy', 'since', 'expires', 'evidence']) {
    if (typeof e[k] !== 'string' || !e[k].trim() || /[<>]/.test(e[k])) problems.push(`${at}: "${k}" is missing`);
  }
  const since = Date.parse(e.since);
  const expires = Date.parse(e.expires);
  if (!/^\d{4}-\d\d-\d\d$/.test(e.since ?? '') || !/^\d{4}-\d\d-\d\d$/.test(e.expires ?? '') || Number.isNaN(since) || Number.isNaN(expires)) {
    problems.push(`${at}: dates must be YYYY-MM-DD`);
  } else {
    if (since > today + day) problems.push(`${at}: "since" is in the future`);
    if (expires < today) problems.push(`${at}: expired on ${e.expires}; fix the test or delete it with approval`);
    if (expires - since > MAX_DAYS * day) problems.push(`${at}: longer than ${MAX_DAYS} days`);
  }
  if (!files.includes(e.file)) problems.push(`${at}: no such quarantined file; remove the entry`);
}
const names = entries.map((e) => e.file);
for (const f of files) if (!names.includes(f)) problems.push(`${f}: quarantined without an entry`);
if (new Set(names).size !== names.length) problems.push('quarantine.json: duplicate entries');
if (files.length > MAX_FILES) problems.push(`${files.length} quarantined files; the limit is ${MAX_FILES}. Stop adding tests and fix these`);

if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`FAIL: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`OK: ${files.length} quarantined file(s)`);
