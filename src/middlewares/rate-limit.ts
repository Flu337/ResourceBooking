import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

const windowMs = env.RATE_LIMIT_WINDOW_MINUTES * 60 * 1000;

function limitExceeded() {
  return new AppError(429, 'RATE_LIMIT_EXCEEDED', 'Слишком много запросов. Попробуйте позже.');
}

export const apiRateLimiter = rateLimit({
  windowMs,
  limit: env.RATE_LIMIT_MAX,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => !env.RATE_LIMIT_ENABLED,
  handler: (_req, _res, next) => next(limitExceeded()),
});

export const authRateLimiter = rateLimit({
  windowMs,
  limit: env.AUTH_RATE_LIMIT_MAX,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => !env.RATE_LIMIT_ENABLED,
  handler: (_req, _res, next) => next(limitExceeded()),
});
