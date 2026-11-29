import { HttpException, type PipeTransform } from '@nestjs/common';
import type { StandardSchemaV1 } from '@standard-schema/spec';

import { validationFailure } from '../validation/http-error.js';
import { parseAsync, type ParseOptions } from '../validation/parse.js';

/** @Body(new ParsePipe(userSchema)) body: User, or new ParsePipe(rowsSchema, { maxValues: 50_000 }). The error filter of nestjs-api-bootstrap turns it into the contract body. */
export class ParsePipe<S extends StandardSchemaV1> implements PipeTransform<unknown, Promise<StandardSchemaV1.InferOutput<S>>> {
  private readonly schema: S;
  private readonly options: ParseOptions;

  constructor(schema: S, options: ParseOptions = {}) {
    this.schema = schema;
    this.options = options;
  }

  async transform(value: unknown): Promise<StandardSchemaV1.InferOutput<S>> {
    try {
      return await parseAsync(this.schema, value, this.options);
    } catch (error) {
      const failure = validationFailure(error);
      if (!failure) throw error;
      throw new HttpException({ code: failure.code, message: failure.details.fields }, failure.status);
    }
  }
}
