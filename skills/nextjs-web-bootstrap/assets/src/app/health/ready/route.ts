import { connection } from 'next/server';
import { apiBaseUrl } from '@/lib/server/runtime-config';

export async function GET() {
  await connection();
  let ready = false;
  try {
    const response = await fetch(new URL('/health/live', apiBaseUrl()), { cache: 'no-store', signal: AbortSignal.timeout(2000) });
    ready = response.ok;
  } catch {
    // Missing configuration or an unreachable gateway both mean "not ready".
  }
  return Response.json(
    { status: ready ? 'ok' : 'unavailable', checks: { gateway: ready } },
    { status: ready ? 200 : 503, headers: { 'cache-control': 'no-store' } },
  );
}
