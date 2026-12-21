import { logger } from '../../lib/logger.js';
import type { BookingView } from '../bookings/bookings.select.js';
import {
  NoopCalendarSyncAdapter,
  type CalendarSyncAction,
  type CalendarSyncPort,
} from './calendar-sync.port.js';

let adapter: CalendarSyncPort = new NoopCalendarSyncAdapter();

export function registerCalendarSyncAdapter(nextAdapter: CalendarSyncPort): void {
  adapter = nextAdapter;
}

export const calendarSyncService = {
  async syncBooking(action: CalendarSyncAction, booking: BookingView): Promise<void> {
    try {
      await adapter.sync(action, booking);
    } catch (error) {
      // External calendar availability must not break booking transactions.
      logger.warn('Calendar synchronization failed', {
        action,
        bookingId: booking.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },
};
