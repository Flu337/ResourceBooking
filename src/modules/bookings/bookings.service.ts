import type { Prisma } from '@prisma/client';
import { prisma, type DbClient } from '../../lib/prisma.js';
import type { AuthenticatedUser } from '../../types/auth.js';
import {
  addMinutes,
  MAX_BOOKING_DURATION_MINUTES,
  MIN_BOOKING_DURATION_MINUTES,
} from '../../utils/time.js';
import {
  BOOKING_CONFLICT_MESSAGE,
  ConflictError,
  ForbiddenError,
  isExclusionViolation,
  NotFoundError,
  ValidationError,
} from '../../utils/errors.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { buildBookingIcs } from '../calendar/calendar-ics.js';
import { calendarSyncService } from '../calendar/calendar-sync.service.js';
import { notificationsService } from '../notifications/notifications.service.js';
import { resourcesRepository } from '../resources/resources.repository.js';
import { bookingsRepository } from './bookings.repository.js';
import {
  buildCancelledNotifications,
  buildCreatedNotifications,
  buildParticipantAddedNotification,
  buildParticipantRemovedNotification,
  buildUpdatedNotifications,
} from './bookings.notifications.js';
import {
  bookingSelect,
  getParticipantIds,
  getResourceManagerIds,
  presentBooking,
  type BookingRecord,
} from './bookings.select.js';
import type {
  AddParticipantInput,
  CancelBookingInput,
  CreateBookingInput,
  HistoryBookingsQuery,
  ListBookingsQuery,
  UpcomingBookingsQuery,
  UpdateBookingInput,
} from './bookings.validators.js';

function canViewBooking(actor: AuthenticatedUser, booking: BookingRecord): boolean {
  if (actor.role === 'ADMIN' || booking.organizerId === actor.id) return true;
  if (booking.participants.some((participant) => participant.userId === actor.id)) return true;
  return actor.role === 'RESOURCE_MANAGER' && getResourceManagerIds(booking).includes(actor.id);
}

function canManageBooking(actor: AuthenticatedUser, booking: BookingRecord): boolean {
  if (actor.role === 'ADMIN' || booking.organizerId === actor.id) return true;
  return actor.role === 'RESOURCE_MANAGER' && getResourceManagerIds(booking).includes(actor.id);
}

function assertBookableWindow(startAt: Date, endAt: Date, now: Date): void {
  const issues: Array<{ path: string; message: string }> = [];
  const durationMs = endAt.getTime() - startAt.getTime();

  if (durationMs <= 0) {
    issues.push({
      path: 'endAt',
      message: 'Время окончания должно быть позже времени начала',
    });
  } else if (durationMs < MIN_BOOKING_DURATION_MINUTES * 60_000) {
    issues.push({
      path: 'endAt',
      message: 'Минимальная длительность бронирования — 15 минут',
    });
  } else if (durationMs > MAX_BOOKING_DURATION_MINUTES * 60_000) {
    issues.push({
      path: 'endAt',
      message: 'Максимальная длительность бронирования — 7 суток',
    });
  }

  if (startAt.getTime() <= now.getTime()) {
    issues.push({ path: 'startAt', message: 'Время начала должно быть в будущем' });
  }

  if (issues.length > 0) {
    throw new ValidationError('Некорректный интервал бронирования', issues);
  }
}

async function resolveActiveParticipantIds(
  db: DbClient,
  ids: string[],
  organizerId: string,
  field = 'participantIds',
): Promise<string[]> {
  const uniqueIds = [...new Set(ids)].filter((id) => id !== organizerId);
  if (uniqueIds.length === 0) return [];

  const users = await db.user.findMany({
    where: { id: { in: uniqueIds }, isActive: true, deletedAt: null },
    select: { id: true },
  });
  const activeIds = new Set(users.map((user) => user.id));
  const invalidIds = uniqueIds.filter((id) => !activeIds.has(id));

  if (invalidIds.length > 0) {
    throw new ValidationError('Некоторые участники не найдены или неактивны', [
      {
        path: field,
        message: `Недопустимые идентификаторы: ${invalidIds.join(', ')}`,
      },
    ]);
  }

  return uniqueIds;
}

