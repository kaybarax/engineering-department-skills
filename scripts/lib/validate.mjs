// Validation rules. Each rule reports "where: message"; validate() returns the sorted lists.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import * as C from './config.mjs';
import { loadBundles, readVersion, renderCatalog } from './catalog.mjs';
import { checkPlugins, planPlugins } from './plugins.mjs';
import { isSkillName, listFiles, loadSkills, resolveRequires } from './skills.mjs';
import { findBlock, rulesBlock } from './working-rules.mjs';

const TEXT_FILE = /\.(md|mdx|txt|ya?ml|json|jsonc|toml|ini|conf|env|example|sh|bash|zsh|js|mjs|cjs|ts|tsx|jsx|py|go|rs|sol|tf|hcl|sql|dart|html|css|service|timer|rules)$|(^|\/)(Dockerfile|Caddyfile|Makefile|\.[a-z.]+)[^/]*$/i;
const NEGATED = /\b(never|no|not|don't|avoid|forbid\w*|reject\w*|refus\w+|without|instead of|fail\w*|replace\w*|legacy|rename\w*|floating|ban\w*|map\w*|prohibit\w*)\b/i;
// A forbidden command is exempt only when the same sentence forbids it: "without asking" after it does not.
const FORBIDS_BEFORE = /\b(never|no|not|don't|avoid\w*|forbid\w*|reject\w*|refus\w+|ban\w*|prohibit\w*|without|instead of)\b(?!\s+(?:ask|approv|confirm|wait|hesitat|warn|fear|check)\w*)((?:(?![.;]\s|\bthen\b).)*)$/i;
const FORBIDS_AFTER = /^[`"'\w./|~^ -]{0,40}?(?:\b(?:is|are|stay)\b\s+)?\b(never|not allowed|forbidden|banned|prohibited|refused|rejected|not used)\b/i;
const forbidden = (text, m) => FORBIDS_BEFORE.test(text.slice(0, m.index)) || FORBIDS_AFTER.test(text.slice(m.index + m[0].length));
const WAIVER = /validate-ok:\s*\S{3,}/;
const COMMENT = /^\s*(#|\/\/|--|\*|<!--)/;

/** Lines with their context: fenced code, current H2 section, and whether inside the generated rules block. */
export function annotate(body, firstLine = 1) {
  let fence = null;
  let lang = '';
  let section = '';
  let rules = false;
  return body.split('\n').map((text, i) => {
    const m = /^\s*(`{3,}|~{3,})\s*([\w-]*)/.exec(text);
    let inFence = fence !== null;
    if (m) {
      if (fence === null) { fence = m[1]; lang = m[2]; inFence = true; } else if (m[1][0] === fence[0] && m[1].length >= fence.length && text.trim() === m[1]) { fence = null; }
    }
    if (!inFence) {
      const h = /^## (.+?)\s*$/.exec(text);
      if (h) section = h[1];
      if (text.includes(C.RULES_START)) rules = true;
    }
    const line = { n: firstLine + i, text, fence: inFence, lang: inFence ? lang : '', section, rules };
    if (!inFence && text.includes(C.RULES_END)) rules = false;
    return line;
  });
}

const headings = (lines, level) => lines.filter((l) => !l.fence && new RegExp(`^#{${level}} `).test(l.text)).map((l) => l.text.slice(level + 1).trim());

export function parsePortRegistry(contractText) {
  const ports = new Map();
  const section = /## Port registry[^\n]*\n([\s\S]*?)(?=\n## |$)/.exec(contractText)?.[1] ?? '';
  for (const row of section.split('\n')) {
    const cells = row.split('|').slice(1, -1).map((c) => c.trim());
    for (let i = 0; i + 1 < cells.length; i += 2) if (/^\d+$/.test(cells[i])) ports.set(cells[i + 1], Number(cells[i]));
  }
  return ports;
}

