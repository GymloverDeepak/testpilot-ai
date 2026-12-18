// Validates req.params / req.query / req.body against Zod schemas. Parsed values
// are put on req.validated ({ params, query, body }); failures become a 400 with field errors.
import ApiError from '../utils/ApiError.js';

export default function validate({ body, params, query } = {}) {
  return (req, res, next) => {
    const errors = [];
    req.validated = {};

    // Params first: an invalid ID makes the body irrelevant.
    for (const [key, schema, value] of [
      ['params', params, req.params],
      ['query', query, req.query],
      ['body', body, req.body],
    ]) {
      if (!schema) continue;
      const result = schema.safeParse(value);
      if (result.success) {
        req.validated[key] = result.data;
      } else {
        errors.push(...result.error.issues.map((issue) => ({ field: issue.path.join('.') || key, message: issue.message })));
        if (key === 'params') break;
      }
    }

    if (errors.length) {
      next(new ApiError(400, errors[0].message, { code: 'VALIDATION_FAILED', errors }));
      return;
    }
    next();
  };
}
