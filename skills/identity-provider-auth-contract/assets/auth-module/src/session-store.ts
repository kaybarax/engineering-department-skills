// Port for login sessions. Values are already encrypted by the auth module.
export interface SessionStore {
  get(id: string): Promise<string | null>;
  set(id: string, value: string, ttlSeconds: number): Promise<void>;
  delete(id: string): Promise<void>;
  /** Runs `work` while no other request, on any replica, works on this session. */
  exclusive<T>(id: string, work: () => Promise<T>): Promise<T>;
  ping(): Promise<unknown>;
}

/** One process only: sessions are lost on restart and not shared between replicas. */
export class MemorySessionStore implements SessionStore {
  private readonly values = new Map<string, { value: string; expiresAt: number }>();
  private readonly tails = new Map<string, Promise<unknown>>();

  get(id: string): Promise<string | null> {
    const entry = this.values.get(id);
    if (entry && entry.expiresAt > Date.now()) return Promise.resolve(entry.value);
    this.values.delete(id);
    return Promise.resolve(null);
  }
  set(id: string, value: string, ttlSeconds: number): Promise<void> {
    const now = Date.now();
    if (this.values.size >= 10_000) for (const [key, entry] of this.values) if (entry.expiresAt <= now) this.values.delete(key);
    this.values.set(id, { value, expiresAt: now + ttlSeconds * 1000 });
    return Promise.resolve();
  }
  delete(id: string): Promise<void> {
    this.values.delete(id);
    return Promise.resolve();
  }
  exclusive<T>(id: string, work: () => Promise<T>): Promise<T> {
    const run = (this.tails.get(id) ?? Promise.resolve()).then(work, work);
    this.tails.set(id, run);
    const done = () => {
      if (this.tails.get(id) === run) this.tails.delete(id);
    };
    run.then(done, done);
    return run;
  }
  async ping(): Promise<void> {}
}

/** The part of an ioredis client that is used. */
export interface RedisCommands {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ex: 'EX', seconds: number): Promise<unknown>;
  set(key: string, value: string, px: 'PX', ms: number, nx: 'NX'): Promise<unknown>;
  del(key: string): Promise<unknown>;
  eval(script: string, keys: number, key: string, arg: string): Promise<unknown>;
  ping(): Promise<unknown>;
}

const UNLOCK = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0`;

export class RedisSessionStore implements SessionStore {
  private readonly redis: RedisCommands;
  private readonly lockMs: number;
  private readonly waitMs: number;

  /** `lockMs` must exceed the longest refresh (provider and key-set timeouts add up to about 18 s). */
  constructor(redis: RedisCommands, lockMs = 25_000, waitMs = 15_000) {
    this.redis = redis;
    this.lockMs = lockMs;
    this.waitMs = waitMs;
  }
  get(id: string): Promise<string | null> {
    return this.redis.get(`auth-session:${id}`);
  }
  async set(id: string, value: string, ttlSeconds: number): Promise<void> {
    await this.redis.set(`auth-session:${id}`, value, 'EX', ttlSeconds);
  }
  async delete(id: string): Promise<void> {
    await this.redis.del(`auth-session:${id}`);
  }
  async exclusive<T>(id: string, work: () => Promise<T>): Promise<T> {
    const key = `auth-lock:${id}`;
    const owner = crypto.randomUUID();
    const deadline = Date.now() + this.waitMs;
    while (!(await this.redis.set(key, owner, 'PX', this.lockMs, 'NX'))) {
      if (Date.now() > deadline) throw new Error('session is busy');
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    try {
      return await work();
    } finally {
      // If this fails the lock expires on its own; the result of the work must not be lost.
      await this.redis.eval(UNLOCK, 1, key, owner).catch(() => {});
    }
  }
  ping(): Promise<unknown> {
    return this.redis.ping();
  }
}
