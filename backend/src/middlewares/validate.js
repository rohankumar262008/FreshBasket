const { ApiError } = require('../utils/ApiError');

/**
 * Validates req.body, req.params, and req.query against Zod schemas.
 * Stores validated query on req.validatedQuery to remain Express 5 compatible.
 */
function validate({ body, params, query }) {
  return (req, _res, next) => {
    const details = [];

    if (params) {
      const parsed = params.safeParse(req.params);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          details.push({ location: 'params', field: issue.path.join('.'), message: issue.message });
        }
      } else {
        req.params = parsed.data;
      }
    }

    if (query) {
      const parsed = query.safeParse(req.query);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          details.push({ location: 'query', field: issue.path.join('.'), message: issue.message });
        }
      } else {
        req.validatedQuery = parsed.data;
      }
    }

    if (body) {
      const parsed = body.safeParse(req.body);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          details.push({ location: 'body', field: issue.path.join('.'), message: issue.message });
        }
      } else {
        req.body = parsed.data;
      }
    }

    if (details.length > 0) {
      return next(ApiError.validation('Validation failed', details));
    }

    return next();
  };
}

module.exports = { validate };
