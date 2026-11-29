// Reads which tests ran, failed and were skipped, from a JUnit report or TAP output.
// Returns { run, skipped, failed: [identifier, ...] } or null when the input is missing, truncated or holds no test.

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&');
const tidy = (s) => s.replace(/\s+/g, ' ').trim();

export function parseJUnit(text) {
  const xml = text.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  if (!/<\/testsuites?>\s*$/.test(xml)) return null;
  const out = { run: 0, skipped: 0, failed: [] };
  for (const m of xml.matchAll(/<testcase\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const attr = (k) => decode(new RegExp(`\\b${k}="([^"]*)"`).exec(m[1])?.[1] ?? '');
    if (/<skipped\b/.test(m[3] ?? '')) { out.skipped += 1; continue; }
    out.run += 1;
    if (/<(failure|error)\b/.test(m[3] ?? '')) out.failed.push(tidy([attr('file'), attr('classname'), attr('name')].filter(Boolean).join(' :: ')) || '(unnamed test)');
  }
  return out.run + out.skipped > 0 ? sorted(out) : null;
}

/** Counts leaf tests. A parent counts only when it fails although none of its children did. */
export function parseTap(text, dir = '') {
  const lines = text.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/);
  const out = { run: 0, skipped: 0, failed: [] };
  const open = []; // open subtests: { indent, name, children, failedChild }
  let plan = null;
  let top = 0;
  for (const l of lines) {
    if (/^Bail out!/.test(l)) return null;
    const p = /^1\.\.(\d+)/.exec(l);
    if (p) { plan = (plan ?? 0) + Number(p[1]); continue; }
    const s = /^( *)# Subtest: (.*)$/.exec(l);
    if (s) {
      while (open.length && open.at(-1).indent >= s[1].length) open.pop();
      open.push({ indent: s[1].length, name: s[2], children: 0, failedChild: false });
      continue;
    }
    const m = /^( *)(not )?ok\b(?:\s+\d+)?(?:\s+-)?\s*(.*)$/.exec(l);
    if (!m) continue;
    const indent = m[1].length;
    const d = /^(.*?)(?:\s+(?<!\\)#\s*(SKIP|TODO)\b.*)?$/i.exec(m[3]);
    while (open.length && open.at(-1).indent > indent) open.pop();
    const self = open.length && open.at(-1).indent === indent ? open.pop() : null;
    const parents = open.filter((x) => x.indent < indent);
    if (indent === 0) top += 1;
    if (parents.length) parents.at(-1).children += 1;
    const id = tidy([...parents.map((x) => x.name), d[1]].join(' > ').replaceAll('\\#', '#').replaceAll(dir ? `${dir}/` : '\0', '')) || '(unnamed test)';
    if (d[2]) { out.skipped += 1; continue; }
    if (m[2]) for (const x of parents) x.failedChild = true;
    if (self?.children && !(m[2] && !self.failedChild)) continue;
    out.run += 1;
    if (m[2]) out.failed.push(id);
  }
  if (plan === null || top !== plan || out.run + out.skipped === 0) return null;
  return sorted(out);
}
const sorted = (o) => ({ run: o.run, skipped: o.skipped, failed: [...o.failed].sort() });

/** Items of a that b does not have, counting repeats: the same name failing twice needs two entries. */
export function multisetExtra(a, b) {
  const left = new Map();
  for (const x of b) left.set(x, (left.get(x) ?? 0) + 1);
  return a.filter((x) => { const n = left.get(x) ?? 0; if (n) left.set(x, n - 1); return !n; });
}
