import { Prisma } from '@prisma/client';

export const BOOKING_CONFLICT_MESSAGE =
  'Ресурс уже забронирован на выбранное время. Выберите другой интервал.';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export class BadRequestError extends AppError {
  constructor(message: string, code = 'BAD_REQUEST', details?: unknown) {
    super(400, code, message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Требуется авторизация', code = 'UNAUTHORIZED', details?: unknown) {
    super(401, code, message, details);
  }
}

export class ForbiddenError extends AppError {
  constructor(
    message = 'Недостаточно прав для выполнения операции',
    code = 'FORBIDDEN',
    details?: unknown,
  ) {
    super(403, code, message, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Запись не найдена', code = 'NOT_FOUND', details?: unknown) {
    super(404, code, message, details);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, code = 'CONFLICT', details?: unknown) {
    super(409, code, message, details);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Проверьте переданные данные', details?: unknown) {
    super(422, 'VALIDATION_ERROR', message, details);
  }
}

export function isExclusionViolation(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }

  const meta = error.meta as Record<string, unknown> | undefined;
  const databaseError = typeof meta?.database_error === 'string' ? meta.database_error : '';
  const message = `${error.message} ${databaseError}`;

  return (
    error.code === 'P2004' &&
    (message.includes('23P01') ||
      message.includes('bookings_no_overlapping_active') ||
      message.includes('exclusion'))
  );
}

export function isDatabaseConstraintError(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }

  const meta = error.meta as Record<string, unknown> | undefined;
  const databaseError = typeof meta?.database_error === 'string' ? meta.database_error : '';
  return error.code === 'P2004' && /23(5\d\d|6\d\d)/.test(`${error.message} ${databaseError}`);
}
