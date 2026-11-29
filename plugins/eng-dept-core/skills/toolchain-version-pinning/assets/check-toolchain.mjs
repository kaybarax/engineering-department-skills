#!/usr/bin/env node
// Fails when the places that name a Node.js or package-manager version disagree, or when the running tools differ.
// Usage: node scripts/check-toolchain.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const problems = [];
const seen = [];
const fixes = new Set();
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : undefined);
const major = (v) => /\d+/.exec(v)?.[0];

const pin = read('.node-version')?.trim();
if (!pin || !/^\d+\.\d+\.\d+$/.test(pin)) {
  console.error('FAIL: .node-version must hold an exact version such as 24.1.2');
  process.exit(1);
}
const expectMajor = (where, v) => {
  seen.push(where);
  if (major(v) !== major(pin)) problems.push(`${where}: Node ${v}, but .node-version is ${pin}`);
};

const running = process.version.slice(1);
seen.push('running node');
if (running !== pin) {
  problems.push(`running node is ${running}, but .node-version is ${pin}`);
  fixes.add(
    `running node: switch to ${pin} with the version manager in use; do not change .node-version to match this machine.`,
  );
}

const nvm = read('.nvmrc')?.trim();
if (nvm) expectMajor('.nvmrc', nvm);

const pkg = JSON.parse(read('package.json') ?? 'null');
if (pkg) {
  const pm = pkg.packageManager;
  const dev = pkg.devEngines?.packageManager;
  if (!pm && !dev) problems.push('package.json: set packageManager or devEngines.packageManager');
  if (pm) {
    seen.push('packageManager');
    const m = /^(npm|pnpm|yarn|bun)@(\d+\.\d+\.\d+)(\+.+)?$/.exec(pm);
    if (!m) problems.push(`packageManager is not an exact version: ${pm}`);
    else {
      let actual = 'not found';
      try {
        actual = execFileSync(m[1], ['--version'], { encoding: 'utf8' }).trim();
      } catch {
        // reported below
      }
      if (actual !== m[2]) problems.push(`running ${m[1]} is ${actual}, but packageManager is ${pm}`);
    }
  }
  const locks = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lock', 'bun.lockb'].filter(existsSync);
  if (locks.length !== 1) problems.push(`expected exactly one lockfile, found: ${locks.join(', ') || 'none'}`);
}

// Dockerfiles of unmodified installed skills are templates, not project files (list-installed-skills.mjs of repository-hygiene).
const lister = new URL('./list-installed-skills.mjs', import.meta.url);
const installed = new Set(existsSync(lister) ? (await import(lister.href)).skillFiles().installed : []);
const dockerfiles = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '*Dockerfile*'], {
  encoding: 'utf8',
});
for (const file of dockerfiles.split('\n').filter((f) => f && existsSync(f) && !installed.has(f))) {
  for (const [, v] of readFileSync(file, 'utf8').matchAll(/^FROM\s+(?:--\S+\s+)*\S*\bnode:(\S+)/gim)) {
    if (/^\d/.test(v)) {
      if (major(v) !== major(pin)) {
        const image = `node:${pin}${/^[\d.]+(-[\w.-]+)?/.exec(v)[1] ?? ''}`;
        fixes.add(
          `image: in the Dockerfile use ${image}@<digest>; the digest: docker buildx imagetools inspect ${image} (line Digest). ` +
            'Also in a Dockerfile copied from a skill. If production runs the version of the image, propose that version for .node-version instead and wait for a yes.',
        );
      }
      expectMajor(file, v);
    } else problems.push(`${file}: node image has no version (${v})`);
  }
}
if (existsSync('.github/workflows')) {
  for (const f of readdirSync('.github/workflows').filter((n) => /\.ya?ml$/.test(n))) {
    const file = `.github/workflows/${f}`;
    for (const [, v] of readFileSync(file, 'utf8').matchAll(/^\s*node-version:\s*["']?([\w.*/-]+)/gm))
      expectMajor(`${file} (prefer node-version-file: .node-version)`, v);
  }
}

for (const p of problems) console.error(`MISMATCH ${p}`);
for (const f of fixes) console.error(`FIX ${f}`);
console.log(`checked: ${seen.join(', ')}; ${problems.length} problem(s)`);
process.exit(problems.length === 0 ? 0 : 1);
