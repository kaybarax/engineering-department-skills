// Plugin packs: the model read from shared/plugin-packs.json, the generated tree, and how it is written and checked.
// Vendor formats live in plugin-targets/ and nowhere else.
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as C from './config.mjs';
import { readVersion } from './catalog.mjs';
import defaultTargets from './plugin-targets/index.mjs';
import { NAME_RE, listFiles, loadSkills, resolveRequires } from './skills.mjs';

const PACKS_FILE = 'shared/plugin-packs.json';
const ICON_FILE = 'shared/plugin-icon.png';
const README_TEMPLATE = 'shared/plugin-readme.template.md';
const OUT = 'plugins';
const LICENSE_ID = 'Apache-2.0';

const TOP_KEYS = ['marketplace', 'author', 'repository', 'homepage', 'supportUrl', 'privacyPolicyUrl', 'termsOfServiceUrl', 'category', 'packs'];
const PACK_KEYS = ['name', 'displayName', 'tagline', 'description', 'departments', 'keywords', 'prompts'];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
/** A non-empty single line of at most max characters. */
const isLine = (v, max = Infinity) => typeof v === 'string' && v.trim() !== '' && v.length <= max && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(v);
function isHttps(v) {
  if (!isLine(v, 1024)) return false;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !u.username && !u.password;
  } catch { return false; }
}

function checkMeta(data, unknown, err) {
  const { marketplace: m, author: a } = data;
  unknown(data, TOP_KEYS, '');
  unknown(m, ['name', 'description', 'owner'], 'marketplace: ');
  unknown(m?.owner, ['name'], 'marketplace.owner: ');
  unknown(a, ['name', 'url'], 'author: ');
  if (typeof m?.name !== 'string' || !NAME_RE.test(m.name)) err('marketplace.name must be lowercase letters, digits and single hyphens');
  if (!isLine(m?.description)) err('marketplace.description must be one line of text');
  if (!isLine(m?.owner?.name)) err('marketplace.owner.name must be one line of text');
  if (!isLine(a?.name, 80)) err('author.name must be one line of at most 80 characters');
  if (!isHttps(a?.url)) err('author.url must be an https URL');
  for (const k of ['repository', 'homepage', 'supportUrl']) if (!isHttps(data[k])) err(`${k} must be an https URL`);
  for (const k of ['privacyPolicyUrl', 'termsOfServiceUrl']) if (data[k] !== undefined && !isHttps(data[k])) err(`${k} must be an https URL when set`);
  if (!isLine(data.category)) err('category must be one line of text');
}

function checkPackText(p, label, err) {
  for (const [key, max] of [['displayName', C.PLUGIN_DISPLAY_NAME_MAX], ['tagline', C.PLUGIN_TAGLINE_MAX], ['description', C.PLUGIN_DESCRIPTION_MAX]]) {
    if (!isLine(p[key], max)) err(`${label}: ${key} must be one line of 1-${max} characters`);
  }
  const unique = (v, norm) => new Set(v.map(norm)).size === v.length;
  const { prompts: q, keywords: k } = p;
  if (!Array.isArray(q) || q.length !== C.PLUGIN_PROMPTS || !q.every((x) => isLine(x, C.PLUGIN_PROMPT_MAX)) || !unique(q, (x) => x.normalize('NFKC').replace(/\s+/g, ' ').trim())) {
    err(`${label}: prompts must be exactly ${C.PLUGIN_PROMPTS} different lines of at most ${C.PLUGIN_PROMPT_MAX} characters`);
  }
  if (!Array.isArray(k) || k.length < 1 || k.length > C.PLUGIN_KEYWORDS_MAX || !k.every((x) => isLine(x)) || !unique(k, (x) => x)) err(`${label}: keywords must be 1-${C.PLUGIN_KEYWORDS_MAX} different words`);
}

