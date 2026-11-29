import { type FieldError, ValidationError } from './validation-error.js';

export interface ValidationFailure {
  status: 422;
  code: 'VALIDATION_FAILED';
  message: string;
  details: { fields: FieldError[] };
}

/** Call this first in the existing error handler; undefined means the error is something else. */
export function validationFailure(error: unknown): ValidationFailure | undefined {
  if (!(error instanceof ValidationError)) return undefined;
  const fields = error.fields.map(({ path, message }) => ({ path, message }));
  return { status: 422, code: 'VALIDATION_FAILED', message: error.message, details: { fields } };
}

/** The whole contract body, for handlers that do not build it themselves. */
export function validationBody({ code, message, details }: ValidationFailure, requestId: string) {
  return { error: { code, message, requestId, details } };
}
