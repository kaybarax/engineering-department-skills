#!/usr/bin/env node
// Lists log calls that pass something with a secret name or a whole part of a request. Read-only, no dependencies.
// Same key rules as redaction. Prints file, line and names, never values. A value under a harmless name is not found.
// usage: find-log-calls.mjs [file]...   default: the JavaScript and TypeScript files git knows or could add
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { kindOf } from './check-log-line.mjs';

const SOURCE = /\.[cm]?[jt]sx?$/;
const CALL = /(?:\bconsole|\bwinston|\bpino|[\w$]*log(?:ger)?(?:\(\))?)\s*\??\.\s*(?:log|trace|debug|info|warn|error|fatal|verbose|http|silly|dir|table)\s*\(/gi;

/** The code of a call's arguments from just after `(`: text and comments are left out, `${...}` is kept. */
export function argumentCode(source, start) {
  let code = '';
  const stack = [')'];
  for (let i = start; i < source.length && i - start < 10_000; i += 1) {
    const c = source[i];
    const closing = stack.at(-1);
    if (closing === '`') {
      if (c === '\\') i += 1;
      else if (c === '`') stack.pop();
      else if (c === '$' && source[i + 1] === '{') {
        stack.push('}');
        i += 1;
      }
      continue;
    }
    if (c === '"' || c === "'") {
      for (i += 1; i < source.length && source[i] !== c && source[i] !== '\n'; i += 1) if (source[i] === '\\') i += 1;
    } else if (c === '/' && source[i + 1] === '/') i = (source.indexOf('\n', i) + 1 || source.length) - 1;
    else if (c === '/' && source[i + 1] === '*') i = (source.indexOf('*/', i) + 1 || source.length);
    else if (c === '`') stack.push('`');
    else if (c === closing) {
      stack.pop();
      if (stack.length === 0) return code;
    } else if ('([{'.includes(c)) stack.push({ '(': ')', '[': ']', '{': '}' }[c]);
    code += /[\w$]/.test(c) ? c : ' ';
  }
  return code;
}

/** One entry per log call: its line and the names that should not be in it. */
export function findLogCalls(source) {
  return [...source.matchAll(CALL)].map((m) => {
    const names = argumentCode(source, m.index + m[0].length).match(/[A-Za-z_$][\w$]*/g) ?? [];
    return { line: source.slice(0, m.index).split('\n').length, names: [...new Set(names)].filter((n) => kindOf(n, {}) !== 'plain') };
  });
}

function main(args) {
  const listed = () => execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0');
  const files = (args.length > 0 ? args : listed()).filter((f) => SOURCE.test(f));
  if (files.length === 0) {
    console.error('FAIL: no JavaScript or TypeScript file found');
    return 2;
  }
  let calls = 0;
  let risky = 0;
  for (const file of files) {
    let source;
    try {
      source = readFileSync(file, 'utf8');
    } catch {
      continue; // deleted but still in the index
    }
    for (const { line, names } of findLogCalls(source)) {
      calls += 1;
      if (names.length === 0) continue;
      risky += 1;
      console.log(`${file}:${line}: ${names.join(', ')}`);
    }
  }
  console.log(`${calls} log call(s) in ${files.length} file(s), ${risky} to look at`);
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main(process.argv.slice(2));
