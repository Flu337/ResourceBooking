import type { Prisma } from '@prisma/client';
import { env } from '../../config/env.js';
import { buildBookingCalendarLinks } from '../calendar/calendar-ics.js';
import { userSummarySelect } from '../users/users.select.js';

export const bookingSelect = {
  id: true,
  resourceId: true,
  organizerId: true,
  purpose: true,
  startAt: true,
  endAt: true,
  status: true,
  cancellationReason: true,
  cancelledAt: true,
  cancelledById: true,
  createdAt: true,
  updatedAt: true,
  resource: {
    select: {
      id: true,
      name: true,
      categoryId: true,
      location: true,
      isActive: true,
      deletedAt: true,
      category: {
        select: {
          id: true,
          name: true,
        },
      },
      managers: {
        select: { userId: true },
      },
    },
  },
  organizer: {
    select: userSummarySelect,
  },
  cancelledBy: {
    select: userSummarySelect,
  },
  participants: {
    select: {
      userId: true,
      addedAt: true,
      user: { select: userSummarySelect },
    },
    orderBy: { addedAt: 'asc' },
  },
} satisfies Prisma.BookingSelect;

export type BookingRecord = Prisma.BookingGetPayload<{ select: typeof bookingSelect }>;

export function getParticipantIds(booking: Pick<BookingRecord, 'participants'>): string[] {
  return booking.participants.map((participant) => participant.userId);
}

export function getResourceManagerIds(booking: BookingRecord): string[] {
  return booking.resource.managers.map((manager) => manager.userId);
}

export function presentBooking(booking: BookingRecord) {
  const { resource, participants, ...rest } = booking;
  const { managers: _managers, deletedAt, ...resourceRest } = resource;
  void _managers;

  const presented = {
    ...rest,
    durationMinutes: Math.round((booking.endAt.getTime() - booking.startAt.getTime()) / 60_000),
    resource: {
      ...resourceRest,
      isArchived: deletedAt !== null,
    },
    participantIds: getParticipantIds(booking),
    participants: participants.map((participant) => ({
      ...participant.user,
      addedAt: participant.addedAt,
    })),
  };

  return {
    ...presented,
    calendar: buildBookingCalendarLinks(presented, env.APP_BASE_URL),
  };
}

export type BookingView = ReturnType<typeof presentBooking>;
