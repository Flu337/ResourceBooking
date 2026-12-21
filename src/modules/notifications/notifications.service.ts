import type { DbClient } from '../../lib/prisma.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { NotFoundError } from '../../utils/errors.js';
import { dispatchNotification } from './notification.dispatcher.js';
import type { NotificationDraft } from './notifications.repository.js';
import { notificationsRepository } from './notifications.repository.js';
import type { NotificationView } from './notifications.select.js';
import type { ListNotificationsQuery } from './notifications.validators.js';

export const notificationsService = {
  async createMany(db: DbClient, drafts: NotificationDraft[]): Promise<NotificationView[]> {
    if (drafts.length === 0) return [];
    return notificationsRepository.createMany(db, drafts);
  },

  async dispatch(notifications: NotificationView[]): Promise<void> {
    for (const notification of notifications) {
      await dispatchNotification(notification);
    }
  },

  async list(userId: string, query: ListNotificationsQuery) {
    const { items, total } = await notificationsRepository.list(userId, query);
    return {
      items,
      meta: { pagination: buildPaginationMeta(query, total) },
    };
  },

  async unreadCount(userId: string): Promise<{ unreadCount: number }> {
    return { unreadCount: await notificationsRepository.unreadCount(userId) };
  },

  async markRead(userId: string, id: string): Promise<NotificationView> {
    const notification = await notificationsRepository.markRead(userId, id);
    if (!notification) {
      throw new NotFoundError('Уведомление не найдено', 'NOTIFICATION_NOT_FOUND');
    }
    return notification;
  },

  async markAllRead(userId: string): Promise<{ updatedCount: number }> {
    return { updatedCount: await notificationsRepository.markAllRead(userId) };
  },
};
