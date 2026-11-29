// Policy decision point: pure, no I/O, default deny. Replace the catalogue with your own.
export const PERMISSIONS = ['items:read', 'items:create', 'items:write', 'members:invite', 'billing:write', 'audit:read'] as const;
export type Permission = (typeof PERMISSIONS)[number];
export const ROLES = ['viewer', 'member', 'admin', 'owner'] as const;
export type Role = (typeof ROLES)[number];

export const GRANTS: Readonly<Record<Role, readonly Permission[]>> = {
  viewer: ['items:read'],
  member: ['items:read', 'items:create', 'items:write'],
  admin: ['items:read', 'items:create', 'items:write', 'members:invite', 'audit:read'],
  owner: PERMISSIONS,
};
// Permissions a role may use only on resources it owns. A resource without ownerId is denied: load it first.
// Creating is a separate permission, because a new resource has no owner yet.
const OWN_ONLY: Partial<Record<Role, readonly Permission[]>> = { member: ['items:write'] };

export interface Actor { id: string; tenantId: string; roles: readonly string[] }
export interface Resource { tenantId: string; ownerId?: string }
export interface Decision { allowed: boolean; reason: string }

const isRole = (r: string): r is Role => (ROLES as readonly string[]).includes(r);

/** `resource` is mandatory: pass { tenantId: actor.tenantId } for collection actions. */
export function can(actor: Actor, action: Permission, resource: Resource): Decision {
  if (!actor.tenantId || actor.tenantId !== resource.tenantId) return { allowed: false, reason: 'tenant_mismatch' };
  for (const role of actor.roles.filter(isRole)) {
    if (!GRANTS[role].includes(action)) continue;
    if (OWN_ONLY[role]?.includes(action) && resource.ownerId !== actor.id) continue;
    return { allowed: true, reason: `role:${role}` };
  }
  return { allowed: false, reason: 'no_grant' };
}

// Audit metadata: an allowlist, so a new secret field is dropped, not stored.
export function sanitizeMetadata(input: Record<string, unknown>, allowed: readonly string[]): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const key of allowed) {
    if (!Object.hasOwn(input, key)) continue;
    const v = input[key];
    if (v === null || typeof v === 'number' || typeof v === 'boolean') out[key] = v;
    else if (typeof v === 'string') out[key] = v.slice(0, 256);
  }
  return out;
}
