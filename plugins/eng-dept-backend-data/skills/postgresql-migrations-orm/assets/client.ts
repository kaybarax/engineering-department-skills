import { Pool } from 'pg';

export interface DatabaseConfig {
  /** Pooled URL (DATABASE_URL), already validated by the application's config module. */
  url: string;
  /** DB_POOL_MAX. */
  poolMax: number;
  onIdleError?: (error: Error) => void;
}

/** Takes its settings as a value: only the config module reads the environment. */
export function createDatabase({ url, poolMax, onIdleError = (error) => console.error({ msg: 'idle database connection failed', error: error.message }) }: DatabaseConfig) {
  if (!url) throw new Error('database url is required');
  if (!Number.isInteger(poolMax) || poolMax < 1) throw new Error('database poolMax must be a positive integer');
  // statement_timeout is set on the database role, not here: pg sends it as a startup parameter,
  // which PgBouncer rejects unless ignore_startup_parameters lists it.
  const pool = new Pool({ connectionString: url, max: poolMax, connectionTimeoutMillis: 5_000, idleTimeoutMillis: 30_000 });
  // Without this handler an idle connection dropped by the server crashes the process.
  pool.on('error', onIdleError);

  return {
    pool,
    /** For GET /health/ready: rejects unless the database answers within timeoutMs. */
    async ping(timeoutMs = 2_000): Promise<void> {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => { reject(new Error('database did not answer in time')); }, timeoutMs);
      });
      try {
        await Promise.race([pool.query('SELECT 1'), timeout]);
      } finally {
        clearTimeout(timer);
      }
    },
    close: (): Promise<void> => pool.end(),
  };
}

export type Database = ReturnType<typeof createDatabase>;
