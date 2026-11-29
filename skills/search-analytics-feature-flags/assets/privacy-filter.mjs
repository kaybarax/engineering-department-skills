// Allowlist filter for analytics. Anything not declared here is dropped, so a new field cannot leak by default.
// An event is { name, properties }. rules: enum list, 'boolean', 'integer', or { id: 'prefix_' } for opaque internal IDs.
export const CATALOG = {
  item_created: { essential: false, properties: { item_kind: ['note', 'task'], has_due_date: 'boolean', position: 'integer' } },
};

const ok = (rule, v) => {
  if (Array.isArray(rule)) return rule.includes(v);
  if (rule === 'boolean') return typeof v === 'boolean';
  if (rule === 'integer') return Number.isSafeInteger(v);
  if (rule && typeof rule === 'object' && typeof rule.id === 'string') return typeof v === 'string' && v.startsWith(rule.id) && /^[A-Za-z0-9_-]{1,64}$/.test(v);
  return false; // no free-text rule exists on purpose
};

// Returns the event to send, or null. subjectId must be a pseudonymous ID, never an email or account name.
export function filterEvent(event, { consent, subjectId, catalog = CATALOG, onDrop = () => {} }) {
  const def = Object.hasOwn(catalog, event?.name) ? catalog[event.name] : null;
  if (!def) { onDrop('unknown event'); return null; }
  if (!def.essential && consent?.analytics !== true) return null;
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(subjectId ?? '')) { onDrop('bad subject id'); return null; }
  const properties = {};
  for (const [k, v] of Object.entries(event.properties ?? {})) {
    if (Object.hasOwn(def.properties, k) && ok(def.properties[k], v)) properties[k] = v;
    else onDrop(`property ${Object.hasOwn(def.properties, k) ? k : '(undeclared)'}`); // never log the value
  }
  return { name: event.name, subjectId, properties };
}
