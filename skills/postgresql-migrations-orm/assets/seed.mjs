// node db/seed.mjs minimal|demo|e2e  -> runs db/seeds/<profile>.mjs, which exports `seed(client)`.
// minimal holds reference data and may run anywhere; it must only upsert.
// demo and e2e are refused unless the destructive-operation guard accepts the target.
import pg from 'pg';

import { assertDisposable } from '../scripts/destructive-guard.mjs';

const profile = process.argv[2];
if (!['minimal', 'demo', 'e2e'].includes(profile)) throw new Error('usage: seed.mjs minimal|demo|e2e');
const url = process.env.DATABASE_DIRECT_URL;
if (!url) throw new Error('DATABASE_DIRECT_URL is required');
if (profile !== 'minimal') assertDisposable(url);

const { seed } = await import(new URL(`./seeds/${profile}.mjs`, import.meta.url).href);
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query('BEGIN');
  await seed(client);
  await client.query('COMMIT');
  console.log(`seeded ${profile}`);
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