async function findViewableBooking(
  actor: AuthenticatedUser,
  id: string,
  db: DbClient = prisma,
): Promise<BookingRecord> {
  const booking = await bookingsRepository.findById(id, db);
  if (!booking || !canViewBooking(actor, booking)) {
    throw new NotFoundError('Бронирование не найдено', 'BOOKING_NOT_FOUND');
  }
  return booking;
}

async function lockAndLoadForMutation(
  actor: AuthenticatedUser,
  id: string,
  tx: Prisma.TransactionClient,
): Promise<BookingRecord> {
  await bookingsRepository.lockBooking(tx, id);
  const booking = await findViewableBooking(actor, id, tx);
  if (!canManageBooking(actor, booking)) {
    throw new ForbiddenError(
      'Управлять бронированием могут только организатор, администратор или ответственный за ресурс',
      'FORBIDDEN',
    );
  }
  return booking;
}

function assertMutable(booking: BookingRecord, now: Date): void {
  if (booking.status === 'CANCELLED') {
    throw new ConflictError('Отменённое бронирование нельзя изменить', 'BOOKING_CANCELLED');
  }
  if (booking.startAt.getTime() <= now.getTime()) {
    throw new ConflictError(
      'Нельзя изменить уже начавшееся бронирование',
      'BOOKING_ALREADY_STARTED',
    );
  }
}

function rethrowConflict(error: unknown): never {
  if (isExclusionViolation(error)) {
    throw new ConflictError(BOOKING_CONFLICT_MESSAGE, 'BOOKING_CONFLICT');
  }
  throw error;
}

