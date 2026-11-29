#!/usr/bin/env node
// Fail if a GitHub App installation holds more than the allowlist.
// Usage: gh api /orgs/ORG/installations --paginate --jq '.installations[] | select(.app_slug=="SLUG")' | node check-app-installation.mjs app-permissions.json
//   (user-owned: an owner copies the JSON from GET /app/installations, which needs the App's own JWT)
import { readFileSync } from 'node:fs';
const allow = JSON.parse(readFileSync(process.argv[2], 'utf8'));
let inst;
try { inst = JSON.parse(readFileSync(0, 'utf8')); } catch { console.error('no installation JSON on stdin'); process.exit(2); }
if (!inst || typeof inst.permissions !== 'object' || inst.permissions === null) { console.error('input has no permissions object'); process.exit(2); }
const rank = { read: 1, write: 2, admin: 3 };
const bad = [];
for (const [name, level] of Object.entries(inst.permissions)) {
  const max = Object.hasOwn(allow.allowed, name) ? rank[allow.allowed[name]] : 0;
  if (!(rank[level] <= max)) bad.push(`permission ${name}:${level}`);
}
for (const e of inst.events ?? []) if (!allow.allowed_events.includes(e)) bad.push(`event ${e}`);
if (inst.repository_selection !== allow.repository_selection) bad.push(`repository_selection ${inst.repository_selection}`);
if (bad.length) { console.error('excess:\n' + bad.join('\n')); process.exit(1); }
console.log('installation within allowlist');
