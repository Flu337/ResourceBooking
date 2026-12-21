import type { RequestHandler } from 'express';
import { NotFoundError } from '../utils/errors.js';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`Маршрут ${req.method} ${req.originalUrl} не найден`, 'ROUTE_NOT_FOUND'));
};
