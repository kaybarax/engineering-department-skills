import { homedir, userInfo } from 'node:os';

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Removes home paths, temp paths, the user name, mail addresses, ids and things that look like a token. */
export function redactText(text, { home = homedir(), user = userInfo().username, root } = {}) {
  let t = String(text);
  if (root) t = t.replace(new RegExp(`(/private)?${escape(root.replace(/^\/private/, ''))}`, 'g'), '<project>');
  t = t.replace(new RegExp(escape(home), 'g'), '~')
    .replace(/(\/private)?\/var\/folders\/[^\s'"]*/g, '<tmp>')
    .replace(/(\/private)?\/tmp\/claude-\d+[^\s'"]*/g, '<tmp>')
    .replace(/[A-Za-z0-9._%+-]+@(?!example\.test)[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, '<email>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>')
    .replace(/\b(sk|ghp|gho|github_pat|xox[abp]|AIza|ya29|AKIA)[-_A-Za-z0-9.]{12,}/g, '<token>')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_.-]+/g, '<token>');
  return user.length > 2 ? t.replace(new RegExp(`(?<![A-Za-z0-9])${escape(user)}(?![A-Za-z0-9])`, 'gi'), '<user>') : t;
}
export function redact(value, o) {
  if (typeof value === 'string') return redactText(value, o);
  if (Array.isArray(value)) return value.map((v) => redact(v, o));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v, o)]));
  return value;
}
