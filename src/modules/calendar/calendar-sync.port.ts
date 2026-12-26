import type { BookingView } from '../bookings/bookings.select.js';

export type CalendarSyncAction = 'created' | 'updated' | 'cancelled';

/**
 * Extension point for external calendars (Google Calendar, Microsoft 365, CalDAV).
 * The booking module depends only on this port; by default events are written
 * to local .ics files by FileCalendarSyncAdapter.
 */
export interface CalendarSyncPort {
  sync(action: CalendarSyncAction, booking: BookingView): Promise<void>;
}
