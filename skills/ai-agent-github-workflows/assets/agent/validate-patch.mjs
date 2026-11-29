#!/usr/bin/env node
// Apply an agent patch to the index of a clean trusted checkout and reject it whole if it breaks a rule.
// Usage: validate-patch.mjs <checkout-dir> <patch-file> <protected-paths.json>
// Nothing from the patch is executed. Run it from the default-branch copy, never from the pull request.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const glob = (p) => new RegExp(`^${p.toLowerCase().replace(/[.+^${}()|[\]\\?]/g, '\\$&').replaceAll('*', '.*')}$`);

const aliasFree = (path) => path.toLowerCase().split('/').map((s) => s.replace(/[ .]+$/, '') || s).join('/'); // case-insensitive and Windows-style aliases

export function pathProblem(path, cfg) {
  if (!/^[\x20-\x7e]+$/.test(path) || path.includes('\\')) return 'path is not plain ASCII';
  const parts = aliasFree(path).split('/');
  if (path.startsWith('/') || parts.some((s) => s === '' || s === '.' || s === '..' || /^git~\d/.test(s) || s.includes(':'))) return 'unsafe path';
  const lower = parts.join('/');
  if (parts.some((s) => cfg.dirs.some((d) => d.toLowerCase() === s))) return 'protected directory';
  if (cfg.names.some((n) => glob(n).test(parts.at(-1)))) return 'protected file';
  if (cfg.prefixes.some((p) => `/${lower}`.includes(`/${p.toLowerCase()}`))) return 'protected prefix'; // at any depth, for monorepos
  return null;
}

// Fields of package.json that no tool acts on. Scripts, lifecycle hooks, dependencies, overrides and tool settings can
// switch off or replace a check, so anything else needs a person. An unreadable or new file does too.
const DESCRIPTIVE = new Set(['version', 'description', 'keywords', 'author', 'contributors', 'license', 'homepage', 'bugs', 'repository', 'funding']);
export function packageProblem(before, after) {
  let a;
  let b;
  try { a = JSON.parse(before); b = JSON.parse(after); } catch { return 'package.json added, deleted or unreadable'; }
  if ([a, b].some((x) => x === null || typeof x !== 'object' || Array.isArray(x))) return 'package.json is not an object';
  // A repeated key would let another parser see another value.
  if (JSON.stringify(JSON.parse(after), null, 0) !== squeeze(after)) return 'package.json has repeated or unusual keys';
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !DESCRIPTIVE.has(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  return keys.length ? `package.json fields a person must change: ${keys.map((k) => JSON.stringify(k.slice(0, 40))).join(', ')}` : null;
}
/** JSON text without insignificant whitespace, for comparison with its parsed form. */
function squeeze(text) {
  return text.replace(/"(?:[^"\\]|\\.)*"|\s+|-?\d[\d.eE+-]*/g, (t) => (t.trim() === '' ? '' : JSON.stringify(JSON.parse(t))));
}

const SECRET = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}|\bsk-ant-[A-Za-z0-9-]{20,}|\b[sr]k_live_[A-Za-z0-9]{10,}|\bAKIA[0-9A-Z]{16}\b/;

export function validate(dir, patch, cfg) {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_LFS_SKIP_SMUDGE: '1' };
  const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'core.protectNTFS=true', '-c', 'core.protectHFS=true', ...a], { env, maxBuffer: 64 << 20 });
  const size = statSync(patch).size;
  if (size === 0) return ['patch is empty'];
  if (size > 2_000_000) return ['patch is too large'];
  if (git('status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=none').length) return ['checkout is not clean'];
  try { git('apply', '--index', '--whitespace=nowarn', patch); } catch { return ['patch does not apply']; }

  const bad = [];
  const raw = git('diff', '--cached', '--raw', '-z', '--no-renames', '--no-abbrev', '--ignore-submodules=none', '--no-ext-diff', 'HEAD').toString('utf8').split('\0').filter(Boolean);
  if (raw.length === 0 || raw.length % 2) return ['no changes'];
  if (raw.length / 2 > cfg.max_files) bad.push(`${raw.length / 2} files changed`);
  for (let i = 0; i < raw.length; i += 2) {
    const [from, to] = raw[i].slice(1).split(' ');
    const p = raw[i + 1];
    const why = pathProblem(p, cfg);
    if (why) bad.push(`${why}: ${JSON.stringify(p)}`);
    if (aliasFree(p).split('/').at(-1) === 'package.json') {
      const blob = (id) => (/^0+$/.test(id) ? '' : git('cat-file', 'blob', id).toString('utf8'));
      const what = packageProblem(...raw[i].slice(1).split(' ').slice(2, 4).map(blob));
      if (what) bad.push(`${what}: ${JSON.stringify(p)}`);
    }
    if (to !== '000000' && to !== '100644' && !(from === '100755' && to === '100755')) bad.push(`file mode ${to}: ${JSON.stringify(p)}`);
  }
  let lines = 0;
  for (const row of git('diff', '--cached', '--numstat', '-z', '--no-renames', '--no-textconv', '--no-ext-diff', 'HEAD').toString('utf8').split('\0').filter(Boolean)) {
    const [add, del, p] = row.split('\t');
    if (add === '-') bad.push(`binary file: ${JSON.stringify(p)}`);
    else lines += Number(add) + Number(del);
  }
  if (!(lines <= cfg.max_changed_lines)) bad.push(`${lines} lines changed`);
  // --text: .gitattributes or NUL bytes cannot hide content from this scan
  const added = git('diff', '--cached', '--text', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-color', 'HEAD').toString('utf8').split('\n').filter((l) => l.startsWith('+'));
  if (added.some((l) => SECRET.test(l))) bad.push('looks like a credential');
  return bad;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [dir, patch, cfgPath] = process.argv.slice(2);
  const bad = validate(dir, patch, JSON.parse(readFileSync(cfgPath, 'utf8')));
  if (bad.length) { console.error(`patch rejected:\n${bad.join('\n')}`); process.exit(1); }
  console.log('patch accepted');
}
