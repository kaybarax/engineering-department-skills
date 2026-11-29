import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { Response } from 'express';

import { Public } from '../auth/auth.guard.js';

/** Throws, rejects or hangs when the dependency is not usable. */
export type Check = () => Promise<unknown>;
export const READINESS_CHECKS = Symbol('READINESS_CHECKS');

async function within(ms: number, check: Check): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  try {
    await Promise.race([Promise.resolve().then(check), timeout]);
    return true;
  } catch {
    return false; // no error text: it may hold hostnames or credentials
  } finally {
    clearTimeout(timer);
  }
}

@Public()
@Controller('health')
export class HealthController {
  constructor(@Inject(READINESS_CHECKS) private readonly checks: Record<string, Check>) {}

  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready(@Res({ passthrough: true }) res: Response) {
    const results = await Promise.all(
      Object.entries(this.checks).map(async ([name, check]) => [name, await within(2000, check)] as const),
    );
    const ok = results.every(([, up]) => up);
    res.status(ok ? 200 : 503);
    return {
      status: ok ? 'ok' : 'unavailable',
      checks: Object.fromEntries(results.map(([name, up]) => [name, up ? 'up' : 'down'])),
    };
  }
}
