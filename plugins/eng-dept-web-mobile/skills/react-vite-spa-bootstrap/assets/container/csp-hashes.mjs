// The inline scripts of the built pages and the CSP. A plain Vite build has none; React Router framework mode writes some.
//   csp-hashes.mjs <build folder>                  an NGINX line with the hashes of the inline scripts
//   csp-hashes.mjs <build folder> --check <CSP>    lists what that CSP blocks in the pages; exit 1 if there is any
// It reads HTML the way browsers do where that changes the answer: line endings, end tags, quoted values, comments.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const [root, option, csp] = process.argv.slice(2);
if (!root || (option !== undefined && (option !== '--check' || !csp))) {
  console.error('usage: csp-hashes.mjs <build folder> [--check <CSP>]');
  process.exit(2);
}

const NAME = '[a-z][^\\s/>]*';
const ATTRIBUTE = /([^\s/>=][^\s/>=]*)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>"'][^\s>]*)?)?/g;
// A comment, an end tag, or a start tag whose quoted values may hold ">".
const MARKUP = new RegExp(`<!--(?:-?>|[^]*?--!?>)|</${NAME}[^>]*>|<(${NAME})((?:[^>=]|=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'>]|(?=>)))*)>`, 'gi');
/** Their content is text up to the matching end tag. */
const RAW = new Set(['script', 'style', 'textarea', 'title', 'iframe', 'noembed', 'noframes', 'xmp']);

function elements(source) {
  const html = source.replace(/\r\n?/g, '\n');
  const found = [];
  MARKUP.lastIndex = 0;
  for (let match; (match = MARKUP.exec(html)); ) {
    if (!match[1]) continue;
    const name = match[1].toLowerCase();
    const attributes = new Set([...match[2].matchAll(ATTRIBUTE)].map((a) => a[1].toLowerCase()));
    let text = '';
    if (RAW.has(name)) {
      const start = MARKUP.lastIndex;
      const end = html.slice(start).search(new RegExp(`</${name}(?=[\\s/>])`, 'i'));
      text = html.slice(start, end < 0 ? undefined : start + end);
      MARKUP.lastIndex = start + text.length;
    }
    found.push({ name, attributes, text });
  }
  return found;
}

const pages = readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith('.html')).sort();
if (pages.length === 0) throw new Error(`no page in ${root}`);
const hashes = new Set();
const blocked = [];
for (const page of pages) {
  for (const { name, attributes, text } of elements(readFileSync(path.join(root, page), 'utf8'))) {
    if (name === 'script' && !attributes.has('src')) {
      const hash = `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
      hashes.add(hash);
      if (!csp?.includes(hash)) blocked.push(`${page}: inline script ${hash}`);
    }
    if (name === 'style') blocked.push(`${page}: <style>`);
    for (const attribute of attributes) if (/^(on[a-z]+|style)$/.test(attribute)) blocked.push(`${page}: ${attribute}= on <${name}>`);
  }
}
if (option) {
  for (const problem of blocked) console.log(problem);
  process.exitCode = blocked.length > 0 ? 1 : 0;
} else {
  console.log(`set $script_hashes "${[...hashes].map((hash) => ` ${hash}`).join('')}";`);
}
