// csp-hashes.mjs <build folder>: an NGINX line with the hashes of the inline scripts in the built pages.
// A plain Vite build has none. React Router framework mode writes some into every page.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = process.argv[2];
if (!root) throw new Error('usage: csp-hashes.mjs <build folder>');
const hashes = new Set();
for (const file of readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith('.html'))) {
  for (const [, attributes, code] of readFileSync(path.join(root, file), 'utf8').matchAll(/<script([^>]*)>([^]*?)<\/script>/gi)) {
    if (!/\ssrc=/.test(attributes)) hashes.add(` 'sha256-${createHash('sha256').update(code).digest('base64')}'`);
  }
}
console.log(`set $script_hashes "${[...hashes].join('')}";`);
