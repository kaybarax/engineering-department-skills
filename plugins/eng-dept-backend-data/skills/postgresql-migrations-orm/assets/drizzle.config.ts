import { defineConfig } from 'drizzle-kit';

// Migrations use the direct (unpooled) connection: DDL, locks and advisory locks need one session.
const url = process.env.DATABASE_DIRECT_URL;
if (!url) throw new Error('DATABASE_DIRECT_URL is required');

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url },
  strict: true,
  verbose: true,
});
