// Shared helpers. No dependencies; runs on the Node preinstalled on GitHub-hosted runners (20+).
// At most 39 characters. Managed users carry one `_shortcode` suffix. Nothing here can change a URL path.
export const LOGIN = /^(?=[A-Za-z0-9_-]{1,39}$)[A-Za-z0-9][A-Za-z0-9-]*(?:_[A-Za-z0-9]+)?$/;
export const SHA = /^[0-9a-f]{40}$/;
export const AGENT_BRANCH = /^agent\/issue-[1-9]\d{0,9}-[1-9]\d{0,19}$/;

export function makeApi({ token, repo, base = 'https://api.github.com', fetchImpl = fetch }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) throw new Error('bad repo');
  const call = async (path, accept = 'application/vnd.github+json') => {
    const r = await fetchImpl(`${base}/repos/${repo}${path}`, {
      headers: { authorization: `Bearer ${token}`, accept, 'x-github-api-version': '2022-11-28' },
      redirect: 'error',
    });
    return r;
  };
  return {
    async get(path) {
      const r = await call(path);
      if (!r.ok) throw new Error(`GET ${path}: ${r.status}`);
      return r.json();
    },
    async text(path, accept) {
      const r = await call(path, accept);
      if (!r.ok) throw new Error(`GET ${path}: ${r.status}`);
      return r.text();
    },
    // Every page or an error; never a silent partial answer.
    async all(path, pick = (x) => x, maxPages = 30) {
      const out = [];
      for (let page = 1; page <= maxPages; page++) {
        const r = await call(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
        if (!r.ok) throw new Error(`GET ${path}: ${r.status}`);
        const items = pick(await r.json());
        if (!Array.isArray(items)) throw new Error(`GET ${path}: not a list`);
        out.push(...items);
        if (items.length < 100) return out;
      }
      throw new Error(`GET ${path}: more than ${maxPages} pages`);
    },
    // Trust = a human account that can push. author_association is not enough: MEMBER may have no write access here.
    async trusted(user) {
      if (!user || user.type !== 'User' || !LOGIN.test(user.login ?? '')) return false;
      const r = await call(`/collaborators/${user.login}/permission`);
      if (r.status === 404) return false;
      if (!r.ok) throw new Error(`permission lookup: ${r.status}`);
      const p = await r.json();
      return p.user?.id === user.id && (p.permission === 'admin' || p.permission === 'write');
    },
  };
}

// Remove text a human reviewer cannot see: HTML comments, control, zero-width, bidi and tag characters.
const hide = (t) => t
    .replace(/<!--[\s\S]*?(-->|$)/g, '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f­͏؜ᅟᅠ឴឵᠋-᠏​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ￰-￻]/g, '')
    .replace(/[\u{e0000}-\u{e0fff}\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}]/gu, '');
export function visible(text, max = 20000) {
  let t = String(text ?? '').normalize('NFC');
  // Removing one part can put another together (`<!-<!-- x -->- y -->`), so repeat until nothing changes.
  for (let i = 0; i < 50; i++) {
    const next = hide(t).normalize('NFC');
    if (next === t) return t.slice(0, max);
    t = next;
  }
  return t.replaceAll('<', '').slice(0, max); // nested on purpose: without "<" no comment can open
}

// Agent output shown on GitHub: one code block, so no mentions, links, images or HTML can render.
export function fenced(text, max = 15000) {
  const body = visible(text, max);
  const longest = Math.max(2, ...[...body.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}text\n${body}\n${fence}`;
}

export const limit = (raw, fallback, ceiling) => {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 1 || n > ceiling) throw new Error(`limit out of range: ${raw}`);
  return n;
};
