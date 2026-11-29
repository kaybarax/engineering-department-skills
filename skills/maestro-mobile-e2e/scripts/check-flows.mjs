#!/usr/bin/env node
// Static rules for Maestro flows: no device, no Maestro, no dependency. `maestro check-syntax` checks the commands and their options.
//
//   check-flows.mjs DIR [--max-wait MS] [--junit FILE]
//
// Every flow: YAML that this reader understands, an appId, one assertion that always runs and needs something to appear, no assertion
// that is always true, no literal secret, no wait above --max-wait (default 30000), no hosted AI command. Files under DIR/subflows/ are helpers for runFlow: they need no assertion.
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

// The unbounded names are looked for inside words too (userpwd2), the short ones only as whole words (not in "compass" or "shipping").
const SECRET_NAME = /\bpass(phrase|code|key)?\b|password|passwd|pwd|secret|token|api ?key|credential|\b(pin|otp|cvv|cvc|pw)\d*\b/i;
// JSON web tokens, PEM keys and the key formats of large providers. A general scanner (gitleaks) belongs to the project's hooks.
const SECRET_VALUE = /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}|-----BEGIN [A-Z ]*PRIVATE KEY|\b(AKIA|ASIA)[A-Z0-9]{16}\b|\bgh[pousr]_\w{30,}|\bsk_live_\w{10,}/;
const words = (text) => text.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.]/g, ' ');
const isSecretName = (text) => SECRET_NAME.test(words(text));
/** TOKEN_URL and PASSWORD_FIELD say where a secret is. An address must be one, without a user or a secret in it. */
const placeOf = (name) => / (?:(url|uri|endpoint)|field|id|label|selector|placeholder)$/i.exec(words(name));
function isPlaceOfSecret(name, value) {
  const kind = placeOf(name);
  if (!kind) return false;
  return !kind[1] || (/^([a-z][\w+.-]*:\/\/|\/|\$\{\s*\w[\w.]*\s*\}[/?]?)\S*$/i.test(value) && !/\/\/[^/\s]*@/.test(value)
    && ![...value.matchAll(/[?&#;]([\w.-]+)=(?!\$\{)/g)].some((m) => isSecretName(m[1])));
}
const isLiteralSecret = (name, value) => isSecretName(name) && !isPlaceOfSecret(name, value);
// Texts and ids that have a secret name and are no field: "Reset password", "Send tokens", "Pin chat", "Boarding pass". Whole texts only.
const SECRET_NOUN = '(?:pass(?:phrase|code|key|word)?|pwd|pin|otp|secret|token|api ?key|credential|(?:pin|security|access|one ?time) ?code|one ?time password)s?';
const NOT_A_FIELD = new RegExp(`^(?:(?:reset|change|update|send|buy|sell|swap|receive|transfer|stake|claim|copy|generate|revoke|delete|remove|save|share|manage|request|resend|get|recover) (?:(?:my|your|the|an?|new) )?${SECRET_NOUN}(?: (?:button|btn|link|now))?`
  + `|(?:continue|proceed|sign ?in|log ?in|unlock) (?:with|without|using) (?:(?:my|your|the|an?) )?${SECRET_NOUN}(?: (?:button|btn|link))?`
  + '|(?:un)?pin (?:(?:this|the|a) )?(?:chat|message|post|tab|note|conversation|thread|channel|comment|item|location|project|board)(?: (?:button|btn|link))?'
  + '|(?:boarding|season|day|week|month|monthly|annual|travel|guest|event|ski|bus|train|gift|lounge|parking|battle) pass(?:es)?|tokens|passwords)$', 'i');
const isVariable = (value) => /^\$\{\s*[A-Za-z_][\w.]*\s*\}$/.test(value.trim()); // a fallback such as ${A || "text"} is a literal
/** A value that is written in the file and could be a secret. */
const isLiteral = (node) => node?.type === 'text' && !/^\s*(true|false|null|~)?\s*$/i.test(node.value) && !isVariable(node.value);
const isVoid = (node) => node === undefined || node.type === 'null' || (node.type === 'text' && /^\s*(null|~)?\s*$/i.test(node.value));

/** The one expression in ${...} reads no variable, or there is no ${...}: the same result in every run. */
function isConstant(text) {
  const code = [...text.matchAll(/\$\{([\s\S]*?)\}/g)].map((m) => m[1]).join(' ; ').replace(/"(\\.|[^"\\])*"|'(\\.|[^'\\])*'|`[^`$]*`/g, '""');
  if (/\|\|\s*(true|!0|!false|1)\b|\b(true|1)\s*\|\|/.test(code)) return true;
  return !/[A-Za-z_]\w*/.test(code.replace(/(?<![\w.])(true|false|null|undefined|NaN|Infinity|typeof|void|new|0x[\da-f]+)(?!\w)/gi, '').replace(/\d[\w.]*/g, ''));
}
/** A selector text is a regular expression for the whole text. Two unrelated texts that both match it: it says nothing about the screen. */
function matchesAnything(text) {
  if (text.includes('${')) return isConstant(text);
  let expression;
  // Java's inline flags, possessive quantifiers, atomic groups and classes, as far as they matter here.
  const java = text.replace(/\(\?[a-z-]+\)/g, '').replace(/\(\?>/g, '(?:').replace(/([*+?}])\+/g, '$1').replace(/\\[pP]\{\w+\}|\\[XR]/g, '[^]');
  try { expression = new RegExp(`^(?:${java})$`, 'is'); } catch { return false; } // Maestro then compares it as plain text
  return text === '' || [['qzxvwkjp', 'Vbnmghty'], ['Qzxv wkjp, 77 vbnm! Plumbago & zephyr rhythm jukebox quartz', 'Wolfram "kiwi" (3) fjord; glyphs vex, nymph? - box the lazy dogs']]
    .some((pair) => pair.every((probe) => expression.test(probe)));
}
/** Does the selector ask for something in particular: a text, an id or a relation to such an element? */
function isParticular(selector) {
  if (selector?.type === 'text') return !matchesAnything(selector.value);
  if (selector?.type === 'list') return selector.items.some(isParticular);
  if (selector?.type !== 'map') return false;
  return selector.entries.some(({ key, value }) => (['text', 'id', 'css'].includes(key) ? value.type === 'text' && !matchesAnything(value.value)
    : /^(below|above|leftOf|rightOf|containsChild|containsDescendants|childOf)$/.test(key) && isParticular(value)));
}

function walk(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((e) => {
    const at = path.join(folder, e.name);
    if (e.isDirectory()) return walk(at);
    return /\.ya?ml$/.test(e.name) && !/^config\.ya?ml$/.test(e.name) ? [at] : [];
  }).sort();
}

/** The commands of a list in the order they run, with those inside runFlow, repeat and retry: [{name, value, line, top}]. */
function commands(list, top = true) {
  if (list.type !== 'list') throw new YamlError(`line ${list.line}: expected a list of commands`);
  return list.items.flatMap((item) => {
    if (item.type === 'text') return [{ name: item.value, value: undefined, line: item.line, top }];
    if (item.type !== 'map' || item.entries.length !== 1) throw new YamlError(`line ${item.line}: every list item must be one command`);
    const { key, value, line } = item.entries[0];
    const nested = child(value, 'commands');
    return [{ name: key, value, line, top }, ...(nested ? commands(nested, false) : [])];
  });
}
/** Every "key: value" below a node. */
const pairs = (node) => (node.type === 'map' ? node.entries.flatMap((e) => [e, ...pairs(e.value)]) : node.type === 'list' ? node.items.flatMap(pairs) : []);
/** Every text below a node. */
const texts = (node) => (node?.type === 'text' ? [node] : node?.type === 'list' ? node.items.flatMap(texts) : node?.type === 'map' ? node.entries.flatMap((e) => texts(e.value)) : []);
const isOff = (node) => isVoid(node) || (node.type === 'text' && /^(false|no|off|0)$/i.test(node.value.trim()));
const isOptional = (command) => !isOff(child(command.value, 'optional'));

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
  const bad = (message) => { const p = `${where}: ${message}`; if (!problems.includes(p)) problems.push(p); };
  const source = readFileSync(file, 'utf8');
  source.split('\n').forEach((line, n) => { if (SECRET_VALUE.test(line)) bad(`line ${n + 1}: literal secret`); });
  try { check(file, where, source, bad); } catch (e) {
    if (!(e instanceof YamlError || e instanceof RangeError)) throw e;
    bad(`cannot read this YAML: ${e instanceof YamlError ? e.message : 'too deep'}`);
  }
}

function check(file, where, source, bad) {
  const documents = yamlDocuments(source);
  if (documents.length > 2) throw new YamlError('more than two documents; Maestro reads a header, --- and the commands, and ignores the rest');
  const [header, body] = documents.length === 2 ? documents.map(readYaml) : [undefined, readYaml(documents[0])];
  if (header && !['map', 'null'].includes(header.type)) throw new YamlError(`line ${header.line}: the header above --- must be "key: value" lines`);

  const appId = child(header, 'appId');
  if (!isVoid(child(header, 'url'))) bad('this is a web flow (url); browser tests do not belong here');
  else if (isVoid(appId) || appId.type !== 'text') bad('no appId above the --- line');
  else if (appId.value === 'com.example.app') bad('replace the placeholder appId com.example.app');
  if (!header) return; // reported above

  const tags = flowTags(header);
  const hooks = ['onFlowStart', 'onFlowComplete'].map((k) => child(header, k)).map((list) => (isVoid(list) ? [] : commands(list, false)));
  const list = commands(body);
  if (isSubflow(file)) {
    if (tags.includes('quarantine')) bad('the tag quarantine has no effect on a sub-flow; tag the flows that use it');
  } else {
    const name = isVoid(child(header, 'name')) ? path.basename(file).replace(/\.ya?ml$/, '') : child(header, 'name').value;
    if (names.has(name)) bad(`same name "${name}" as ${names.get(name)}; the report could not tell them apart`);
    names.set(name, where);
    if (tags.includes('quarantine')) quarantined.add(name);
    // Only these need something to be there: an empty screen passes assertNotVisible, and the colour mode belongs to the device.
    if (!list.some((c) => c.top && /^assert(Visible|True|Screenshot)$/.test(c.name) && !isOptional(c))) bad('no assert command that always runs and needs something to appear (assertVisible, assertTrue or assertScreenshot at the top level, not optional)');
  }

  const all = [...hooks[0], ...list, ...hooks[1]];
  for (const c of all) {
    const at = `line ${c.line}`;
    if (/AI$/.test(c.name)) bad(`${at}: ${c.name} sends the screen to a hosted AI service`);
    if (c.name === 'extendedWaitUntil' && (isOptional(c) || [child(c.value, 'visible'), child(c.value, 'notVisible')].some((v) => !isOff(child(v, 'optional'))))) bad(`${at}: optional extendedWaitUntil is a fixed wait; wait for something that must appear`);
    if (c.name === 'assertVisible' && !isParticular(c.value)) bad(`${at}: assertVisible without a particular text or id matches any screen`);
    if (c.name === 'assertTrue') {
      const condition = c.value?.type === 'map' ? child(c.value, 'condition') ?? child(c.value, 'true') : c.value;
      if (condition?.type !== 'text' || isConstant(condition.value)) bad(`${at}: assertTrue without a variable is always true (or always false)`);
    }
    if (c.name === 'assertScreenshot' && Number(child(c.value, 'thresholdPercentage')?.value ?? 95) === 0) bad(`${at}: assertScreenshot with thresholdPercentage 0 is always true`);
    for (const { key, value } of c.value?.type === 'map' ? pairs({ type: 'map', entries: c.value.entries.filter((e) => !['commands', 'env', 'arguments'].includes(e.key)) }) : []) {
      if (key === 'optional' && value.type === 'text' && !/^(true|false|yes|no|on|off|0|1|null|~|)$/i.test(value.value.trim())) bad(`line ${value.line}: optional must be true or false`);
      if (!/^(timeout|waitToSettleTimeoutMs|duration|delay)$/.test(key)) continue;
      const number = value.type === 'text' ? /^\d[\d_]*$/.exec(value.value.trim())?.[0].replaceAll('_', '') : undefined;
      if (number === undefined) bad(`line ${value.line}: ${key} must be a plain number of milliseconds`);
      else if (Number(number) > maxWait) bad(`line ${value.line}: waits up to ${number} ms, the limit is ${maxWait} ms`);
    }
  }

  // Secrets: in values whose key has a secret name, in scripts, and typed or pasted into a field with a secret name.
  for (const part of [header, body]) {
    for (const { key, value, line } of pairs(part)) if (isLiteral(value) && isLiteralSecret(key, value.value.trim())) bad(`line ${line}: literal secret in ${key}; use a \${VARIABLE}`);
    for (const node of texts(part)) {
      if (SECRET_VALUE.test(node.value)) bad(`line ${node.line}: literal secret`);
      for (const m of node.value.includes('${') ? node.value.matchAll(/([\w.]+)\s*=\s*["'`]([^"'`]+)/g) : []) if (isSecretName(m[1]) && !(m[2].includes('://') && isPlaceOfSecret(m[1], m[2]))) bad(`line ${node.line}: literal secret in a script`);
      if (/\bwhile\s*\([\s\S]*\bDate\b/.test(node.value)) bad(`line ${node.line}: busy wait; use extendedWaitUntil`);
    }
  }
  let secret = false; // is the cursor in a field with a secret name?
  let typed = false;
  // ${PASSWORD_FIELD} typed into a secret field: then its value, perhaps in another file, is the secret.
  const isTyped = (node) => {
    const variable = /^\$\{\s*([\w.]+)\s*\}$/.exec(node?.value?.trim() ?? '')?.[1];
    return isLiteral(node) || (variable !== undefined && isSecretName(variable) && placeOf(variable) !== null);
  };
  let clipboard;
  for (const c of all) {
    const value = c.value?.type === 'map' ? child(c.value, 'text') : c.value;
    if (/^(tapOn|doubleTapOn|longPressOn)$/.test(c.name)) {
      // "above" and "leftOf" name a neighbour; the field is another one.
      const target = texts(c.value?.type === 'map' ? { type: 'map', entries: c.value.entries.filter((e) => !['above', 'leftOf'].includes(e.key)) } : c.value).map((t) => words(t.value)).join('\n');
      const isField = /\b(field|input|edit|text ?box)\b/i.test(target);
      if (!isField && /\b(show|hide|toggle|reveal)\b/i.test(target)) continue; // the cursor stays where it was
      const own = c.value?.type === 'map' ? c.value.entries : [{ key: 'text', value: c.value }];
      const others = own.filter((e) => !(/^(text|id)$/.test(e.key) && e.value?.type === 'text' && NOT_A_FIELD.test(words(e.value.value).trim()))).flatMap((e) => (['above', 'leftOf'].includes(e.key) ? [] : texts(e.value)));
      if (isSecretName(target) && !others.some((t) => isSecretName(t.value))) { // a button; the cursor may stay where it was
        if (typed) secret = false;
        continue;
      }
      secret = isSecretName(target) && (isField || !/\b(forgot(ten)?|lost)\b|\?\s*$/im.test(target));
      typed = false;
    } else if (/^(launchApp|stopApp|killApp|openLink|back)$/.test(c.name)) secret = false;
    else if (c.name === 'setClipboard') clipboard = value;
    else if (c.name === 'inputText' || c.name === 'pasteText') {
      const text = c.name === 'inputText' ? value : clipboard;
      if (secret && (c.name === 'inputText' ? isTyped(text) || /^(true|false)$/i.test(text?.value ?? '') : isTyped(text))) bad(`line ${c.line}: literal secret: text typed after selecting a secret field must be a \${VARIABLE}`);
      typed = true;
    } else if (c.name === 'pressKey' && typed && /^(tab|enter)$/i.test((c.value?.type === 'map' ? child(c.value, 'key') : c.value)?.value?.trim() ?? '')) secret = false;
  }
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
