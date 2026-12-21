import type { NotificationView } from './notifications.select.js';

/**
 * A delivery adapter. Persistence happens before delivery; adapters are intentionally
 * isolated so an e-mail, push or messenger channel can be added without changing booking logic.
 */
export interface NotificationChannel {
  readonly name: string;
  send(notification: NotificationView): Promise<void>;
}
