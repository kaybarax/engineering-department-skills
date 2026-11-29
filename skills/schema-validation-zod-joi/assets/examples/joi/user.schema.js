import Joi from 'joi';

// Joi defaults stop at the first error, turn "30" into 30 and accept undefined. A boundary needs the opposite.
export const userSchema = Joi.object({
  email: Joi.string().email({ tlds: false }).max(254).required(),
  password: Joi.string().min(12).max(128).pattern(/\d/).required(),
  age: Joi.number().integer().min(0).max(150).required(),
  tags: Joi.array().items(Joi.string().min(1).max(30)).max(10).required(),
  address: Joi.object({
    city: Joi.string().min(1).max(100).required(),
    country: Joi.string()
      .pattern(/^[A-Z]{2}$/)
      .required(),
  }).required(),
})
  .required()
  .prefs({ abortEarly: false, convert: false });
