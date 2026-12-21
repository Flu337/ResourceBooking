import { Prisma } from '@prisma/client';
import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import {
  AppError,
  BadRequestError,
  BOOKING_CONFLICT_MESSAGE,
  ConflictError,
  isDatabaseConstraintError,
  isExclusionViolation,
  NotFoundError,
  ValidationError,
} from '../utils/errors.js';

interface BodyParserError extends Error {
  status?: number;
  statusCode?: number;
  type?: string;
}

function isBodyParserError(error: unknown): error is BodyParserError {
  return error instanceof Error && ('status' in error || 'statusCode' in error || 'type' in error);
}

function zodDetails(error: ZodError): Array<{ path: string; message: string }> {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

function mapPrismaError(error: unknown): AppError | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return null;
  }

  if (isExclusionViolation(error)) {
    return new ConflictError(BOOKING_CONFLICT_MESSAGE, 'BOOKING_CONFLICT');
  }

  switch (error.code) {
    case 'P2002':
      return new ConflictError(
        'Запись с такими уникальными данными уже существует.',
        'DUPLICATE_ENTRY',
      );
    case 'P2003':
      return new ConflictError(
        'Операция нарушает связи между данными.',
        'RELATED_RECORD_CONSTRAINT',
      );
    case 'P2014':
      return new ConflictError(
        'Операция нарушает связи между данными.',
        'RELATED_RECORD_CONSTRAINT',
      );
    case 'P2025':
      return new NotFoundError('Запись не найдена', 'NOT_FOUND');
    case 'P2000':
    case 'P2011':
    case 'P2012':
      return new ValidationError('Проверьте переданные данные');
    case 'P2004':
      if (isDatabaseConstraintError(error)) {
        return new ConflictError(
          'Операция нарушает ограничения целостности данных.',
          'DATA_CONSTRAINT_VIOLATION',
        );
      }
      return new AppError(500, 'INTERNAL_ERROR', 'Внутренняя ошибка сервера');
    default:
      return null;
  }
}

function serializeError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: env.NODE_ENV === 'development' ? error.stack : undefined,
    };
  }
  return { message: String(error) };
}

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const requestId = typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
  let appError: AppError | null = null;

  if (error instanceof AppError) {
    appError = error;
  } else if (error instanceof ZodError) {
    appError = new ValidationError('Проверьте переданные данные', zodDetails(error));
  } else if (error instanceof Prisma.PrismaClientKnownRequestError) {
    appError = mapPrismaError(error);
  } else if (isBodyParserError(error)) {
    if (error.type === 'entity.parse.failed') {
      appError = new BadRequestError('Некорректный JSON в теле запроса', 'INVALID_JSON');
    } else if (error.type === 'entity.too.large') {
      appError = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Размер тела запроса превышает допустимый');
    } else if (error.status === 400 || error.statusCode === 400) {
      appError = new BadRequestError('Некорректный запрос', 'BAD_REQUEST');
    }
  }

  if (appError) {
    if (appError.statusCode >= 500) {
      logger.error('Request failed with a server error', {
        requestId,
        method: req.method,
        path: req.originalUrl,
        error: serializeError(error),
      });
    }

    res.status(appError.statusCode).json({
      success: false,
      error: {
        code: appError.code,
        message: appError.message,
        ...(appError.details !== undefined ? { details: appError.details } : {}),
        ...(requestId ? { requestId } : {}),
      },
    });
    return;
  }

  logger.error('Unhandled request error', {
    requestId,
    method: req.method,
    path: req.originalUrl,
    error: serializeError(error),
  });

  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Внутренняя ошибка сервера',
      ...(requestId ? { requestId } : {}),
    },
  });
};
