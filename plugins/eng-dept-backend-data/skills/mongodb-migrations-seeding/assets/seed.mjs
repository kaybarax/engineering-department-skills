// node db/seed.mjs minimal|demo|e2e  -> runs db/seeds/<profile>.mjs, which exports `seed(db)`.
// minimal holds reference data and may run anywhere; it must only upsert.
// demo and e2e are refused unless the destructive-operation guard accepts the target.
import { MongoClient } from 'mongodb';
import { assertDisposable } from '../scripts/destructive-guard.mjs';

const profile = process.argv[2];
if (!['minimal', 'demo', 'e2e'].includes(profile)) throw new Error('usage: seed.mjs minimal|demo|e2e');
const { MONGODB_URI, MONGODB_DATABASE } = process.env;
if (!MONGODB_URI || !MONGODB_DATABASE) throw new Error('MONGODB_URI and MONGODB_DATABASE are required');
if (profile !== 'minimal') assertDisposable(MONGODB_URI);

const { seed } = await import(new URL(`./seeds/${profile}.mjs`, import.meta.url).href);
const client = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 5_000 });
try {
  await seed(client.db(MONGODB_DATABASE));
  console.log(`seeded ${profile}`);
} finally {
  await client.close();
}
