import { z } from 'zod';
import { MAX_CALENDAR_RANGE_DAYS } from '../../utils/time.js';
import { isoDateTimeSchema, uuidSchema } from '../../utils/validation.js';

const rangeFields = {
  from: isoDateTimeSchema,
  to: isoDateTimeSchema,
};

type RangeValue = { from: Date; to: Date };

function validateRange(value: RangeValue, context: z.RefinementCtx): void {
  if (value.from.getTime() >= value.to.getTime()) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['to'],
      message: 'Параметр to должен быть позже параметра from',
    });
    return;
  }

  if (value.to.getTime() - value.from.getTime() > MAX_CALENDAR_RANGE_DAYS * 86_400_000) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['to'],
      message: `Диапазон календаря не должен превышать ${MAX_CALENDAR_RANGE_DAYS} дней`,
    });
  }
}

export const calendarQuerySchema = z
  .object({
    ...rangeFields,
    resourceId: uuidSchema.optional(),
    categoryId: uuidSchema.optional(),
    status: z.enum(['ACTIVE', 'CANCELLED', 'ALL']).default('ACTIVE'),
  })
  .strict()
  .superRefine(validateRange);

export const calendarRangeQuerySchema = z.object(rangeFields).strict().superRefine(validateRange);

export const calendarResourceParamSchema = z.object({
  resourceId: uuidSchema,
});

export type CalendarQuery = z.infer<typeof calendarQuerySchema>;
export type CalendarRangeQuery = z.infer<typeof calendarRangeQuerySchema>;
