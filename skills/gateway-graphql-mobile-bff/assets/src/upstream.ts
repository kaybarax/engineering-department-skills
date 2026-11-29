import { GraphQLError } from 'graphql';

export interface UserDto { id: string; name: string }
export interface ItemDto { id: string; title: string; ownerId: string }

const CODES: Record<number, string> = { 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 429: 'RATE_LIMITED' };

/** The only place that knows upstream URLs. Reads only, so a retry is never unsafe. */
export class Upstream {
  constructor(
    private readonly baseUrl: string,
    private readonly forwarded: Record<string, string>,
    private readonly timeoutMs: number,
  ) {}

  async get<T>(path: string): Promise<T> {
    let res: Response;
    try {
      res = await fetch(this.baseUrl + path, {
        headers: this.forwarded,
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      const code = cause instanceof Error && cause.name === 'TimeoutError' ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNREACHABLE';
      throw new GraphQLError('Upstream failed', { extensions: { code } });
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new GraphQLError('Upstream failed', { extensions: { code: CODES[res.status] ?? 'UPSTREAM_ERROR' } });
    }
    return (await res.json()) as T;
  }
}
