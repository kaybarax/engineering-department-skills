// Plugin packs: the model read from shared/plugin-packs.json. Vendor formats live in plugin-targets/.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as C from './config.mjs';
import { readVersion } from './catalog.mjs';
import { NAME_RE, resolveRequires } from './skills.mjs';

const PACKS_FILE = 'shared/plugin-packs.json';
const ICON_FILE = 'shared/plugin-icon.png';
const LICENSE_ID = 'Apache-2.0';

const TOP_KEYS = ['marketplace', 'author', 'repository', 'homepage', 'supportUrl', 'privacyPolicyUrl', 'category', 'packs'];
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
  if (data.privacyPolicyUrl !== undefined && !isHttps(data.privacyPolicyUrl)) err('privacyPolicyUrl must be an https URL when set');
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
  const { marketplace, author, repository, homepage, supportUrl, privacyPolicyUrl, category } = data;
  const meta = { version, license: LICENSE_ID, marketplace, author, repository, homepage, supportUrl, privacyPolicyUrl, category, hasIcon: existsSync(join(root, ICON_FILE)) };
  return { meta, packs, errors };
}
