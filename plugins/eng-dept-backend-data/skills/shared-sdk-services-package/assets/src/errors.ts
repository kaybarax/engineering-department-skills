/** `status` is 0 when no response arrived. */
export class ApiError extends Error {
  override readonly name: string = 'ApiError';
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    readonly details?: Record<string, unknown>,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** Accepts the contract error body and survives anything else, such as a proxy's HTML page. */
export async function toApiError(response: Response): Promise<ApiError> {
  const requestId = response.headers.get('x-request-id') ?? undefined;
  let error: Record<string, unknown> = {};
  try {
    const body: unknown = JSON.parse(await response.text());
    const inner = (body as { error?: unknown } | null)?.error;
    if (typeof inner === 'object' && inner !== null) error = inner as Record<string, unknown>;
  } catch {
    // not JSON
  }
  const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
  const details = typeof error['details'] === 'object' && error['details'] !== null ? (error['details'] as Record<string, unknown>) : undefined;
  return new ApiError(
    response.status,
    text(error['code']) ?? `HTTP_${response.status}`,
    text(error['message']) ?? `Request failed with status ${response.status}`,
    text(error['requestId']) ?? requestId,
    details,
  );
}
