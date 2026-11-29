// Strict parser for the small YAML subset allowed in SKILL.md frontmatter:
// single-line scalars (plain, "double" or 'single' quoted) and one nested map.
// Anything else is an error, because harnesses differ in how they read it.

const KEY = /^([A-Za-z][A-Za-z0-9_-]*):(?:[ ]+(.*))?$/;

function scalar(raw, where) {
  const text = raw.trim();
  if (/^[>|]/.test(text)) throw new Error(`${where}: block scalars are not allowed; use one quoted line`);
  if (text.startsWith('"')) {
    const m = /^("(?:[^"\\]|\\.)*")\s*(?:#.*)?$/.exec(text);
    if (!m) throw new Error(`${where}: malformed double-quoted value`);
    try {
      return { value: JSON.parse(m[1]), quoted: true };
    } catch {
      throw new Error(`${where}: unsupported escape in double-quoted value`);
    }
  }
  if (text.startsWith("'")) {
    const m = /^'((?:[^']|'')*)'\s*(?:#.*)?$/.exec(text);
    if (!m) throw new Error(`${where}: malformed single-quoted value`);
    return { value: m[1].replaceAll("''", "'"), quoted: true };
  }
  if (/^[[\]{}&*!%@`,?#]/.test(text) || /^- /.test(text)) throw new Error(`${where}: unsupported YAML; quote the value`);
  if (/: |:$| #/.test(text)) throw new Error(`${where}: value contains ": " or " #" and must be quoted`);
  return { value: text, quoted: false };
}

/** True when YAML would read this plain scalar as something other than a string. */
export function isNonStringPlain(text) {
  return /^(~|null|true|false|yes|no|on|off)$/i.test(text)
    || /^[-+]?(\d[\d_]*)(\.\d*)?([eE][-+]?\d+)?$/.test(text)
    || /^0[xo][0-9a-f]+$/i.test(text)
    || /^\d{4}-\d{1,2}-\d{1,2}([Tt ].*)?$/.test(text);
}

/**
 * @returns {{data: Record<string, any>, body: string, bodyLine: number, errors: string[]}}
 * `metadata` is returned as a map of string values. Non-string scalars are reported.
 */
export function parseFrontmatter(text) {
  const errors = [];
  const data = {};
  const fail = (m) => errors.push(m);
  if (text.startsWith('﻿')) fail('file starts with a byte-order mark');
  if (text.includes('\r')) fail('file uses CRLF line endings; use LF');
  const lines = text.replace(/^﻿/, '').replaceAll('\r', '').split('\n');
  if (lines[0] !== '---') return { data, body: text, bodyLine: 1, errors: [...errors, 'missing YAML frontmatter (first line must be ---)'] };
  const end = lines.indexOf('---', 1);
  if (end === -1) return { data, body: '', bodyLine: 1, errors: [...errors, 'frontmatter is not closed with ---'] };

  let map = null;
  let mapName = null;
  for (let i = 1; i < end; i += 1) {
    const line = lines[i];
    const at = `frontmatter line ${i + 1}`;
    if (!line.trim() || /^\s*#/.test(line)) continue;
    if (line.includes('\t')) { fail(`${at}: tabs are not allowed`); continue; }
    const indent = line.length - line.trimStart().length;
    const m = KEY.exec(line.trim());
    if (!m) { fail(`${at}: expected "key: value" on one line`); continue; }
    const [, key, raw = ''] = m;
    let target = data;
    if (indent > 0) {
      if (!map || indent !== 2) { fail(`${at}: unexpected indentation`); continue; }
      target = map;
    } else {
      map = null;
    }
    const label = indent > 0 ? `${mapName}.${key}` : key;
    if (Object.hasOwn(target, key)) { fail(`${at}: duplicate key "${label}"`); continue; }
    if (raw.trim() === '') {
      if (indent === 0 && key === 'metadata') { map = {}; mapName = key; data[key] = map; } else fail(`${at}: "${label}" is empty`);
      continue;
    }
    if (key === 'metadata' && indent === 0) { fail(`${at}: "metadata" must be a map on following lines`); continue; }
    try {
      const { value, quoted } = scalar(raw, at);
      if (!quoted && isNonStringPlain(value)) fail(`${at}: "${label}" must be a string; quote the value`);
      target[key] = value;
    } catch (e) {
      fail(e.message);
    }
  }
  return { data, body: lines.slice(end + 1).join('\n'), bodyLine: end + 2, errors };
}
