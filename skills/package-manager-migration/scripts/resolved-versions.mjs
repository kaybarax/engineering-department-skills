#!/usr/bin/env node
// Prints "name version" for every package that is installed under node_modules, sorted.
// Run before and after a package-manager migration from the project root, then diff.
// Usage: node resolved-versions.mjs [--direct]   (--direct: only dependencies named in package.json)
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

const out = new Set();
const visited = new Set();
const record = (dir) => {
  const file = join(dir, 'package.json');
  if (!existsSync(file)) return;
  const { name, version } = JSON.parse(readFileSync(file, 'utf8'));
  if (name && version) out.add(`${name} ${version}`);
};
const each = (modules, visit) => {
  for (const n of readdirSync(modules)) {
    if (n.startsWith('@')) for (const s of readdirSync(join(modules, n))) visit(join(modules, n, s));
    else if (!n.startsWith('.')) visit(join(modules, n));
  }
};
const walk = (modules) => {
  if (!existsSync(modules) || visited.has(realpathSync(modules))) return;
  visited.add(realpathSync(modules));
  each(modules, (dir) => {
    if (!lstatSync(realpathSync(dir)).isDirectory()) return;
    record(dir);
    walk(join(dir, 'node_modules'));
  });
};

if (process.argv.includes('--direct')) {
  const p = JSON.parse(readFileSync('package.json', 'utf8'));
  for (const n of Object.keys({ ...p.dependencies, ...p.devDependencies })) record(join('node_modules', n));
} else {
  walk('node_modules');
  const store = join('node_modules', '.pnpm');
  if (existsSync(store)) for (const n of readdirSync(store)) walk(join(store, n, 'node_modules'));
}
if (out.size === 0) {
  console.error('FAIL: no installed packages found');
  process.exit(1);
}
console.log([...out].sort().join('\n'));
