import type { NotificationType, Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../lib/prisma.js';
import type { ListNotificationsQuery } from './notifications.validators.js';
import { notificationSelect, type NotificationView } from './notifications.select.js';

export interface NotificationDraft {
  userId: string;
  bookingId?: string | null;
  type: NotificationType;
  title: string;
  message: string;
  data?: Prisma.InputJsonValue;
}

export const notificationsRepository = {
  async createMany(db: DbClient, drafts: NotificationDraft[]): Promise<NotificationView[]> {
    const created: NotificationView[] = [];

    for (const draft of drafts) {
      const notification = await db.notification.create({
        data: {
          userId: draft.userId,
          bookingId: draft.bookingId ?? null,
          type: draft.type,
          title: draft.title,
          message: draft.message,
          data: draft.data ?? {},
        },
        select: notificationSelect,
      });
      created.push(notification);
    }

    return created;
  },

  async list(userId: string, query: ListNotificationsQuery) {
    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(query.unreadOnly ? { isRead: false } : {}),
      ...(query.type ? { type: query.type } : {}),
    };

    const [items, total] = await prisma.$transaction([
      prisma.notification.findMany({
        where,
        select: notificationSelect,
        orderBy: [{ createdAt: query.sortOrder }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.notification.count({ where }),
    ]);

    return { items, total };
  },

  async unreadCount(userId: string): Promise<number> {
    return prisma.notification.count({ where: { userId, isRead: false } });
  },

  async findOwned(userId: string, id: string) {
    return prisma.notification.findFirst({
      where: { id, userId },
      select: notificationSelect,
    });
  },

  async markRead(userId: string, id: string): Promise<NotificationView | null> {
    const notification = await prisma.notification.findFirst({
      where: { id, userId },
      select: { id: true, isRead: true },
    });
    if (!notification) return null;
    if (notification.isRead) {
      return prisma.notification.findUnique({ where: { id }, select: notificationSelect });
    }

    return prisma.notification.update({
      where: { id },
      data: { isRead: true, readAt: new Date() },
      select: notificationSelect,
    });
  },

  async markAllRead(userId: string): Promise<number> {
    const result = await prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return result.count;
  },
};
