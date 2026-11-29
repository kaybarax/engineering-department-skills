export class GatewayError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

/** Keeps a well-formed client ID, otherwise makes one, so log lines cannot be forged. */
export function requestIdOf(request: Request): string {
  const supplied = request.headers.get('x-request-id') ?? '';
  return /^[\w-]{8,128}$/.test(supplied) ? supplied : crypto.randomUUID();
}

export const errorResponse = (error: GatewayError, requestId: string): Response =>
  Response.json(
    { error: { code: error.code, message: error.message, requestId } },
    { status: error.status, headers: { ...error.headers, 'x-request-id': requestId } },
  );
