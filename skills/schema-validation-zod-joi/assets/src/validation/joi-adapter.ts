import type { StandardSchemaV1 } from '@standard-schema/spec';

interface JoiLike {
  validate(
    value: unknown,
    options: { abortEarly: boolean; convert: boolean },
  ): { error?: { details: readonly { message: string; path: readonly PropertyKey[] }[] } | undefined; value?: unknown };
}

/**
 * Standard Schema face for Joi below 18, with the defaults a boundary needs: every error, no type coercion.
 * Joi does not infer types, so the caller states the output: fromJoi<User>(schema). The default is unknown.
 * Set convert only for query strings and forms. A schema with .external() rules is not supported.
 */
export function fromJoi<Output = unknown>(schema: JoiLike, { convert = false } = {}): StandardSchemaV1<unknown, Output> {
  return {
    '~standard': {
      version: 1,
      vendor: 'joi',
      validate(value) {
        const result = schema.validate(value, { abortEarly: false, convert });
        if (result.error) return { issues: result.error.details.map(({ message, path }) => ({ message, path })) };
        return { value: result.value as Output };
      },
    },
  };
}
