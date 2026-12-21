import { z } from 'zod';
import {
  booleanQuerySchema,
  paginationQuerySchema,
  sortOrderSchema,
  uuidSchema,
} from '../../utils/validation.js';

export const notificationTypes = [
  'BOOKING_CREATED',
  'BOOKING_UPDATED',
  'BOOKING_CANCELLED',
  'BOOKING_PARTICIPANT_ADDED',
  'BOOKING_PARTICIPANT_REMOVED',
] as const;

export const listNotificationsQuerySchema = paginationQuerySchema
  .extend({
    unreadOnly: booleanQuerySchema.default('false'),
    type: z.enum(notificationTypes).optional(),
    sortOrder: sortOrderSchema.default('desc'),
  })
  .strict();

export const notificationIdParamSchema = z.object({
  id: uuidSchema,
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;
