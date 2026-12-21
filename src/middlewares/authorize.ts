import type { Role } from '@prisma/client';
import type { RequestHandler } from 'express';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export function authorize(...allowedRoles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(new ForbiddenError('Недостаточно прав для выполнения операции', 'FORBIDDEN'));
      return;
    }

    next();
  };
}

export function requireUser(req: Express.Request): Express.Request['user'] & object {
  if (!req.user) {
    throw new UnauthorizedError();
  }
  return req.user;
}
