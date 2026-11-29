import { connection } from 'next/server';

import { checks, type Check } from '@/lib/server/readiness';

async function passes(check: Check): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), 2500);
  });
  try {
    // Missing configuration throws here too, and means "not ready".
    await Promise.race([check(), timeout]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET() {
  await connection();
  const results = Object.fromEntries(await Promise.all(Object.entries(checks).map(async ([name, check]) => [name, await passes(check)] as const)));
  const ready = Object.values(results).every(Boolean);
  return Response.json(
    { status: ready ? 'ok' : 'unavailable', checks: results },
    { status: ready ? 200 : 503, headers: { 'cache-control': 'no-store' } },
  );
}
