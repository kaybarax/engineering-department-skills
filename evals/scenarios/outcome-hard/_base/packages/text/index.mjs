export const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
export const truncate = (s, max) => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);
export function slug(s) {
  return clean(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
