import type { Request, RequestHandler } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';
import { ValidationError } from '../utils/errors.js';

type RequestSource = 'body' | 'query' | 'params';

interface ValidationSchemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

function formatIssues(error: ZodError): Array<{ path: string; message: string }> {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req, _res, next) => {
    try {
      const validated = { ...(req.validated ?? {}) };

      (Object.keys(schemas) as RequestSource[]).forEach((source) => {
        const schema = schemas[source];
        if (!schema) return;

        const rawValue = source === 'body' ? (req.body ?? {}) : req[source];
        validated[source] = schema.parse(rawValue);
      });

      req.validated = validated;
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        next(new ValidationError('Проверьте переданные данные', formatIssues(error)));
        return;
      }
      next(error);
    }
  };
}

export function getValidated<T>(req: Request, source: RequestSource): T {
  const value = req.validated?.[source];
  if (value === undefined) {
    throw new Error(`Validated ${source} is not available for ${req.method} ${req.originalUrl}`);
  }
  return value as T;
}
