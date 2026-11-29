// Prisma 7: the CLI reads its connection from here, not from schema.prisma.
import { defineConfig } from 'prisma/config';

const url = process.env.DATABASE_DIRECT_URL;
if (!url) throw new Error('DATABASE_DIRECT_URL is required');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url },
});
