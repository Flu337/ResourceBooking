import { logger } from '../../lib/logger.js';
import { LogNotificationChannel } from './log-notification.channel.js';
import type { NotificationChannel } from './notification-channel.js';
import type { NotificationView } from './notifications.select.js';

const channels: NotificationChannel[] = [new LogNotificationChannel()];

export function registerNotificationChannel(channel: NotificationChannel): void {
  const existingIndex = channels.findIndex((item) => item.name === channel.name);
  if (existingIndex >= 0) {
    channels[existingIndex] = channel;
  } else {
    channels.push(channel);
  }
}

export async function dispatchNotification(notification: NotificationView): Promise<void> {
  const deliveries = channels.map(async (channel) => {
    try {
      await channel.send(notification);
    } catch (error) {
      // A delivery failure must never roll back or fail the already-committed booking.
      logger.warn('Notification delivery failed', {
        channel: channel.name,
        notificationId: notification.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  await Promise.allSettled(deliveries);
}