function checkFrontmatter(s, seen, err, today) {
  for (const e of s.errors) err(e);
  const { data } = s;
  for (const k of Object.keys(data)) if (!C.FRONTMATTER_KEYS.includes(k)) err(`frontmatter key "${k}" is not allowed (allowed: ${C.FRONTMATTER_KEYS.join(', ')})`);
  if (!isSkillName(s.name)) err('folder name must be 1-64 lowercase letters, digits and single hyphens');
  if (!data.name) err('frontmatter "name" is missing');
  else if (data.name !== s.name) err(`frontmatter name "${data.name}" must equal the folder name "${s.name}"`);

  const d = data.description;
  if (!d) err('frontmatter "description" is missing');
  else {
    if (/[\n\r]/.test(d)) err('description must be a single line');
    if (!/^Use when\b/.test(d)) err('description must start with "Use when"');
    if (d.length < C.DESCRIPTION_MIN || d.length > C.DESCRIPTION_MAX) err(`description is ${d.length} characters; must be ${C.DESCRIPTION_MIN}-${C.DESCRIPTION_MAX}`);
    if (/[<>]/.test(d)) err('description must not contain < or >');
    if (seen.has(d)) err(`description is identical to skill "${seen.get(d)}"`);
    else seen.set(d, s.name);
  }
  if (data.compatibility && data.compatibility.length > 500) err('compatibility is longer than 500 characters');

  const meta = data.metadata;
  if (!meta) { err('frontmatter "metadata" is missing'); return; }
  for (const k of Object.keys(meta)) if (!C.METADATA_KEYS.includes(k)) err(`metadata key "${k}" is not known (known: ${C.METADATA_KEYS.join(', ')})`);
  if (!C.DEPARTMENTS.includes(meta.department)) err(`metadata.department "${meta.department ?? ''}" is not a known department`);
  if (meta.kind !== undefined && !C.KINDS.includes(meta.kind)) err(`metadata.kind "${meta.kind}" is not known (known: ${C.KINDS.join(', ')})`);
  const lv = meta['last-verified'];
  if (lv !== undefined) {
    const t = /^\d{4}-\d{2}-\d{2}$/.test(lv) ? new Date(`${lv}T00:00:00Z`) : null;
    if (!t || Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== lv) err(`metadata.last-verified "${lv}" is not a valid YYYY-MM-DD date`);
    else if (t.getTime() > today.getTime() + 86400000) err(`metadata.last-verified "${lv}" is in the future`);
  }
}

function checkRequires(s, skills, err) {
  const seen = new Set();
  for (const r of s.requires) {
    if (!isSkillName(r)) err(`metadata.requires has invalid name "${r}"`);
    else if (r === s.name) err('metadata.requires names the skill itself');
    else if (!skills.has(r)) err(`metadata.requires names "${r}", which is not a skill`);
    if (seen.has(r)) err(`metadata.requires lists "${r}" twice`);
    seen.add(r);
  }
  let closure = null;
  try { closure = resolveRequires(skills, [s.name]); } catch (e) { if (/cycle/.test(e.message)) err(e.message); }
  if (!closure) return;
  const need = C.FREE_FORM.includes(s.name) || s.data.metadata?.kind === 'process' ? (C.NO_WORKING_RULES.includes(s.name) ? [] : C.RULES_REQUIRES) : C.STANDARD_REQUIRES;
  for (const n of need) if (!closure.includes(n)) err(`metadata.requires must include "${n}" (its text is referenced by this skill)`);
}

