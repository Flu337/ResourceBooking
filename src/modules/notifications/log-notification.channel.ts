import { logger } from '../../lib/logger.js';
import type { NotificationChannel } from './notification-channel.js';

/**
 * Default local delivery channel. Notifications are already stored in PostgreSQL;
 * this adapter only makes delivery observable in application logs.
 */
export class LogNotificationChannel implements NotificationChannel {
  readonly name = 'log';

  async send(notification: { id: string; type: string; bookingId: string | null }): Promise<void> {
    logger.debug('Notification delivery adapter invoked', {
      channel: this.name,
      notificationId: notification.id,
      type: notification.type,
      bookingId: notification.bookingId,
    });
  }
}
