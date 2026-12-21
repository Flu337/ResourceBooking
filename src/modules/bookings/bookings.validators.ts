import { z } from 'zod';
import { MAX_BOOKING_DURATION_MINUTES, MIN_BOOKING_DURATION_MINUTES } from '../../utils/time.js';
import {
  isoDateTimeSchema,
  paginationQuerySchema,
  sortOrderSchema,
  uuidSchema,
} from '../../utils/validation.js';

const purposeSchema = z
  .string()
  .trim()
  .min(3, 'Цель бронирования должна содержать минимум 3 символа')
  .max(500, 'Цель бронирования не должна превышать 500 символов');

const durationMinutesSchema = z
  .number()
  .int('Длительность должна быть целым числом минут')
  .min(MIN_BOOKING_DURATION_MINUTES, 'Минимальная длительность бронирования — 15 минут')
  .max(MAX_BOOKING_DURATION_MINUTES, 'Максимальная длительность бронирования — 7 суток');

const participantIdsSchema = z
  .array(uuidSchema)
  .max(100, 'Допустимо не более 100 участников')
  .optional();

export const createBookingSchema = z
  .object({
    resourceId: uuidSchema,
    startAt: isoDateTimeSchema,
    endAt: isoDateTimeSchema.optional(),
    durationMinutes: durationMinutesSchema.optional(),
    purpose: purposeSchema,
    participantIds: participantIdsSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const hasEndAt = value.endAt !== undefined;
    const hasDuration = value.durationMinutes !== undefined;

    if (hasEndAt === hasDuration) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endAt'],
        message: 'Укажите одно из полей: endAt или durationMinutes',
      });
      return;
    }

    if (value.endAt && value.endAt.getTime() <= value.startAt.getTime()) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endAt'],
        message: 'Время окончания должно быть позже времени начала',
      });
    }

    if (value.endAt) {
      const durationMs = value.endAt.getTime() - value.startAt.getTime();
      if (durationMs < MIN_BOOKING_DURATION_MINUTES * 60_000) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endAt'],
          message: 'Минимальная длительность бронирования — 15 минут',
        });
      }
      if (durationMs > MAX_BOOKING_DURATION_MINUTES * 60_000) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endAt'],
          message: 'Максимальная длительность бронирования — 7 суток',
        });
      }
    }
  });

export const updateBookingSchema = z
  .object({
    resourceId: uuidSchema.optional(),
    startAt: isoDateTimeSchema.optional(),
    endAt: isoDateTimeSchema.optional(),
    durationMinutes: durationMinutesSchema.optional(),
    purpose: purposeSchema.optional(),
    participantIds: participantIdsSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (Object.keys(value).length === 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Укажите хотя бы одно поле для изменения',
      });
    }
    if (value.endAt !== undefined && value.durationMinutes !== undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endAt'],
        message: 'Нельзя одновременно передавать endAt и durationMinutes',
      });
    }
    if (value.startAt && value.endAt && value.endAt.getTime() <= value.startAt.getTime()) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endAt'],
        message: 'Время окончания должно быть позже времени начала',
      });
    }
  });

const fromOptional = isoDateTimeSchema.optional();
const toOptional = isoDateTimeSchema.optional();

export const listBookingsQuerySchema = paginationQuerySchema
  .extend({
    resourceId: uuidSchema.optional(),
    categoryId: uuidSchema.optional(),
    organizerId: uuidSchema.optional(),
    participantId: uuidSchema.optional(),
    status: z.enum(['ACTIVE', 'CANCELLED']).optional(),
    from: fromOptional,
    to: toOptional,
    sortBy: z.enum(['startAt', 'endAt', 'createdAt']).default('startAt'),
    sortOrder: sortOrderSchema.default('desc'),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.from && value.to && value.from.getTime() >= value.to.getTime()) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'Параметр to должен быть позже параметра from',
      });
    }
  });

export const upcomingBookingsQuerySchema = paginationQuerySchema
  .extend({
    days: z.coerce.number().int().min(1).max(365).default(30),
  })
  .strict();

export const historyBookingsQuerySchema = paginationQuerySchema.strict();

export const cancelBookingSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(1, 'Причина отмены не должна быть пустой')
      .max(500, 'Причина отмены не должна превышать 500 символов')
      .optional(),
  })
  .strict();

export const addParticipantSchema = z
  .object({
    userId: uuidSchema,
  })
  .strict();

export const bookingIdParamSchema = z.object({
  id: uuidSchema,
});

export const participantParamSchema = z.object({
  id: uuidSchema,
  userId: uuidSchema,
});

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type UpdateBookingInput = z.infer<typeof updateBookingSchema>;
export type ListBookingsQuery = z.infer<typeof listBookingsQuerySchema>;
export type UpcomingBookingsQuery = z.infer<typeof upcomingBookingsQuerySchema>;
export type HistoryBookingsQuery = z.infer<typeof historyBookingsQuerySchema>;
export type CancelBookingInput = z.infer<typeof cancelBookingSchema>;
export type AddParticipantInput = z.infer<typeof addParticipantSchema>;
