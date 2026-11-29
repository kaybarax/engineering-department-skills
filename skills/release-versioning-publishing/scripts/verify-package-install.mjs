#!/usr/bin/env node
// Packs a package, inspects the tarball, installs it into an empty project and imports every export.
// Nothing is published. Run after the build.
// Usage: node verify-package-install.mjs <package-dir>...     exit 0 clean, 1 problems, 2 cannot run
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dirs = process.argv.slice(2);
if (dirs.length === 0 || dirs[0] === '--help') { console.error('usage: verify-package-install.mjs <package-dir>...'); process.exit(2); }
const problems = [];
const root = process.cwd();
const usesPnpm = existsSync(path.join(root, 'pnpm-lock.yaml'));
const FORBIDDEN = /(^|\/)(\.env(\..*)?|\.npmrc|\.yarnrc\.yml|\.git|id_(rsa|ed25519)|[^/]*\.(pem|key|p12|pfx|keystore|jks)|terraform\.tfstate.*)$|\.(test|spec|e2e)\.[cm]?[jt]sx?$/;

const allFiles = (dir, base = dir) => readdirSync(dir).flatMap((n) => {
  const p = path.join(dir, n);
  return statSync(p).isDirectory() ? allFiles(p, base) : [path.relative(base, p)];
});
function targets(value) {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(targets);
  return value && typeof value === 'object' ? Object.values(value).flatMap(targets) : [];
}

for (const dir of dirs) {
  const work = mkdtempSync(path.join(tmpdir(), 'pack-'));
  const fail = (m) => problems.push(`${dir}: ${m}`);
  try {
    const source = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
    if (source.private) { fail('is private; not publishable'); continue; }
    if (usesPnpm) execFileSync('pnpm', ['pack', '--pack-destination', work], { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
    else execFileSync('npm', ['pack', '--silent', '--pack-destination', work], { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
    const tgz = readdirSync(work).find((f) => f.endsWith('.tgz'));
    if (!tgz) { fail('no tarball was produced'); continue; }
    const out = path.join(work, 'out');
    mkdirSync(out);
    execFileSync('tar', ['-xzf', path.join(work, tgz), '-C', out]);
    const pkgDir = path.join(out, 'package');
    const pkg = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
    const files = allFiles(pkgDir);

    for (const f of files) if (FORBIDDEN.test(f)) fail(`tarball contains ${f}`);
    for (const k of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
      for (const [n, v] of Object.entries(pkg[k] ?? {})) {
        if (/^(workspace|catalog|file|link|portal):/.test(v)) fail(`${k}.${n} is "${v}"`);
      }
    }
    for (const k of ['name', 'version', 'license', 'repository', 'files']) if (!pkg[k]) fail(`package.json has no "${k}"`);
    const refs = [pkg.main, pkg.module, pkg.types, ...targets(pkg.exports), ...targets(pkg.bin)].filter(Boolean);
    for (const r of refs) {
      const rel = path.normalize(r);
      if (r.includes('*')) {
        if (!files.some((f) => f.startsWith(rel.split('*')[0]))) fail(`export pattern ${r} matches no file`);
      } else if (!files.includes(rel)) fail(`package.json points to ${r}, which is not in the tarball`);
    }
    const isSubpathMap = pkg.exports && typeof pkg.exports === 'object' && Object.keys(pkg.exports).every((k) => k.startsWith('.'));
    const subpaths = isSubpathMap ? Object.keys(pkg.exports).filter((k) => !k.includes('*') && pkg.exports[k] !== null) : pkg.exports || pkg.main || files.includes('index.js') ? ['.'] : [];
    if (subpaths.length === 0 && !pkg.bin) fail('nothing to import and no bin');

    const app = path.join(work, 'app');
    mkdirSync(app);
    writeFileSync(path.join(app, 'package.json'), '{"name":"clean-room","private":true}');
    const inst = spawnSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', path.join(work, tgz)], { cwd: app, encoding: 'utf8' });
    if (inst.status !== 0) { fail(`clean install failed:\n${inst.stderr.trim()}`); continue; }
    for (const s of subpaths) {
      const spec = pkg.name + s.slice(1);
      const value = isSubpathMap ? pkg.exports[s] : pkg.exports;
      const t = targets(value).filter((x) => !/\.d\.[cm]?ts$/.test(x));
      const code = t.length ? t.some((x) => /\.[cm]?js$/.test(x)) : true;
      if (!code) continue; // json, css and similar: existence was checked above
      const run = (flag, src) => spawnSync(process.execPath, [`--input-type=${flag}`, '-e', src], { cwd: app, encoding: 'utf8' });
      const esm = run('module', `const m = await import(${JSON.stringify(spec)}); if (Object.keys(m).length === 0) throw new Error('no exports');`);
      if (esm.status !== 0) fail(`import ${spec}: ${esm.stderr.trim().split('\n').find((l) => /Error/.test(l)) ?? esm.stderr.trim()}`);
      if (value && JSON.stringify(value).includes('"require"')) {
        const cjs = run('commonjs', `require(${JSON.stringify(spec)})`);
        if (cjs.status !== 0) fail(`require ${spec}: ${cjs.stderr.trim().split('\n').find((l) => /Error/.test(l)) ?? cjs.stderr.trim()}`);
      }
    }
    if (!problems.some((p) => p.startsWith(`${dir}: `))) console.log(`OK ${pkg.name}@${pkg.version}: ${files.length} files, ${subpaths.length} export(s) imported`);
  } catch (e) {
    fail(e.message);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
for (const p of problems) console.error(`FAIL ${p}`);
process.exit(problems.length ? 1 : 0);
