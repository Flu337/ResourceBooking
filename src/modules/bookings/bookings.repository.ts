import type { Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../lib/prisma.js';
import { addDays } from '../../utils/time.js';
import type { AuthenticatedUser } from '../../types/auth.js';
import { bookingSelect, type BookingRecord } from './bookings.select.js';
import type {
  HistoryBookingsQuery,
  ListBookingsQuery,
  UpcomingBookingsQuery,
} from './bookings.validators.js';

function ownershipFilter(actor: AuthenticatedUser): Prisma.BookingWhereInput {
  const participantCondition: Prisma.BookingWhereInput = {
    participants: { some: { userId: actor.id } },
  };

  if (actor.role === 'ADMIN') return {};

  if (actor.role === 'RESOURCE_MANAGER') {
    return {
      OR: [
        { organizerId: actor.id },
        participantCondition,
        { resource: { managers: { some: { userId: actor.id } } } },
      ],
    };
  }

  return {
    OR: [{ organizerId: actor.id }, participantCondition],
  };
}

export const bookingsRepository = {
  async findById(id: string, db: DbClient = prisma): Promise<BookingRecord | null> {
    return db.booking.findUnique({ where: { id }, select: bookingSelect });
  },

  async lockBooking(tx: Prisma.TransactionClient, id: string): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"::text AS "id"
      FROM "bookings"
      WHERE "id" = ${id}::uuid
      FOR UPDATE
    `;
    return rows.length > 0;
  },

  async hasOverlap(
    resourceId: string,
    startAt: Date,
    endAt: Date,
    excludeId?: string,
    db: DbClient = prisma,
  ): Promise<boolean> {
    const booking = await db.booking.findFirst({
      where: {
        resourceId,
        status: 'ACTIVE',
        startAt: { lt: endAt },
        endAt: { gt: startAt },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    return booking !== null;
  },

  async listVisible(actor: AuthenticatedUser, query: ListBookingsQuery) {
    const conditions: Prisma.BookingWhereInput[] = [ownershipFilter(actor)];

    if (query.resourceId) conditions.push({ resourceId: query.resourceId });
    if (query.categoryId) conditions.push({ resource: { categoryId: query.categoryId } });
    if (query.organizerId) conditions.push({ organizerId: query.organizerId });
    if (query.participantId) {
      conditions.push({ participants: { some: { userId: query.participantId } } });
    }
    if (query.status) conditions.push({ status: query.status });
    if (query.from || query.to) {
      conditions.push({
        ...(query.to ? { startAt: { lt: query.to } } : {}),
        ...(query.from ? { endAt: { gt: query.from } } : {}),
      });
    }

    const where: Prisma.BookingWhereInput = { AND: conditions };
    const orderBy: Prisma.BookingOrderByWithRelationInput[] =
      query.sortBy === 'endAt'
        ? [{ endAt: query.sortOrder }, { startAt: query.sortOrder }]
        : query.sortBy === 'createdAt'
          ? [{ createdAt: query.sortOrder }]
          : [{ startAt: query.sortOrder }, { createdAt: 'desc' }];

    const [items, total] = await prisma.$transaction([
      prisma.booking.findMany({
        where,
        select: bookingSelect,
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.booking.count({ where }),
    ]);
    return { items, total };
  },

  async upcoming(userId: string, query: UpcomingBookingsQuery, now: Date) {
    const where: Prisma.BookingWhereInput = {
      AND: [
        {
          OR: [{ organizerId: userId }, { participants: { some: { userId } } }],
        },
        { status: 'ACTIVE' },
        { startAt: { gt: now, lte: addDays(now, query.days) } },
      ],
    };

    const [items, total] = await prisma.$transaction([
      prisma.booking.findMany({
        where,
        select: bookingSelect,
        orderBy: [{ startAt: 'asc' }, { createdAt: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.booking.count({ where }),
    ]);
    return { items, total };
  },

  async history(userId: string, query: HistoryBookingsQuery, now: Date) {
    const where: Prisma.BookingWhereInput = {
      AND: [
        {
          OR: [{ organizerId: userId }, { participants: { some: { userId } } }],
        },
        { OR: [{ status: 'CANCELLED' }, { endAt: { lte: now } }] },
      ],
    };

    const [items, total] = await prisma.$transaction([
      prisma.booking.findMany({
        where,
        select: bookingSelect,
        orderBy: [{ startAt: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      prisma.booking.count({ where }),
    ]);
    return { items, total };
  },
};
