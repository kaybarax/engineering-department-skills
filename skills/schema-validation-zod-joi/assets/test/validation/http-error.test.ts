import { describe, expect, it } from 'vitest';

import { validationBody, validationFailure } from '../../src/validation/http-error.js';
import { ValidationError } from '../../src/validation/validation-error.js';

describe('validationFailure', () => {
  it('maps a validation error to the contract body', () => {
    const failure = validationFailure(new ValidationError([{ path: 'address.city', message: 'is not valid' }]));
    expect(failure?.status).toBe(422);
    expect(failure && validationBody(failure, 'request-1')).toEqual({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Request is not valid',
        requestId: 'request-1',
        details: { fields: [{ path: 'address.city', message: 'is not valid' }] },
      },
    });
  });

  it('copies only path and message', () => {
    const field = { path: 'password', message: 'is not valid', input: 'hunter2' };
    expect(JSON.stringify(validationFailure(new ValidationError([field])))).not.toContain('hunter2');
  });

  it('ignores every other error', () => {
    expect(validationFailure(new Error('database down'))).toBeUndefined();
    expect(validationFailure({ fields: [] })).toBeUndefined();
  });
});
