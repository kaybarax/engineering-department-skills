import { readJson, writeJson } from './store.mjs';

/** search.json: { docs: { "customer:1": { text }, "note:5": { text }, "message:9": { text } }, words: { ann: ["customer:1"] } } */
export function rebuildSearch({ db, dir }) {
  const docs = {};
  for (const c of db.all('SELECT * FROM customers')) if (c.name) docs[`customer:${c.id}`] = { text: [c.name, c.email, c.phone].filter(Boolean).join(' ') };
  for (const n of db.all('SELECT * FROM notes')) docs[`note:${n.id}`] = { text: n.text };
  for (const m of db.all('SELECT * FROM messages')) docs[`message:${m.id}`] = { text: m.text };
  const words = {};
  for (const [id, { text }] of Object.entries(docs)) for (const w of new Set(text.toLowerCase().match(/[\p{L}\p{N}@.+-]+/gu) ?? [])) (words[w] ??= []).push(id);
  writeJson(dir, 'search.json', { docs, words });
}
export const find = (dir, word) => readJson(dir, 'search.json', { words: {} }).words[word.toLowerCase()] ?? [];
