import type { Redis } from 'ioredis';
import type { Principal } from './auth/token-verifier.js';

/** Short-lived and single-use, because a WebSocket URL ends up in access logs. */
export class Tickets {
  constructor(
    private readonly redis: Redis,
    private readonly seconds = 30,
  ) {}

  async issue(principal: Principal): Promise<string> {
    const ticket = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
    await this.redis.set(`rt-ticket:${ticket}`, JSON.stringify(principal), 'EX', this.seconds);
    return ticket;
  }

  async redeem(ticket: string): Promise<Principal | undefined> {
    if (!/^[\w-]{43}$/.test(ticket)) return undefined;
    const value = await this.redis.getdel(`rt-ticket:${ticket}`); // read and delete in one step
    return value ? (JSON.parse(value) as Principal) : undefined;
  }
}
