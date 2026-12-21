import type { BookingView } from '../bookings/bookings.select.js';

export type CalendarSyncAction = 'created' | 'updated' | 'cancelled';

/**
 * Extension point for external calendars (Google Calendar, Microsoft 365, CalDAV).
 * The booking module depends only on this port; the default adapter is a no-op.
 */
export interface CalendarSyncPort {
  sync(action: CalendarSyncAction, booking: BookingView): Promise<void>;
}

export class NoopCalendarSyncAdapter implements CalendarSyncPort {
  async sync(_action: CalendarSyncAction, _booking: BookingView): Promise<void> {
    // Intentionally empty until an external calendar integration is configured.
  }
}
