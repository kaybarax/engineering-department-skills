import { describe, expect, it } from 'vitest';
import { can, GRANTS, PERMISSIONS, ROLES, sanitizeMetadata, type Permission, type Role } from './policy.ts';

// Written out by hand. Never derive it from GRANTS: then the test proves nothing.
const EXPECTED: Record<Role, Record<Permission, boolean>> = {
  viewer: { 'items:read': true, 'items:create': false, 'items:write': false, 'members:invite': false, 'billing:write': false, 'audit:read': false },
  member: { 'items:read': true, 'items:create': true, 'items:write': true, 'members:invite': false, 'billing:write': false, 'audit:read': false },
  admin: { 'items:read': true, 'items:create': true, 'items:write': true, 'members:invite': true, 'billing:write': false, 'audit:read': true },
  owner: { 'items:read': true, 'items:create': true, 'items:write': true, 'members:invite': true, 'billing:write': true, 'audit:read': true },
};

describe('role matrix', () => {
  it('covers every role', () => expect(Object.keys(GRANTS).sort()).toEqual([...ROLES].sort()));
  for (const role of ROLES) for (const p of PERMISSIONS) {
    it(`${role} ${p}`, () => {
      const actor = { id: 'u', tenantId: 'A', roles: [role] };
      expect(can(actor, p, { tenantId: 'A', ownerId: 'u' }).allowed).toBe(EXPECTED[role][p]);
      expect(can(actor, p, { tenantId: 'B' })).toEqual({ allowed: false, reason: 'tenant_mismatch' });
    });
  }
});

describe('edges', () => {
  const member = { id: 'u', tenantId: 'A', roles: ['member'] };
  it('member writes only own items', () => {
    expect(can(member, 'items:write', { tenantId: 'A', ownerId: 'u' }).allowed).toBe(true);
    expect(can(member, 'items:write', { tenantId: 'A', ownerId: 'other' }).allowed).toBe(false);
    expect(can(member, 'items:write', { tenantId: 'A' }).allowed).toBe(false); // owner not loaded
    expect(can(member, 'items:create', { tenantId: 'A' }).allowed).toBe(true);
    expect(can({ id: 'u', tenantId: 'A', roles: ['admin'] }, 'items:write', { tenantId: 'A' }).allowed).toBe(true);
  });
  it('denies unknown roles, no roles and prototype names', () => {
    for (const roles of [[], ['root'], ['__proto__'], ['constructor']]) {
      expect(can({ id: 'u', tenantId: 'A', roles }, 'items:read', { tenantId: 'A' }).allowed).toBe(false);
    }
  });
  it('denies an empty tenant even when both are empty', () => {
    expect(can({ id: 'u', tenantId: '', roles: ['owner'] }, 'items:read', { tenantId: '' }).allowed).toBe(false);
  });
  it('drops metadata that is not allowlisted, and nested values', () => {
    expect(sanitizeMetadata({ plan: 'pro', password: 'x', nested: { token: 'y' } }, ['plan', 'nested'])).toEqual({ plan: 'pro' });
  });
});
