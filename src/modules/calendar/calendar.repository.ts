import type { BookingStatus, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { userSummarySelect } from '../users/users.select.js';

const calendarBookingSelect = {
  id: true,
  resourceId: true,
  organizerId: true,
  purpose: true,
  startAt: true,
  endAt: true,
  status: true,
  resource: {
    select: {
      id: true,
      name: true,
      categoryId: true,
      category: { select: { id: true, name: true } },
      managers: { select: { userId: true } },
    },
  },
  organizer: { select: userSummarySelect },
  participants: { select: { userId: true } },
} satisfies Prisma.BookingSelect;

export type CalendarBookingRecord = Prisma.BookingGetPayload<{
  select: typeof calendarBookingSelect;
}>;

export interface CalendarFilter {
  from: Date;
  to: Date;
  resourceId?: string;
  categoryId?: string;
}

export const calendarRepository = {
  async findInRange(
    filter: CalendarFilter,
    status?: BookingStatus,
  ): Promise<CalendarBookingRecord[]> {
    return prisma.booking.findMany({
      where: {
        startAt: { lt: filter.to },
        endAt: { gt: filter.from },
        ...(status ? { status } : {}),
        resource: {
          deletedAt: null,
          ...(filter.resourceId ? { id: filter.resourceId } : {}),
          ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
        },
      },
      select: calendarBookingSelect,
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    });
  },

  async findActiveIntervals(resourceId: string, from: Date, to: Date) {
    return prisma.booking.findMany({
      where: {
        resourceId,
        status: 'ACTIVE',
        startAt: { lt: to },
        endAt: { gt: from },
      },
      select: { startAt: true, endAt: true },
      orderBy: [{ startAt: 'asc' }, { endAt: 'asc' }],
    });
  },
};
