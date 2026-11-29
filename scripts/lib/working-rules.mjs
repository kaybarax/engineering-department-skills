import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RULES_END, RULES_START } from './config.mjs';

const count = (s, sub) => s.split(sub).length - 1;

export function rulesBlock(root) {
  return `${RULES_START}\n${readFileSync(join(root, 'shared', 'working-rules.md'), 'utf8').trim()}\n${RULES_END}`;
}

/** The current block text, null when there are no markers. Throws when the markers are malformed. */
export function findBlock(text) {
  const starts = count(text, RULES_START);
  const ends = count(text, RULES_END);
  if (starts === 0 && ends === 0) return null;
  const a = text.indexOf(RULES_START);
  const b = text.indexOf(RULES_END);
  if (starts !== 1 || ends !== 1 || b < a) throw new Error('working-rules markers are malformed (need exactly one start and one end, in order)');
  return { from: a, to: b + RULES_END.length, text: text.slice(a, b + RULES_END.length) };
}

/** Text with the block inserted or refreshed. Only the block changes. */
export function applyBlock(text, block) {
  const found = findBlock(text);
  if (found) return text.slice(0, found.from) + block + text.slice(found.to);
  const lines = text.split('\n');
  let fence = false;
  let inAnchor = false;
  const anchors = ['## Architecture & Design Pattern Mandate', '## Purpose & When to Use'];
  const anchor = anchors.find((h) => lines.includes(h));
  if (!anchor) throw new Error('no "Architecture & Design Pattern Mandate" or "Purpose & When to Use" section to insert the working rules after');
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*(```|~~~)/.test(lines[i])) fence = !fence;
    if (fence) continue;
    if (inAnchor && /^## /.test(lines[i])) {
      lines.splice(i, 0, block, '');
      return lines.join('\n');
    }
    if (lines[i] === anchor) inAnchor = true;
  }
  return `${text.replace(/\n*$/, '')}\n\n${block}\n`;
}
