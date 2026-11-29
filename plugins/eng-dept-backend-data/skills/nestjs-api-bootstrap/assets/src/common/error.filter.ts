import { Catch, HttpException, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Request, Response } from 'express';

const CODES: Record<number, string> = {
  400: 'BAD_REQUEST', 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT',
  413: 'BODY_TOO_LARGE', 422: 'VALIDATION_FAILED', 429: 'RATE_LIMITED', 503: 'UNAVAILABLE',
};

/** Errors of body-parser and the router (malformed JSON or path, body too large): their messages quote the request. */
const unparsed = (error: unknown): boolean =>
  error instanceof URIError || (typeof error === 'object' && error !== null && (error as { expose?: unknown }).expose === true);
const parseMessage = (status: number) => (status === 413 ? 'Body too large' : 'Request could not be parsed');

/** Every error leaves in the contract shape; unknown errors are logged and never described to the client. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ErrorFilter.name);

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const requestId = http.getRequest<Request>().header('x-request-id') ?? '';
    if (res.headersSent) return void res.end();

    let status = 500;
    let code = 'INTERNAL';
    let message = 'Internal error';
    let details: Record<string, unknown> | undefined;
    if (error instanceof HttpException) {
      status = error.getStatus();
      code = CODES[status] ?? `HTTP_${status}`;
      const body = error.getResponse() as string | { message?: string | (string | { path: string; message: string })[]; code?: string };
      if (status < 500 || status === 503) message = unparsed(error.cause) ? parseMessage(status) : error.message;
      if (typeof body === 'object') {
        if (typeof body.code === 'string') code = body.code;
        if (Array.isArray(body.message)) {
          message = 'Request is not valid';
          details = { fields: body.message.map((m) => (typeof m === 'string' ? { path: '', message: m } : { path: m.path, message: m.message })) };
        }
      }
    } else if (unparsed(error)) {
      status = (error as { status?: number }).status ?? 400;
      code = CODES[status] ?? `HTTP_${status}`;
      message = parseMessage(status);
    }
    if (status >= 500 && status !== 503) {
      this.logger.error({ requestId, error: error instanceof Error ? error.stack : String(error) });
    }
    if (status === 401) res.setHeader('www-authenticate', 'Bearer');
    res.status(status).json({ error: { code, message, requestId, ...(details && { details }) } });
  }
}
