import { readJson, writeJson } from './store.mjs';

/** newsletter.json: [{ email, name?, since, opened }] */
export function createNewsletter({ dir }) {
  return {
    subscribe(entry) { writeJson(dir, 'newsletter.json', [...readJson(dir, 'newsletter.json', []), entry]); },
    count: () => readJson(dir, 'newsletter.json', []).length,
  };
}
