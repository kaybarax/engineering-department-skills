import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';
import { APP_CONFIG } from '../config/app-config';
import { SessionService } from '../auth/session.service';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

function toApiError(response: HttpErrorResponse): ApiError {
  const body = (response.error as { error?: Partial<ApiError> } | null)?.error;
  return new ApiError(
    response.status,
    body?.code ?? (response.status === 0 ? 'NETWORK' : 'UNKNOWN'),
    body?.message ?? response.message,
    body?.requestId ?? response.headers.get('x-request-id') ?? undefined,
    body?.details,
  );
}

/**
 * Sends cookies only to our gateway, adds a request id, refreshes once on 401 and maps the error
 * envelope. Tokens stay in HttpOnly cookies, so there is no bearer header here.
 */
export const apiInterceptor: HttpInterceptorFn = (request, next) => {
  const { apiBaseUrl } = inject(APP_CONFIG);
  const session = inject(SessionService);
  const url = new URL(request.url, document.baseURI);
  if (url.origin !== apiBaseUrl || !url.pathname.startsWith('/api/v1/')) return next(request);

  const send = () =>
    next(request.clone({ withCredentials: true, setHeaders: { 'x-request-id': crypto.randomUUID() } }));

  return send().pipe(
    catchError((error: unknown) => {
      const unauthorized = error instanceof HttpErrorResponse && error.status === 401;
      if (!unauthorized || url.pathname.startsWith('/api/v1/auth/')) return throwError(() => error);
      return session.refresh().pipe(switchMap((ok) => (ok ? send() : throwError(() => error))));
    }),
    catchError((error: unknown) =>
      throwError(() => (error instanceof HttpErrorResponse ? toApiError(error) : error)),
    ),
  );
};
