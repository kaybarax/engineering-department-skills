export interface FieldError {
  /** Dotted path from the root of the input; empty for the input itself. */
  readonly path: string;
  readonly message: string;
}

/** The only error the validation port throws. Holds paths and rules: no input, no issue objects, no cause. */
export class ValidationError extends Error {
  override readonly name = 'ValidationError';
  readonly fields: readonly FieldError[];

  constructor(fields: readonly FieldError[]) {
    super('Request is not valid');
    this.fields = fields;
  }
}
