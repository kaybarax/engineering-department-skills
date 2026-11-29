// One handler per provider state named in any pact. Each prepares data in the provider's TEST datastore.
// Call assertTestTarget (vitest-jest-unit-integration-testing) before writing.
export const stateHandlers = {
  'order 42 exists': async () => { throw new Error('replace: insert order 42'); },
  'order 99 does not exist': async () => { throw new Error('replace: delete order 99'); },
};
