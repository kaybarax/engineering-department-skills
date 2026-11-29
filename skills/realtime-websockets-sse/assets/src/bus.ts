import type { Redis } from 'ioredis';

export interface Event {
  id: string;
  data: string;
}
export type Listener = (event: Event) => void;

// Storing and announcing in one script keeps the two in the same order, so a listener can skip
// everything at or below the last ID it has seen without losing messages.
const PUBLISH = `
local id = redis.call('XADD', KEYS[1], 'MAXLEN', '~', ARGV[1], '*', 'd', ARGV[2])
redis.call('EXPIRE', KEYS[1], ARGV[3])
redis.call('PUBLISH', KEYS[1], id .. ' ' .. ARGV[2])
return id`;

export function afterId(a: string, b: string): boolean {
  const [aMs = 0n, aSeq = 0n] = a.split('-').map(BigInt);
  const [bMs = 0n, bSeq = 0n] = b.split('-').map(BigInt);
  return aMs > bMs || (aMs === bMs && aSeq > bSeq);
}

/** Fan-out across replicas with replay. `sub` must be a connection used for nothing else. */
export class RedisBus {
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(
    private readonly pub: Redis,
    private readonly sub: Redis,
    private readonly keep = 1000,
    private readonly keepSeconds = 3600,
  ) {
    sub.on('message', (channel: string, message: string) => {
      const space = message.indexOf(' ');
      const event = { id: message.slice(0, space), data: message.slice(space + 1) };
      for (const listener of this.listeners.get(channel) ?? []) listener(event);
    });
  }

  private key(topic: string): string {
    return `rt:${topic}`;
  }

  async publish(topic: string, payload: unknown): Promise<string> {
    const args = [String(this.keep), JSON.stringify(payload), String(this.keepSeconds)] as const;
    return String(await this.pub.eval(PUBLISH, 1, this.key(topic), ...args));
  }

  /** Replays what came after `lastId` (when given), then delivers live events, each exactly once and in order. */
  async subscribe(topic: string, listener: Listener, lastId?: string): Promise<() => Promise<void>> {
    const key = this.key(topic);
    let seen = lastId ?? '0-0';
    let pending: Event[] | undefined = []; // live events wait here until the replay is done
    const deliver = (event: Event): void => {
      if (!afterId(event.id, seen)) return;
      seen = event.id;
      listener(event);
    };
    const onLive: Listener = (event) => (pending ? void pending.push(event) : deliver(event));

    const set = this.listeners.get(key) ?? new Set();
    this.listeners.set(key, set.add(onLive));
    const unsubscribe = async (): Promise<void> => {
      set.delete(onLive);
      if (set.size === 0 && this.listeners.get(key) === set) {
        this.listeners.delete(key);
        await this.sub.unsubscribe(key);
      }
    };
    try {
      await this.sub.subscribe(key);
      if (lastId) {
        for (const [id, fields] of await this.pub.xrange(key, `(${lastId}`, '+')) deliver({ id, data: fields[1] ?? '' });
      }
    } catch (error) {
      await unsubscribe().catch(() => {});
      throw error;
    }
    for (const event of pending) deliver(event);
    pending = undefined;
    return unsubscribe;
  }

  ping(): Promise<string> {
    return this.pub.ping();
  }
}
