// Vitest global setup: a throwaway PostgreSQL per run, or TEST_DATABASE_URL if the caller supplies one.
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';

import { assertTestEnv, assertTestTarget } from './assert-test-target.js';

let container: StartedPostgreSqlContainer | undefined;

export async function setup(): Promise<void> {
  assertTestEnv();
  if (!process.env.TEST_DATABASE_URL) {
    // Use the same major version as production.
    container = await new PostgreSqlContainer('postgres:<verify: production major>-alpine').withDatabase('app_test').start();
    process.env.TEST_DATABASE_URL = container.getConnectionUri();
  }
  const url = assertTestTarget('TEST_DATABASE_URL', process.env.TEST_DATABASE_URL);
  // Apply the project's real migrations here, against `url` only. Throw on failure.
  void url;
}

export async function teardown(): Promise<void> {
  await container?.stop();
}
