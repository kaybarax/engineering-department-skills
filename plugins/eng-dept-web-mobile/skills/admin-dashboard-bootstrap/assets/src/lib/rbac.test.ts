import { expect, test } from 'vitest';
import { can, PERMISSIONS } from './rbac';

// The whole matrix is written out, so any change of access shows up in review.
const EXPECTED: Record<string, readonly string[]> = {
  super_admin: PERMISSIONS,
  ops_engineer: ['health:read', 'audit:read', 'flags:write'],
  support_agent: ['health:read', 'users:read'],
  auditor: ['audit:read'],
  unknown: [],
  constructor: [],
};

test.each(Object.keys(EXPECTED))('%s has exactly its permissions', (role) => {
  expect(PERMISSIONS.filter((p) => can([role], p))).toEqual(EXPECTED[role]);
});

test('no role means no access, and roles add up', () => {
  expect(PERMISSIONS.filter((p) => can([], p))).toEqual([]);
  expect(can(['auditor', 'support_agent'], 'users:read')).toBe(true);
});
