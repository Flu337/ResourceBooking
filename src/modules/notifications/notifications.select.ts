import type { Prisma } from '@prisma/client';

export const notificationSelect = {
  id: true,
  bookingId: true,
  type: true,
  title: true,
  message: true,
  data: true,
  isRead: true,
  readAt: true,
  createdAt: true,
} satisfies Prisma.NotificationSelect;

export type NotificationView = Prisma.NotificationGetPayload<{
  select: typeof notificationSelect;
}>;
