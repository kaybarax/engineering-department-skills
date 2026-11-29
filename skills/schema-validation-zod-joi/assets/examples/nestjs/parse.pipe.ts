import { HttpException, type PipeTransform } from '@nestjs/common';
import type { StandardSchemaV1 } from '@standard-schema/spec';

import { validationFailure } from '../validation/http-error.js';
import { parseAsync } from '../validation/parse.js';

/** @Body(new ParsePipe(userSchema)) body: User. The error filter of nestjs-api-bootstrap turns it into the contract body. */
export class ParsePipe<S extends StandardSchemaV1> implements PipeTransform<unknown, Promise<StandardSchemaV1.InferOutput<S>>> {
  private readonly schema: S;

  constructor(schema: S) {
    this.schema = schema;
  }

  async transform(value: unknown): Promise<StandardSchemaV1.InferOutput<S>> {
    try {
      return await parseAsync(this.schema, value);
    } catch (error) {
      const failure = validationFailure(error);
      if (!failure) throw error;
      throw new HttpException({ code: failure.code, message: failure.details.fields }, failure.status);
    }
  }
}
