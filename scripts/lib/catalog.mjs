import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CATALOG_NAME, DEPARTMENTS } from './config.mjs';

export function readVersion(root) {
  const p = join(root, 'package.json');
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')).version : '0.0.0';
}

/** @returns {{file: string, stem: string, data: any, error?: string}[]} */
export function loadBundles(root) {
  const dir = join(root, 'bundles');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((file) => {
    const stem = file.slice(0, -5);
    try {
      return { file, stem, data: JSON.parse(readFileSync(join(dir, file), 'utf8')) };
    } catch (e) {
      return { file, stem, data: null, error: e.message };
    }
  });
}

/** catalog.json is generated only from frontmatter and bundles. */
export function renderCatalog(root, skills) {
  const bundles = loadBundles(root).filter((b) => Array.isArray(b.data?.skills));
  const rank = (s) => {
    const i = DEPARTMENTS.indexOf(s.data.metadata?.department);
    return i === -1 ? DEPARTMENTS.length : i;
  };
  const entries = [...skills.values()]
    .filter((s) => s.text) // a folder without SKILL.md is a validation error, not a catalogue entry
    .sort((a, b) => rank(a) - rank(b) || (a.name < b.name ? -1 : 1))
    .map((s) => ({
      name: s.name,
      department: s.data.metadata?.department ?? null,
      description: s.data.description ?? null,
      path: `skills/${s.name}/SKILL.md`,
      kind: s.data.metadata?.kind ?? 'standard',
      requires: s.requires,
      bundles: bundles.filter((b) => b.data.skills.includes(s.name)).map((b) => b.stem),
      lastVerified: s.data.metadata?.['last-verified'] ?? null,
    }));
  const doc = {
    generatedBy: 'scripts/build-catalog.mjs',
    version: readVersion(root),
    repository: CATALOG_NAME,
    departments: DEPARTMENTS,
    bundles: bundles.map((b) => ({ name: b.stem, description: b.data.description ?? null })),
    skills: entries,
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}
