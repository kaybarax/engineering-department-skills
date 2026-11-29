// Decides what the interface shows. The API decides what is allowed, and is tested separately
// with scripts/authz-smoke.mjs.
export const PERMISSIONS = ['health:read', 'audit:read', 'users:read', 'users:write', 'flags:write'] as const;
export type Permission = (typeof PERMISSIONS)[number];

// Every role lists its permissions. No wildcard, no inheritance: a new permission reaches nobody by default.
const ROLES: Readonly<Record<string, readonly Permission[]>> = {
  super_admin: ['health:read', 'audit:read', 'users:read', 'users:write', 'flags:write'],
  ops_engineer: ['health:read', 'audit:read', 'flags:write'],
  support_agent: ['health:read', 'users:read'],
  auditor: ['audit:read'],
};

export function can(roles: readonly string[], permission: Permission): boolean {
  return roles.some((role) => Object.hasOwn(ROLES, role) && ROLES[role]?.includes(permission));
}
