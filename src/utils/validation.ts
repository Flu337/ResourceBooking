import { z } from 'zod';
import { normalizeName } from './format.js';

export const uuidSchema = z.string().uuid('Некорректный идентификатор');

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const sortOrderSchema = z.enum(['asc', 'desc']);

export const isoDateTimeSchema = z
  .string()
  .datetime({
    offset: true,
    message: 'Ожидается дата и время в формате ISO 8601 с часовым поясом',
  })
  .transform((value) => new Date(value));

export const idParamSchema = z.object({
  id: uuidSchema,
});

export const optionalTrimmedString = (maxLength: number) =>
  z
    .string()
    .trim()
    .min(1, 'Значение не должно быть пустым')
    .max(maxLength, `Допустимо не более ${maxLength} символов`)
    .transform(normalizeName)
    .nullable()
    .optional();

export const booleanQuerySchema = z
  .enum(['true', 'false'], {
    errorMap: () => ({ message: 'Ожидается значение true или false' }),
  })
  .transform((value) => value === 'true');
