// node --test csp-hashes.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';

const tool = join(import.meta.dirname, '../assets/container/csp-hashes.mjs');
const made = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
const hash = (code) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`;
function run(pages, ...args) {
  const root = mkdtempSync(join(tmpdir(), 'csp-'));
  made.push(root);
  for (const [file, html] of Object.entries(typeof pages === 'string' ? { 'index.html': pages } : pages)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), html);
  }
  const r = spawnSync(process.execPath, [tool, root, ...args], { encoding: 'utf8' });
  return { status: r.status, out: r.stdout.trim(), err: r.stderr };
}
const line = (...codes) => `set $script_hashes "${codes.map((c) => ` ${hash(c)}`).join('')}";`;
const hashed = (html, ...codes) => assert.equal(run(html).out, line(...codes));
const blocked = (html, csp = "script-src 'self'") => run(html, '--check', csp);

test('no inline script: an empty list', () => hashed('<script type="module" src="/assets/a.js"></script>'));
test('each inline script of each page, once', () => {
  assert.equal(run({ 'a.html': '<script>1</script><script async>2</script>', 'b/index.html': '<SCRIPT>1</SCRIPT>', 'c.js': '<script>3</script>' }).out, line('1', '2'));
});
test('line endings as the browser sees them', () => {
  hashed('<script>\r\na\r\nb\rc\n</script>', '\na\nb\nc\n');
});
test('end tags as the browser reads them', () => {
  hashed('<script>1</script ><script>2</script\n><script>3</script/><script>4</SCRIPT x="y"><script>5</scripty>6</script>', '1', '2', '3', '4', '5</scripty>6');
});
test('src is an attribute, not text in another one', () => {
  hashed('<script data-a=" src=x">1</script><script data-src="x">2</script><script data-a=">">3</script>', '1', '2', '3');
  hashed('<script\nsrc="/a.js">x</script><script/src=/a.js>x</script><script async src>x</script><script SRC = "/a.js">x</script><script data-a="x"src="/a.js">x</script>');
});
test('text that only looks like a script is not one', () => {
  hashed('<!-- <script>1</script> --><scripty>2</scripty><p title="<script>3</script>">x</p><textarea><script>4</script></textarea><title><script>5</script></title>');
});
test('characters outside ASCII', () => hashed('<script>"é – 日本"</script>', '"é – 日本"'));

test('check: what the CSP allows passes', () => {
  const r = blocked('<script>1</script><script src="/a.js"></script>', `script-src 'self' ${hash('1')}`);
  assert.deepEqual([r.status, r.out], [0, '']);
});
test('check: a script that is not listed fails', () => {
  const r = blocked({ 'x/index.html': '<script>1</script >' });
  assert.equal(r.status, 1);
  assert.match(r.out, /^x\/index\.html: inline script 'sha256-/);
});
test('check: inline styles and event handlers fail, however they are written', () => {
  for (const html of ['<style>a{}</style>', '<style media=print>a{}</style>', '<p style="a">', '<p\nonclick="x">', '<p/onclick=x>', '<img alt="a"onload = x>', "<p title='>' ONCLICK=x>", '<body onload>', '<svg><a style=x /></svg>']) {
    assert.equal(blocked(html).status, 1, html);
  }
});
test('check: the same words in text, values, scripts and comments are fine', () => {
  for (const html of ['<meta content="we are online=yes and on time">', '<p title=" onclick=x style=y">', "<p title='<style>'>", '<p>a onclick=x</p>', '<p>1 < 2 onclick=x</p>', '<!-- <style> <p onclick=x> -->', '<p data-onclick=x data-style=y>', '<script src=/a.js>"<p onclick=x><style>"</script>', '<textarea> <p onclick=x> </textarea>', '<p once-only=x on-line=x>']) {
    assert.deepEqual(blocked(html), { status: 0, out: '', err: '' }, html);
  }
});
test('refuses: no folder, no page, no policy, unknown arguments', () => {
  assert.notEqual(spawnSync(process.execPath, [tool]).status, 0);
  assert.notEqual(run({ 'a.js': 'x' }).status, 0);
  assert.notEqual(run('<p>', '--check').status, 0);
  assert.notEqual(run('<p>', '--check', '').status, 0);
  assert.notEqual(run('<p>', '--chek', 'x').status, 0);
});