function buildPack(p, skills, err) {
  const departments = list(p.departments);
  const own = [...skills.values()].filter((s) => departments.includes(s.data.metadata?.department)).map((s) => s.name).sort();
  const label = `pack "${p.name}"`;
  let names = [];
  if (!own.length) err(`${label} has no skills`);
  try { names = resolveRequires(skills, own); } catch (e) { err(`${label}: ${e.message}`); }
  const longest = names.reduce((a, b) => (b.length > a.length ? b : a), '');
  if (`${p.name}:${longest}`.length > C.PLUGIN_SKILL_ID_MAX) err(`${label}: "${p.name}:${longest}" is longer than ${C.PLUGIN_SKILL_ID_MAX} characters`);
  const listingChars = names.reduce((n, s) => n + s.length + (skills.get(s).data.description ?? '').length, 0);
  if (listingChars > C.LISTING_BUDGET_CHARS) err(`${label} lists ${listingChars} characters; the limit is ${C.LISTING_BUDGET_CHARS}`);
  return { ...Object.fromEntries(PACK_KEYS.map((k) => [k, p[k]])), departments, own, skills: names, listingChars };
}

/** Reads shared/plugin-packs.json and the skills. Never throws for content problems: returns them in errors. */
export function loadPacks(root, skills) {
  const errors = [];
  const err = (m) => errors.push(`${PACKS_FILE}: ${m}`);
  const none = { meta: null, packs: [], errors };
  const file = join(root, PACKS_FILE);
  if (!existsSync(file)) return none;
  let data;
  let version;
  try { data = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { err(`invalid JSON: ${e.message}`); return none; }
  try { version = readVersion(root); } catch (e) { err(`package.json is not readable: ${e.message}`); return none; }
  if (!isObject(data)) { err('must be an object'); return none; }
  if (typeof version !== 'string' || !version) err('package.json has no version');

  const unknown = (value, known, where) => {
    if (isObject(value)) for (const k of Object.keys(value)) if (!known.includes(k)) err(`${where}unknown key "${k}"`);
  };
  checkMeta(data, unknown, err);

  if (!Array.isArray(data.packs) || !data.packs.length) err('packs must be a non-empty list');
  const packs = [];
  const names = new Set();
  const homes = new Map(C.DEPARTMENTS.map((d) => [d, 0]));
  for (const p of list(data.packs)) {
    if (!isObject(p)) { err('each pack must be an object'); continue; }
    const label = `pack "${p.name}"`;
    unknown(p, PACK_KEYS, `${label}: `);
    if (typeof p.name !== 'string' || !NAME_RE.test(p.name)) { err(`pack name ${JSON.stringify(p.name)} must be lowercase letters, digits and single hyphens`); continue; }
    if (names.has(p.name)) err(`pack name "${p.name}" is used more than once`);
    names.add(p.name);
    for (const w of p.name.split('-')) if (C.PLUGIN_NAME_BANNED.includes(w)) err(`pack name "${p.name}" must not contain "${w}"`);
    if (!Array.isArray(p.departments)) err(`${label}: departments must be a list`);
    for (const d of list(p.departments)) {
      if (homes.has(d)) homes.set(d, homes.get(d) + 1);
      else err(`${label}: unknown department "${d}"`);
    }
    checkPackText(p, label, err);
    packs.push(buildPack(p, skills, err));
  }
  for (const [d, n] of homes) {
    if (n === 0) err(`department "${d}" is in no pack`);
    if (n > 1) err(`department "${d}" is in more than one pack`);
  }
  const { marketplace, author, repository, homepage, supportUrl, privacyPolicyUrl, termsOfServiceUrl, category } = data;
  const meta = { version, license: LICENSE_ID, marketplace, author, repository, homepage, supportUrl, privacyPolicyUrl, termsOfServiceUrl, category, hasIcon: existsSync(join(root, ICON_FILE)) };
  return { meta, packs, errors };
}

// Paths. Everything read or written is a plain relative path without symbolic links on the way.

/** Relative, no "..", and valid on Windows and macOS (the Anthropic directory requires that). */
function isPlainPath(path) {
  if (typeof path !== 'string') return false;
  return path.split('/').every((s) => s !== '' && !/[\\:*?"<>|\p{Cc}]|[. ]$/u.test(s) && !/^(\.git|(con|prn|aux|nul|com\d|lpt\d)(\..*)?)$/i.test(s));
}
/** Generated files go into plugins/<pack>/ or a vendor's own dot folder at the root, never into sources. */
const isPackPath = (path) => isPlainPath(path) && path.split('/').length >= 3 && path.startsWith(`${OUT}/`);
const isRepoPath = (path) => isPlainPath(path) && /^\.[a-z][a-z-]*\//.test(path) && !path.startsWith('.github/');

/** lstat of root/path, or null when absent. Throws when the path or a folder on the way is a symbolic link. */
function plainStat(root, path) {
  const parts = path.split('/');
  for (let i = 1; i <= parts.length; i += 1) {
    const at = parts.slice(0, i).join('/');
    const st = lstatSync(join(root, at), { throwIfNoEntry: false });
    if (!st) return null;
    if (st.isSymbolicLink()) throw Object.assign(new Error(`${at} is a symbolic link`), { link: at });
    if (i === parts.length) return st;
    if (!st.isDirectory()) return null;
  }
  return null;
}
const isExec = (st) => (st.mode & 0o111) !== 0;

// Plan

/** Wording for `marketplace add`: owner/repo for GitHub, otherwise the URL. */
function sourceOf(repository) {
  const u = new URL(repository);
  const slug = u.pathname.replace(/^\/|\/$|(\.git)?\/?$/g, '');
  return u.hostname === 'github.com' && /^[\w.-]+\/[\w.-]+$/.test(slug) ? slug : repository;
}

function renderReadme(template, pack, meta, skills, err) {
  const cell = (s) => s.replaceAll('|', '\\|');
  const values = {
    name: pack.name,
    displayName: pack.displayName,
    description: pack.description,
    prompts: pack.prompts.map((p) => `- ${p}`).join('\n'),
    skills: pack.skills.map((s) => `| \`${s}\` | ${cell(skills.get(s).data.description ?? '')} |`).join('\n'),
    source: sourceOf(meta.repository),
    marketplace: meta.marketplace.name,
    repository: meta.repository,
    supportUrl: meta.supportUrl,
    license: meta.license,
  };
  const text = template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (Object.hasOwn(values, key)) return values[key];
    err(`${README_TEMPLATE}: unknown placeholder "${key}"`);
    return '';
  });
  const words = text.replace(/<!--[\s\S]*?-->/g, '').replace(/^(`{3,}|~{3,})[\s\S]*?^\1/gm, '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  if (words < C.PLUGIN_README_MIN_WORDS) err(`${OUT}/${pack.name}/README.md has ${words} words; the minimum is ${C.PLUGIN_README_MIN_WORDS}`);
  return text;
}

/** Relative references such as ../other-skill/SKILL.md must stay inside the pack, because each plugin is copied on its own. */
function outsideReferences(text, pack, skills) {
  const names = [...text.matchAll(/\.\.\/([a-z0-9]+(?:-[a-z0-9]+)*)(?![\w-])/g)].map((m) => m[1]);
  return [...new Set(names)].filter((n) => skills.has(n) && !pack.skills.includes(n));
}

function checkPaths(files, err) {
  const seen = new Map();
  for (const f of files) {
    const key = f.path.toLowerCase();
    if (seen.has(key)) err(`${f.path}: planned twice (as ${seen.get(key)})`);
    seen.set(key, f.path);
  }
  for (const f of files) {
    for (let d = dirname(f.path.toLowerCase()); d !== '.'; d = dirname(d)) if (seen.has(d)) err(`${f.path}: ${seen.get(d)} is planned as a file`);
  }
}

/** The whole generated tree, sorted by path. `from` is a path in the repository, `text` is rendered content. */
export function planPlugins(root, targets = defaultTargets) {
  const skills = loadSkills(root);
  const { meta, packs, errors } = loadPacks(root, skills);
  if (!packs.length || errors.length) return { files: [], packs, errors };
  const err = (m) => errors.push(m);
  const files = [];
  /** Adds a copy of a repository file. Reports a missing, linked or oversized source. */
  const copy = (path, from, max = C.PLUGIN_MAX_FILE_BYTES) => {
    try {
      const st = plainStat(root, from);
      if (!st?.isFile()) { err(`${from} is missing`); return; }
      if (st.size > max) err(`${from} is ${st.size} bytes; the limit is ${max}`);
      files.push({ path, from, exec: isExec(st) });
    } catch (e) { err(e.message); }
  };
  const emit = (path, json, allowed, id) => {
    if (allowed(path)) files.push({ path, text: `${JSON.stringify(json, null, 2)}\n`, exec: false });
    else err(`target "${id}": path ${JSON.stringify(path)} is not allowed`);
  };

  let template = '';
  try {
    if (plainStat(root, README_TEMPLATE)?.isFile()) template = readFileSync(join(root, README_TEMPLATE), 'utf8');
    else err(`${README_TEMPLATE} is missing`);
  } catch (e) { err(e.message); }

  for (const pack of packs) {
    const base = `${OUT}/${pack.name}`;
    const before = files.length;
    for (const s of pack.skills) {
      let names = [];
      try { names = listFiles(join(root, 'skills', s)); } catch (e) { err(e.message); }
      if (!names.includes('NOTICE')) err(`skills/${s}/NOTICE is missing; run: node scripts/sync-license.mjs`);
      for (const name of names) {
        const from = `skills/${s}/${name}`;
        if (!isPlainPath(from)) { err(`${JSON.stringify(from)}: file name is not allowed in a plugin`); continue; }
        copy(`${base}/${from}`, from);
        const bytes = readFileSync(join(root, from));
        if (bytes.includes(0)) continue; // not text
        for (const n of outsideReferences(bytes.toString('utf8'), pack, skills)) err(`${from}: references "../${n}", which is not in pack "${pack.name}"`);
      }
    }
    copy(`${base}/LICENSE`, 'LICENSE');
    copy(`${base}/NOTICE`, 'NOTICE');
    if (template) files.push({ path: `${base}/README.md`, text: renderReadme(template, pack, meta, skills, err), exec: false });
    if (meta.hasIcon) copy(`${base}/assets/icon.png`, ICON_FILE, C.PLUGIN_ICON_MAX_BYTES);
    for (const t of targets) for (const f of t.pluginFiles(pack, meta)) emit(typeof f.path === 'string' ? `${base}/${f.path}` : f.path, f.json, isPackPath, t.id);
    const count = files.length - before;
    if (count > C.PLUGIN_MAX_FILES) err(`pack "${pack.name}" has ${count} files; the limit is ${C.PLUGIN_MAX_FILES}`);
  }
  for (const t of targets) for (const f of t.repoFiles(packs, meta)) emit(f.path, f.json, isRepoPath, t.id);
  checkPaths(files, err);
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { files, packs, errors: [...new Set(errors)] };
}

// Write and check. Both look at paths again: they trust no plan.

/** @returns {Map<string, {bytes: Buffer, exec: boolean}>} */
function wantedFiles(root, plan) {
  if (plan.errors.length) throw new Error(plan.errors.join('; '));
  const want = new Map();
  for (const f of plan.files) {
    if (!isPackPath(f.path) && !isRepoPath(f.path)) throw new Error(`path ${JSON.stringify(f.path)} is not allowed`);
    if (f.from !== undefined) {
      if (!isPlainPath(f.from)) throw new Error(`source ${JSON.stringify(f.from)} is not allowed`);
      if (!plainStat(root, f.from)?.isFile()) throw new Error(`${f.from} is missing`);
    }
    want.set(f.path, { bytes: f.from === undefined ? Buffer.from(f.text) : readFileSync(join(root, f.from)), exec: f.exec });
  }
  return want;
}

/** Everything below plugins/, without following links. `refused` holds what this tool must not touch. */
function scanOutput(root) {
  const files = [];
  const dirs = [];
  const refused = [];
  const visit = (path, st) => {
    if (st.isSymbolicLink()) refused.push({ path, what: 'symbolic link' });
    else if (path.split('/').at(-1).toLowerCase() === '.git') refused.push({ path, what: 'nested repository' });
    else if (st.isFile() && path !== OUT) files.push(path);
    else if (!st.isDirectory()) refused.push({ path, what: path === OUT ? 'file in place of the folder' : 'special file' });
    else {
      if (path !== OUT) dirs.push(path);
      for (const name of readdirSync(join(root, path)).sort()) visit(`${path}/${name}`, lstatSync(join(root, path, name)));
    }
  };
  const st = lstatSync(join(root, OUT), { throwIfNoEntry: false });
  if (st) visit(OUT, st);
  return { files, dirs, refused };
}

const parents = (paths) => {
  const out = new Set();
  for (const p of paths) for (let d = dirname(p); d !== '.'; d = dirname(d)) out.add(d);
  return out;
};

/**
 * Makes plugins/ and the repository files equal to the plan. Stops before writing on any error.
 * Deletes only below plugins/, and only regular files and the folders left empty.
 */
export function writePlugins(root, plan) {
  const want = wantedFiles(root, plan);
  if (!want.size) return { written: [], removed: [] }; // no packs: an existing plugins/ is not ours
  const tree = scanOutput(root);
  if (tree.refused.length) throw new Error(tree.refused.map((r) => `${r.path} is a ${r.what}; remove it by hand`).join('; '));
  for (const path of want.keys()) {
    const st = plainStat(root, path); // throws on a link
    if (!isRepoPath(path)) continue;
    if (st && !st.isFile()) throw new Error(`${path} is not a regular file`);
    for (const d of parents([path])) if (existsSync(join(root, d)) && !lstatSync(join(root, d)).isDirectory()) throw new Error(`${d} is not a folder`);
  }

  const removed = tree.files.filter((p) => !want.has(p));
  for (const p of removed) unlinkSync(join(root, p));
  const keep = parents(want.keys());
  for (const d of tree.dirs.reverse()) if (!keep.has(d)) { rmdirSync(join(root, d)); removed.push(d); } // rmdir fails on a folder that is not empty

  const written = [];
  for (const [path, { bytes, exec }] of want) {
    const file = join(root, path);
    const st = plainStat(root, path);
    if (st?.isFile() && isExec(st) === exec && readFileSync(file).equals(bytes)) continue;
    mkdirSync(dirname(file), { recursive: true });
    // Write beside the target and rename, so that a hard link or an interrupted run never damages another file.
    const temp = `${file}.${process.pid}.tmp`;
    try {
      writeFileSync(temp, bytes, { flag: 'wx' });
      chmodSync(temp, exec ? 0o755 : 0o644);
      renameSync(temp, file);
    } catch (e) { rmSync(temp, { force: true }); throw e; }
    written.push(path);
  }
  return { written, removed };
}

/** One line per missing, changed or extra path. Writes nothing. */
export function checkPlugins(root, plan) {
  const want = wantedFiles(root, plan);
  if (!want.size) return [];
  const tree = scanOutput(root);
  const lines = tree.refused.map((r) => `${r.what}: ${r.path}`);
  const refused = (path) => tree.refused.some((r) => path === r.path || path.startsWith(`${r.path}/`));
  for (const [path, { bytes, exec }] of want) {
    if (refused(path)) continue;
    let st;
    try { st = plainStat(root, path); } catch (e) { lines.push(`symbolic link: ${e.link}`); continue; }
    if (!st) lines.push(`missing: ${path}`);
    else if (!st.isFile() || !readFileSync(join(root, path)).equals(bytes)) lines.push(`changed: ${path}`);
    else if (isExec(st) !== exec) lines.push(`changed (executable bit): ${path}`);
  }
  const keep = parents(want.keys());
  for (const p of tree.files) if (!want.has(p) && !p.endsWith('/.DS_Store')) lines.push(`extra: ${p}`);
  for (const d of tree.dirs) if (!keep.has(d) && !want.has(d)) lines.push(`extra: ${d}`);
  return [...new Set(lines)].sort();
}
