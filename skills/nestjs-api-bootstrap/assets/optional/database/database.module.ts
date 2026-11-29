import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';

import { ENV, type Env } from '../config/env.js';

/** Injection token. Tests replace it, so they never open a connection. */
export const DATABASE_POOL = Symbol('DATABASE_POOL');

@Injectable()
class DatabaseLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}
  onApplicationShutdown(): Promise<void> {
    return this.pool.end();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: DATABASE_POOL,
      inject: [ENV],
      useFactory: (env: Env) => {
        const pool = new Pool({ connectionString: env.DATABASE_URL, max: env.DB_POOL_MAX, connectionTimeoutMillis: 5_000, idleTimeoutMillis: 30_000 });
        // Without this handler an idle connection dropped by the server crashes the process.
        pool.on('error', (error) => console.error(JSON.stringify({ msg: 'idle database connection failed', error: error.message })));
        return pool;
      },
    },
    DatabaseLifecycle,
  ],
  exports: [DATABASE_POOL],
})
export class DatabaseModule {}
