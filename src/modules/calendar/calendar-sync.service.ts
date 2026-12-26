import path from 'node:path';
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';
import type { BookingView } from '../bookings/bookings.select.js';
import { FileCalendarSyncAdapter } from './calendar-sync.adapter.js';
import type { CalendarSyncAction, CalendarSyncPort } from './calendar-sync.port.js';

let adapter: CalendarSyncPort = new FileCalendarSyncAdapter(path.resolve(env.CALENDAR_STORAGE_DIR));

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
