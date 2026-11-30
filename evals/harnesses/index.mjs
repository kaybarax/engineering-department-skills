// A harness is one file in this folder. It exports: name, installAgent, defaultModel, assumedCostUsd, locate(), version(),
// visibleSkills({dir}), command({dir, root, prompt, model, budgetUsd}) -> {file, args}, parse({stdout, stderr, root, dir}) -> events, limits.
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const harnessNames = () => readdirSync(here).filter((f) => f.endsWith('.mjs') && f !== 'index.mjs').map((f) => f.slice(0, -4)).sort();
export async function loadHarness(name) {
  if (!harnessNames().includes(name) || !existsSync(join(here, `${name}.mjs`))) throw new Error(`unknown harness "${name}" (known: ${harnessNames().join(', ')})`);
  return (await import(`./${name}.mjs`)).default;
}