function checkStructure(s, lines, block, err) {
  const h2 = headings(lines, 2);
  const h3 = headings(lines, 3);
  if (s.data.metadata?.kind === 'process') {
    for (const alt of C.PROCESS_SECTIONS) if (!alt.some((h) => h2.includes(h))) err(`missing section "## ${alt[0]}"`);
  } else if (!C.FREE_FORM.includes(s.name)) {
    for (const h of C.STANDARD_SECTIONS) if (!h2.includes(h)) err(`missing section "## ${h}"`);
    for (const p of ['Greenfield', 'Brownfield']) if (!h3.some((h) => h.includes(p))) err(`missing a "### ${p} Path" heading`);
    const mandate = lines.filter((l) => l.section === 'Architecture & Design Pattern Mandate').map((l) => l.text).join('\n');
    if (mandate && !mandate.includes('(../software-engineering-architecture-patterns/SKILL.md)')) err('the Architecture section must link to ../software-engineering-architecture-patterns/SKILL.md');
  }
  for (const h of new Set(h2)) if (h2.filter((x) => x === h).length > 1) err(`section "## ${h}" appears more than once`);

  if (!C.NO_WORKING_RULES.includes(s.name)) {
    try {
      const b = findBlock(s.text);
      if (!b) err('working-rules block is missing; run: node scripts/sync-working-rules.mjs');
      else if (b.text !== block) err('working-rules block differs from shared/working-rules.md; run: node scripts/sync-working-rules.mjs');
    } catch (e) { err(e.message); }
  }
  const total = s.text.replace(/\n$/, '').split('\n').length;
  if (total > C.MAX_LINES) err(`${total} lines; the limit is ${C.MAX_LINES} (move detail to references/)`);
}

const TICKED = /`([a-z0-9]+(?:-[a-z0-9]+)+)`/g;

