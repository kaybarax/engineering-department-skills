import { connection } from 'next/server';
import { publicConfig } from '@/lib/server/runtime-config';

export async function GET() {
  await connection();
  return Response.json(publicConfig(), { headers: { 'cache-control': 'no-store' } });
}
