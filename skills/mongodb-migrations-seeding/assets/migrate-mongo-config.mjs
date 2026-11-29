// npx migrate-mongo <status|up|down|create> -f db/migrate-mongo-config.mjs
const required = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

export default {
  mongodb: {
    url: required('MONGODB_URI'),
    databaseName: required('MONGODB_DATABASE'),
    // No socketTimeoutMS: a long index build would be cut off client-side while the server carries on.
    options: { maxPoolSize: 5, serverSelectionTimeoutMS: 5_000 },
  },
  migrationsDir: 'db/migrations',
  changelogCollectionName: 'migrations_changelog',
  // The lock is check-then-insert, so it only catches most overlaps: still run migrations as one job.
  lockCollectionName: 'migrations_changelog_lock',
  lockTtl: 3_600, // seconds; must exceed the longest migration. 0 turns the lock off.
  migrationFileExtension: '.mjs',
  // true would not reject edited files: it would run them again. check-migrations.mjs detects edits.
  useFileHash: false,
  moduleSystem: 'esm',
};