export const bookingsService = {
  async create(actor: AuthenticatedUser, input: CreateBookingInput) {
    const endAt = input.endAt ?? addMinutes(input.startAt, input.durationMinutes ?? 0);
    assertBookableWindow(input.startAt, endAt, new Date());

    try {
      const result = await prisma.$transaction(async (tx) => {
        const resource = await resourcesRepository.lockForBooking(tx, input.resourceId);
        if (!resource) {
          throw new NotFoundError('Ресурс не найден', 'RESOURCE_NOT_FOUND');
        }
        if (!resource.isActive) {
          throw new ConflictError(
            'Ресурс временно недоступен для бронирования',
            'RESOURCE_UNAVAILABLE',
          );
        }

        const participantIds = await resolveActiveParticipantIds(
          tx,
          input.participantIds ?? [],
          actor.id,
        );

        if (
          await bookingsRepository.hasOverlap(input.resourceId, input.startAt, endAt, undefined, tx)
        ) {
          throw new ConflictError(BOOKING_CONFLICT_MESSAGE, 'BOOKING_CONFLICT');
        }

        const booking = await tx.booking.create({
          data: {
            resourceId: input.resourceId,
            organizerId: actor.id,
            purpose: input.purpose,
            startAt: input.startAt,
            endAt,
            status: 'ACTIVE',
            ...(participantIds.length > 0
              ? {
                  participants: {
                    create: participantIds.map((userId) => ({
                      userId,
                      addedById: actor.id,
                    })),
                  },
                }
              : {}),
          },
          select: bookingSelect,
        });

        const notifications = await notificationsService.createMany(
          tx,
          buildCreatedNotifications(booking),
        );
        return { booking, notifications };
      });

      await notificationsService.dispatch(result.notifications);
      const view = presentBooking(result.booking);
      await calendarSyncService.syncBooking('created', view);
      return view;
    } catch (error) {
      rethrowConflict(error);
    }
  },

  async list(actor: AuthenticatedUser, query: ListBookingsQuery) {
    const { items, total } = await bookingsRepository.listVisible(actor, query);
    return {
      items: items.map(presentBooking),
      meta: { pagination: buildPaginationMeta(query, total) },
    };
  },

  async upcoming(actor: AuthenticatedUser, query: UpcomingBookingsQuery) {
    const { items, total } = await bookingsRepository.upcoming(actor.id, query, new Date());
    return {
      items: items.map(presentBooking),
      meta: { pagination: buildPaginationMeta(query, total) },
    };
  },

  async history(actor: AuthenticatedUser, query: HistoryBookingsQuery) {
    const { items, total } = await bookingsRepository.history(actor.id, query, new Date());
    return {
      items: items.map(presentBooking),
      meta: { pagination: buildPaginationMeta(query, total) },
    };
  },

  async getById(actor: AuthenticatedUser, id: string) {
    return presentBooking(await findViewableBooking(actor, id));
  },

  async getCalendarFile(actor: AuthenticatedUser, id: string) {
    const booking = await findViewableBooking(actor, id);
    return {
      filename: `booking-${booking.id}.ics`,
      content: buildBookingIcs(presentBooking(booking)),
    };
  },

  async update(actor: AuthenticatedUser, id: string, input: UpdateBookingInput) {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const current = await lockAndLoadForMutation(actor, id, tx);
        const now = new Date();
        assertMutable(current, now);

        const targetResourceId = input.resourceId ?? current.resourceId;
        const resourceChanged = targetResourceId !== current.resourceId;
        const targetResource = await resourcesRepository.lockForBooking(tx, targetResourceId);
        if (!targetResource) {
          throw new NotFoundError('Ресурс не найден', 'RESOURCE_NOT_FOUND');
        }

        if (resourceChanged) {
          if (!targetResource.isActive) {
            throw new ConflictError(
              'Ресурс временно недоступен для бронирования',
              'RESOURCE_UNAVAILABLE',
            );
          }
          if (actor.role !== 'ADMIN' && actor.id !== current.organizerId) {
            const fullTarget = await resourcesRepository.findById(targetResourceId, { db: tx });
            const managesTarget =
              fullTarget !== null &&
              actor.role === 'RESOURCE_MANAGER' &&
              fullTarget.managers.some((manager) => manager.userId === actor.id);
            if (!managesTarget) {
              throw new ForbiddenError(
                'Вы не являетесь ответственным за ресурс, на который переносится бронирование',
                'FORBIDDEN',
              );
            }
          }
        }

        const currentDurationMs = current.endAt.getTime() - current.startAt.getTime();
        const nextStartAt = input.startAt ?? current.startAt;
        let nextEndAt = current.endAt;
        if (input.endAt !== undefined) {
          nextEndAt = input.endAt;
        } else if (input.durationMinutes !== undefined) {
          nextEndAt = addMinutes(nextStartAt, input.durationMinutes);
        } else if (input.startAt !== undefined) {
          nextEndAt = new Date(nextStartAt.getTime() + currentDurationMs);
        }

        const timeChanged =
          nextStartAt.getTime() !== current.startAt.getTime() ||
          nextEndAt.getTime() !== current.endAt.getTime();

        if (resourceChanged || timeChanged) {
          assertBookableWindow(nextStartAt, nextEndAt, now);
          if (
            await bookingsRepository.hasOverlap(targetResourceId, nextStartAt, nextEndAt, id, tx)
          ) {
            throw new ConflictError(BOOKING_CONFLICT_MESSAGE, 'BOOKING_CONFLICT');
          }
        }

        const oldParticipantIds = getParticipantIds(current);
        let nextParticipantIds = oldParticipantIds;
        if (input.participantIds !== undefined) {
          nextParticipantIds = await resolveActiveParticipantIds(
            tx,
            input.participantIds,
            current.organizerId,
          );
        }

        const oldSet = new Set(oldParticipantIds);
        const nextSet = new Set(nextParticipantIds);
        const addedParticipantIds = nextParticipantIds.filter((userId) => !oldSet.has(userId));
        const removedParticipantIds = oldParticipantIds.filter((userId) => !nextSet.has(userId));

        const purposeChanged = input.purpose !== undefined && input.purpose !== current.purpose;
        const data: Prisma.BookingUncheckedUpdateInput = {};
        if (resourceChanged) data.resourceId = targetResourceId;
        if (timeChanged) {
          data.startAt = nextStartAt;
          data.endAt = nextEndAt;
        }
        if (input.purpose !== undefined) data.purpose = input.purpose;

        await tx.booking.update({ where: { id }, data });

        if (addedParticipantIds.length > 0) {
          await tx.bookingParticipant.createMany({
            data: addedParticipantIds.map((userId) => ({
              bookingId: id,
              userId,
              addedById: actor.id,
            })),
          });
        }
        if (removedParticipantIds.length > 0) {
          await tx.bookingParticipant.deleteMany({
            where: { bookingId: id, userId: { in: removedParticipantIds } },
          });
        }

        const updated = await tx.booking.findUniqueOrThrow({
          where: { id },
          select: bookingSelect,
        });

        const notifications = await notificationsService.createMany(
          tx,
          buildUpdatedNotifications({
            booking: updated,
            actor,
            previousParticipantIds: oldParticipantIds,
            coreChanged: resourceChanged || timeChanged || purposeChanged,
          }),
        );

        return { booking: updated, notifications };
      });

      await notificationsService.dispatch(result.notifications);
      const view = presentBooking(result.booking);
      await calendarSyncService.syncBooking('updated', view);
      return view;
    } catch (error) {
      rethrowConflict(error);
    }
  },

  async cancel(actor: AuthenticatedUser, id: string, input: CancelBookingInput) {
    const result = await prisma.$transaction(async (tx) => {
      const current = await lockAndLoadForMutation(actor, id, tx);
      const now = new Date();

      if (current.status === 'CANCELLED') {
        throw new ConflictError('Бронирование уже отменено', 'BOOKING_ALREADY_CANCELLED');
      }
      if (current.startAt.getTime() <= now.getTime()) {
        throw new ConflictError(
          'Нельзя отменить уже начавшееся бронирование',
          'BOOKING_ALREADY_STARTED',
        );
      }

      const changed = await tx.booking.updateMany({
        where: { id, status: 'ACTIVE' },
        data: {
          status: 'CANCELLED',
          cancelledAt: now,
          cancelledById: actor.id,
          cancellationReason: input.reason ?? null,
        },
      });
      if (changed.count !== 1) {
        throw new ConflictError('Бронирование уже отменено', 'BOOKING_ALREADY_CANCELLED');
      }

      const updated = await tx.booking.findUniqueOrThrow({
        where: { id },
        select: bookingSelect,
      });
      const notifications = await notificationsService.createMany(
        tx,
        buildCancelledNotifications(updated, actor.id),
      );
      return { booking: updated, notifications };
    });

    await notificationsService.dispatch(result.notifications);
    const view = presentBooking(result.booking);
    await calendarSyncService.syncBooking('cancelled', view);
    return view;
  },

  async getParticipants(actor: AuthenticatedUser, bookingId: string) {
    const booking = await findViewableBooking(actor, bookingId);
    return presentBooking(booking).participants;
  },

  async addParticipant(actor: AuthenticatedUser, bookingId: string, input: AddParticipantInput) {
    const result = await prisma.$transaction(async (tx) => {
      const current = await lockAndLoadForMutation(actor, bookingId, tx);
      assertMutable(current, new Date());

      if (
        input.userId === current.organizerId ||
        current.participants.some((participant) => participant.userId === input.userId)
      ) {
        throw new ConflictError(
          'Пользователь уже участвует в бронировании',
          'PARTICIPANT_ALREADY_EXISTS',
        );
      }

      await resolveActiveParticipantIds(tx, [input.userId], current.organizerId, 'userId');
      await tx.bookingParticipant.create({
        data: { bookingId, userId: input.userId, addedById: actor.id },
      });

      const updated = await tx.booking.findUniqueOrThrow({
        where: { id: bookingId },
        select: bookingSelect,
      });
      const notifications = await notificationsService.createMany(
        tx,
        buildParticipantAddedNotification(updated, actor),
      );
      return { booking: updated, notifications };
    });

    await notificationsService.dispatch(result.notifications);
    const view = presentBooking(result.booking);
    await calendarSyncService.syncBooking('updated', view);
    return view;
  },

  async removeParticipant(
    actor: AuthenticatedUser,
    bookingId: string,
    userId: string,
  ): Promise<void> {
    const result = await prisma.$transaction(async (tx) => {
      const current = await lockAndLoadForMutation(actor, bookingId, tx);
      assertMutable(current, new Date());

      if (!current.participants.some((participant) => participant.userId === userId)) {
        throw new NotFoundError('Участник не найден', 'PARTICIPANT_NOT_FOUND');
      }

      await tx.bookingParticipant.delete({
        where: { bookingId_userId: { bookingId, userId } },
      });

      const updated = await tx.booking.findUniqueOrThrow({
        where: { id: bookingId },
        select: bookingSelect,
      });
      const notifications = await notificationsService.createMany(
        tx,
        buildParticipantRemovedNotification(updated, actor.id, userId),
      );
      return { booking: updated, notifications };
    });

    await notificationsService.dispatch(result.notifications);
    await calendarSyncService.syncBooking('updated', presentBooking(result.booking));
  },
};
