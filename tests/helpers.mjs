import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const made = [];
export function tmp(prefix = 'eds-') {
  const d = mkdtempSync(join(tmpdir(), prefix));
  made.push(d);
  return d;
}
process.on('exit', () => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

export const RULES = '## Working Rules\n\n1. Rule one. See `agent-working-agreement` and `engineering-contract`.';
export const BLOCK = `<!-- working-rules:start -->\n${RULES}\n<!-- working-rules:end -->`;

const front = (name, extra = {}) => {
  const meta = { department: 'engineering-foundations', ...extra.meta };
  return [
    '---',
    `name: ${extra.name ?? name}`,
    extra.descriptionLine ?? `description: "Use when testing the tooling of this repository with the fixture skill called ${name}."`,
    ...(extra.top ?? []),
    'metadata:',
    ...Object.entries(meta).map(([k, v]) => `  ${k}: ${v}`),
    '---',
    '',
  ].join('\n');
};

export function standard(name, o = {}) {
  const requires = o.requires ?? 'agent-working-agreement engineering-contract software-engineering-architecture-patterns';
  return `${front(name, { ...o, meta: { requires, ...o.meta } })}
# ${name}

## Purpose & When to Use

Text.

## Architecture & Design Pattern Mandate

Read [patterns](../software-engineering-architecture-patterns/SKILL.md).

${o.block ?? BLOCK}

## Topology & Execution Mode

Text.

## Handoff Contract

- **Next Recommended Skills:** ${o.next ?? '`engineering-contract`'}.

## Prerequisites & Latest-Version Check

Text.

## Inputs to Confirm

Text.

## Step-by-Step Procedure

### Greenfield Path

Text.

### Brownfield Path

Text.

## Owned Files & Environment Contract

${o.owned ?? 'Text.'}

## Verification & Smoke Tests

Text.

## Common Failure Modes & Rollback

Text.

${o.extra ?? ''}
`;
}

export const contract = () => `${front('engineering-contract', { meta: { requires: 'agent-working-agreement' } })}
# Contract

## Port registry (local defaults)

| Port | Owner | Port | Owner |
|---|---|---|---|
| 3000 | Next.js web | 3001 | NestJS API |
`;

/** A small valid copy of this repository with its own scripts. */
export function makeRepo() {
  const root = tmp('eds-repo-');
  cpSync(join(REPO, 'scripts'), join(root, 'scripts'), { recursive: true });
  put(root, 'package.json', '{"name":"x","version":"1.2.3","type":"module"}');
  put(root, 'shared/working-rules.md', `${RULES}\n`);
  putSkill(root, 'agent-working-agreement', `${front('agent-working-agreement')}\n# Agreement\n`);
  putSkill(root, 'engineering-contract', contract());
  putSkill(root, 'software-engineering-architecture-patterns', `${front('software-engineering-architecture-patterns', { meta: { requires: 'agent-working-agreement engineering-contract' } })}\n# Patterns\n\n${BLOCK}\n`);
  putSkill(root, 'demo-skill', standard('demo-skill'));
  put(root, 'skills/demo-skill/scripts/run.sh', '#!/usr/bin/env bash\necho hi\n');
  put(root, 'bundles/demo.json', JSON.stringify({ name: 'demo', description: 'Demo bundle.', skills: ['demo-skill'] }));
  rebuild(root);
  return root;
}

export function put(root, rel, text) {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
}
export const putSkill = (root, name, text) => put(root, `skills/${name}/SKILL.md`, text);
export const read = (root, rel) => readFileSync(join(root, rel), 'utf8');

function exec(cmd, args, env) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', env: { ...process.env, ...env } });
  return { code: r.status, out: r.stdout, err: r.stderr, all: r.stdout + r.stderr };
}
export const validate = (root) => exec('bash', [join(root, 'scripts/validate-skills.sh'), '--root', root]);
export const node = (root, script, ...args) => exec(process.execPath, [join(root, 'scripts', script), ...args]);
export const inst = (root, ...args) => exec('bash', [join(root, 'scripts/install-skills.sh'), ...args]);
export const rebuild = (root) => node(root, 'build-catalog.mjs', '--root', root);
export { exec };