function checkReferences(lines, skills, err) {
  let inNext = false;
  for (const l of lines) {
    if (l.fence) continue;
    if (/Next Recommended Skills?/i.test(l.text)) inNext = true;
    else if (inNext && (/^## /.test(l.text) || /^\s{0,1}[-*] /.test(l.text))) inNext = false;
    const reported = new Set();
    const bad = (name, why) => {
      if (reported.has(name) || WAIVER.test(l.text)) return;
      reported.add(name);
      err(`line ${l.n}: ${why} \`${name}\` is not a skill`);
    };
    for (const m of l.text.matchAll(TICKED)) {
      const name = m[1];
      if (skills.has(name) || C.REFERENCE_ALLOWLIST.includes(name)) continue;
      const before = l.text.slice(0, m.index);
      const after = l.text.slice(m.index + m[0].length);
      if (C.RETIRED_NAMES.includes(name)) bad(name, 'retired name');
      else if (inNext) bad(name, 'handoff line:');
      else if (/^\s+skill\b/.test(after) || /\bskills?:?\s+$/i.test(before)) bad(name, 'reference');
      else if (C.SKILL_LIKE.some((re) => re.test(name))) bad(name, 'skill-like name');
    }
  }
}

function checkLinks(file, lines, s, skills, err) {
  for (const l of lines) {
    if (l.fence) continue;
    const text = l.text.replace(/`[^`]*`/g, (c) => (c.includes('](') ? '' : c));
    for (const m of text.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
      const target = m[1];
      if (/^([a-z][a-z0-9+.-]*:|#)/i.test(target)) continue;
      let path;
      try { path = decodeURIComponent(target.split('#')[0]); } catch { err(`${l.n}: malformed link "${target}"`); continue; }
      if (path.startsWith('/')) { err(`line ${l.n}: link "${target}" must be relative`); continue; }
      const abs = resolve(dirname(file), path);
      const inside = abs === s.dir || abs.startsWith(s.dir + sep);
      const sibling = relative(dirname(s.dir), abs).split(sep);
      const isSkillLink = sibling.length === 2 && sibling[1] === 'SKILL.md' && sibling[0] !== '..';
      if (!inside && !isSkillLink) err(`line ${l.n}: link "${target}" leaves the skill folder (only ../<skill>/SKILL.md is allowed)`);
      else if (!inside && !skills.has(sibling[0])) err(`line ${l.n}: link "${target}" points to a skill that does not exist`);
      else if (!existsSync(abs)) err(`line ${l.n}: link "${target}" does not exist`);
    }
  }
}

const FORBIDDEN = [
  [/git checkout -- \.(?=\s|$|["'`;&|])/, 'forbidden "git checkout -- ." (discards other people\'s changes)'],
  [/git restore( --\S+)* \.(?=\s|$|["'`;&|])/, 'forbidden "git restore ." (discards other people\'s changes)'],
  [/git reset --hard/, 'forbidden "git reset --hard"'],
  [/git clean -\w*f/, 'forbidden "git clean -f"'],
  [/--no-verify(?![\w-])/, 'forbidden "--no-verify"'],
];
const LATEST = /[\w}./-][:@]latest\b/;

/** Content rules for SKILL.md and every shipped text file. */
function checkContent(lines, s, ports, isCode, err) {
  for (const l of lines) {
    if (l.rules || WAIVER.test(l.text)) continue;
    const code = isCode || l.fence;
    const exempt = code ? COMMENT.test(l.text) : NEGATED.test(l.text);
    const at = `line ${l.n}`;

    if (/&&\s*exit 1\s*\|\|/.test(l.text) && !exempt) err(`${at}: "&& exit 1 ||" reports success when the check itself errors; use an if statement`);
    for (const [re, msg] of FORBIDDEN) {
      for (const m of l.text.matchAll(new RegExp(re, 'g'))) if (!(code ? exempt : forbidden(l.text, m))) { err(`${at}: ${msg}`); break; }
    }
    if (LATEST.test(l.text) && !exempt) err(`${at}: floating "latest"; pin it or write <verify: latest stable X>`);

    const uses = /^\s*(?:-\s+)?uses:\s*["']?([^\s"'#]+)/.exec(l.text);
    if (code && uses && !uses[1].startsWith('./') && !uses[1].startsWith('docker://') && !/<verify:/.test(l.text) && !/@[0-9a-f]{40}$/.test(uses[1])) err(`${at}: action "${uses[1]}" is not pinned to a full commit SHA`);

    if (s.name === 'engineering-contract') continue;
    if (/\/(healthz|readyz|livez)\b/.test(l.text) && !exempt && !/--raw/.test(l.text)) err(`${at}: health path conflicts with the contract (/health/live, /health/ready)`);
    if (/(localhost|127\.0\.0\.1):[\w${}]+\/health(?![\w/-])/.test(l.text) && !exempt) err(`${at}: bare /health conflicts with the contract (/health/live, /health/ready)`);
    if (/OTEL_EXPORTER_OTLP_ENDPOINT\s*[=:]\s*\S*\/v1\/traces/.test(l.text) && !exempt) err(`${at}: OTEL_EXPORTER_OTLP_ENDPOINT must be a base URL without /v1/traces`);

    const own = ports.get(s.name);
    const port = /^\s*(?:export\s+|-\s+)?PORT\s*[=:]\s*["']?(\d{2,5})\b/.exec(l.text);
    if (own && code && port && Number(port[1]) !== own && !exempt) err(`${at}: PORT ${port[1]} conflicts with the contract port ${own}`);

    for (const m of l.text.matchAll(/(?<![A-Za-z0-9_])([A-Z][A-Z0-9_]+)(?![A-Za-z0-9_])/g)) {
      const want = Object.hasOwn(C.ENV_ALIASES, m[1]) ? C.ENV_ALIASES[m[1]] : null;
      if (!want || exempt) continue;
      const before = l.text.slice(0, m.index);
      const after = l.text.slice(m.index + m[1].length);
      const assigned = code && (/^\s*[=:](?!=)/.test(after) || /(env\.|env\[["']|environ\[["']|getenv\(["']|Getenv\(["'])$/.test(before));
      const declared = !code && l.section === 'Owned Files & Environment Contract' && before.endsWith('`');
      if (assigned || declared) err(`${at}: env name ${m[1]} conflicts with the contract; use ${want}`);
    }
  }
}

function checkBundles(root, skills, err) {
  const seen = new Set();
  for (const b of loadBundles(root)) {
    const e = (m) => err(`bundles/${b.file}: ${m}`);
    if (b.error) { e(`invalid JSON: ${b.error}`); continue; }
    if (!b.data || typeof b.data !== 'object' || Array.isArray(b.data)) { e('must be an object'); continue; }
    for (const k of Object.keys(b.data)) if (!['name', 'description', 'skills'].includes(k)) e(`unknown key "${k}"`);
    if (b.data.name !== b.stem) e(`name "${b.data.name}" must equal the file name "${b.stem}"`);
    if (!isSkillName(b.stem)) e('file name must be lowercase letters, digits and hyphens');
    if (typeof b.data.description !== 'string' || !b.data.description.trim()) e('description is missing');
    if (!Array.isArray(b.data.skills) || !b.data.skills.length) { e('skills must be a non-empty list'); continue; }
    for (const n of b.data.skills) if (!skills.has(n)) e(`"${n}" is not a skill`);
    if (new Set(b.data.skills).size !== b.data.skills.length) e('a skill is listed twice');
    const key = [...b.data.skills].sort().join();
    if (seen.has(key)) e('same skills as another bundle');
    seen.add(key);
  }
}

function checkRepoFiles(root, skills, err) {
  const catalog = join(root, 'catalog.json');
  if (!existsSync(catalog)) err('catalog.json: missing; run: node scripts/build-catalog.mjs');
  else if (readFileSync(catalog, 'utf8') !== renderCatalog(root, skills)) err('catalog.json: out of date; run: node scripts/build-catalog.mjs');

  const readme = join(root, 'README.md');
  if (existsSync(readme)) {
    const m = /\b(all\s+)?\d+\s+(\w+[ -]){0,3}(AI agent )?skills\b/i.exec(readFileSync(readme, 'utf8'));
    if (m) err(`README.md: hardcoded skill count "${m[0]}" will drift; remove it`);
  }
  for (const f of ['plugin.json', 'marketplace.json']) {
    const p = join(root, '.claude-plugin', f);
    if (!existsSync(p)) continue;
    try {
      const j = JSON.parse(readFileSync(p, 'utf8'));
      if (!j.name) err(`.claude-plugin/${f}: name is missing`);
      if (f === 'plugin.json' && j.version !== readVersion(root)) err(`.claude-plugin/plugin.json: version ${j.version} differs from package.json ${readVersion(root)}`);
    } catch (e) { err(`.claude-plugin/${f}: invalid JSON: ${e.message}`); }
  }
  if (existsSync(join(root, 'shared/plugin-packs.json'))) {
    const plan = planPlugins(root);
    for (const e of plan.errors) err(e);
    if (!plan.errors.length && checkPlugins(root, plan).length) err('plugins/: out of date; run: node scripts/build-plugins.mjs');
  }
}

export function validate(root, { today = new Date() } = {}) {
  const errors = [];
  const skills = loadSkills(root);
  const block = rulesBlock(root);
  const seen = new Map();

  const ports = new Map();
  const contract = skills.get('engineering-contract');
  if (contract?.text) {
    for (const [label, port] of parsePortRegistry(contract.text)) {
      if (!Object.hasOwn(C.PORT_OWNERS, label)) errors.push(`skills/engineering-contract/SKILL.md: port ${port} owner "${label}" is not mapped in scripts/lib/config.mjs PORT_OWNERS`);
      for (const n of C.PORT_OWNERS[label] ?? []) ports.set(n, port);
    }
  }

  for (const s of skills.values()) {
    const err = (m) => errors.push(`skills/${s.name}/SKILL.md: ${m}`);
    checkFrontmatter(s, seen, err, today);
    if (!s.text) continue;
    const lines = annotate(s.body, s.bodyLine);
    checkRequires(s, skills, err);
    checkStructure(s, lines, block, err);

    let files = [];
    try { files = listFiles(s.dir); } catch (e) { err(e.message); }
    for (const f of files) {
      const path = join(s.dir, f);
      const ferr = (m) => errors.push(`skills/${s.name}/${f}: ${m}`);
      // A name without a dot (Git hooks, Dockerfile, Makefile) is scanned too.
      if (!(TEXT_FILE.test(f) || /(^|\/)[^./]+$/.test(f)) || statSync(path).size > 1_000_000) continue;
      const md = /\.mdx?$/.test(f);
      const flines = f === 'SKILL.md' ? lines : annotate(readFileSync(path, 'utf8'));
      if (md) {
        checkReferences(flines, skills, ferr);
        checkLinks(path, flines, s, skills, ferr);
      }
      checkContent(flines, s, ports, !md, ferr);
    }
  }
  checkBundles(root, skills, (m) => errors.push(m));
  checkRepoFiles(root, skills, (m) => errors.push(m));
  return { count: skills.size, errors };
}
