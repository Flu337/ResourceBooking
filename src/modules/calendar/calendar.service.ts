import type { AuthenticatedUser } from '../../types/auth.js';
import { NotFoundError } from '../../utils/errors.js';
import { resourcesRepository } from '../resources/resources.repository.js';
import { presentResource } from '../resources/resources.select.js';
import { calendarRepository, type CalendarBookingRecord } from './calendar.repository.js';
import type { CalendarQuery, CalendarRangeQuery } from './calendar.validators.js';

function canViewFullBooking(actor: AuthenticatedUser, booking: CalendarBookingRecord): boolean {
  if (actor.role === 'ADMIN' || booking.organizerId === actor.id) return true;
  if (booking.participants.some((participant) => participant.userId === actor.id)) return true;
  return (
    actor.role === 'RESOURCE_MANAGER' &&
    booking.resource.managers.some((manager) => manager.userId === actor.id)
  );
}

function presentCalendarItem(actor: AuthenticatedUser, booking: CalendarBookingRecord) {
  const base = {
    resourceId: booking.resourceId,
    resourceName: booking.resource.name,
    categoryId: booking.resource.categoryId,
    categoryName: booking.resource.category.name,
    startAt: booking.startAt,
    endAt: booking.endAt,
    status: booking.status,
  };

  if (!canViewFullBooking(actor, booking)) {
    return { ...base, visibility: 'busy' as const };
  }

  return {
    ...base,
    visibility: 'full' as const,
    id: booking.id,
    purpose: booking.purpose,
    organizer: booking.organizer,
    participantsCount: booking.participants.length,
    isMine:
      booking.organizerId === actor.id ||
      booking.participants.some((participant) => participant.userId === actor.id),
  };
}

function mergeIntervals(
  intervals: Array<{ startAt: Date; endAt: Date }>,
): Array<{ startAt: Date; endAt: Date }> {
  const merged: Array<{ startAt: Date; endAt: Date }> = [];

  for (const interval of [...intervals].sort(
    (left, right) => left.startAt.getTime() - right.startAt.getTime(),
  )) {
    const last = merged[merged.length - 1];
    if (last && interval.startAt.getTime() <= last.endAt.getTime()) {
      if (interval.endAt.getTime() > last.endAt.getTime()) {
        last.endAt = interval.endAt;
      }
    } else {
      merged.push({ startAt: interval.startAt, endAt: interval.endAt });
    }
  }

  return merged;
}

function computeFreeIntervals(
  start: Date,
  end: Date,
  busy: Array<{ startAt: Date; endAt: Date }>,
): Array<{ startAt: Date; endAt: Date }> {
  const free: Array<{ startAt: Date; endAt: Date }> = [];
  let cursor = start.getTime();
  const rangeEnd = end.getTime();

  for (const interval of busy) {
    if (interval.endAt.getTime() <= cursor) continue;
    const busyStart = interval.startAt.getTime();
    const busyEnd = interval.endAt.getTime();
    if (busyStart >= rangeEnd) break;
    if (busyStart > cursor) {
      free.push({ startAt: new Date(cursor), endAt: new Date(Math.min(busyStart, rangeEnd)) });
    }
    cursor = Math.max(cursor, busyEnd);
    if (cursor >= rangeEnd) break;
  }

  if (cursor < rangeEnd) {
    free.push({ startAt: new Date(cursor), endAt: end });
  }

  return free;
}

export const calendarService = {
  async getCalendar(actor: AuthenticatedUser, query: CalendarQuery) {
    const status = query.status === 'ALL' ? undefined : query.status;
    const bookings = await calendarRepository.findInRange(query, status);

    return {
      range: { from: query.from, to: query.to },
      timezone: 'UTC',
      items: bookings.map((booking) => presentCalendarItem(actor, booking)),
    };
  },

  async getResourceSchedule(
    actor: AuthenticatedUser,
    resourceId: string,
    range: CalendarRangeQuery,
  ) {
    const resource = await resourcesRepository.findById(resourceId);
    if (!resource) throw new NotFoundError('Ресурс не найден', 'RESOURCE_NOT_FOUND');

    const bookings = await calendarRepository.findInRange({ ...range, resourceId }, 'ACTIVE');

    return {
      resource: presentResource(resource),
      range: { from: range.from, to: range.to },
      timezone: 'UTC',
      items: bookings.map((booking) => presentCalendarItem(actor, booking)),
    };
  },

  async getAvailability(resourceId: string, range: CalendarRangeQuery) {
    const resource = await resourcesRepository.findById(resourceId);
    if (!resource) throw new NotFoundError('Ресурс не найден', 'RESOURCE_NOT_FOUND');

    const now = new Date();
    const activeIntervals = await calendarRepository.findActiveIntervals(
      resourceId,
      range.from,
      range.to,
    );

    const clippedBusy = activeIntervals
      .map((interval) => ({
        startAt: new Date(Math.max(interval.startAt.getTime(), range.from.getTime())),
        endAt: new Date(Math.min(interval.endAt.getTime(), range.to.getTime())),
      }))
      .filter((interval) => interval.endAt.getTime() > interval.startAt.getTime());
    const busy = mergeIntervals(clippedBusy);
    const bookableFrom = new Date(Math.max(range.from.getTime(), now.getTime()));
    const isAvailable = resource.isActive;
    const free = isAvailable ? computeFreeIntervals(bookableFrom, range.to, busy) : [];

    return {
      resource: {
        id: resource.id,
        name: resource.name,
        categoryId: resource.categoryId,
        isActive: resource.isActive,
      },
      range: { from: range.from, to: range.to },
      bookableFrom,
      generatedAt: now,
      timezone: 'UTC',
      isAvailable,
      busy,
      free,
    };
  },
};
