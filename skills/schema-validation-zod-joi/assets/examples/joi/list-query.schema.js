import Joi from 'joi';

// Query values are strings. Joi.number() with convert on would accept " 5 " and "1e2".
const integer = (/** @type {number} */ min, /** @type {number} */ max) =>
  Joi.string()
    .pattern(/^\d{1,9}$/)
    .custom((value, helpers) => {
      const number = Number(value);
      return number >= min && number <= max ? number : helpers.error('any.invalid');
    });

export const listQuerySchema = Joi.object({
  limit: integer(1, 100).default(20),
  after: Joi.string().max(200),
})
  .required()
  .prefs({ abortEarly: false, convert: false });
