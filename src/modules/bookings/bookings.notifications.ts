import type { NotificationDraft } from '../notifications/notifications.repository.js';
import { formatBookingPeriod } from '../../utils/time.js';
import { getParticipantIds, type BookingRecord } from './bookings.select.js';

interface ActorName {
  id: string;
  firstName: string;
  lastName: string;
}

function fullName(person: { firstName: string; lastName: string }): string {
  return `${person.firstName} ${person.lastName}`.trim();
}

function snapshot(booking: BookingRecord) {
  return {
    bookingId: booking.id,
    resourceId: booking.resourceId,
    resourceName: booking.resource.name,
    startAt: booking.startAt.toISOString(),
    endAt: booking.endAt.toISOString(),
    status: booking.status,
    purpose: booking.purpose,
  };
}

export function buildCreatedNotifications(booking: BookingRecord): NotificationDraft[] {
  const resourceName = booking.resource.name;
  const period = formatBookingPeriod(booking.startAt, booking.endAt);
  const data = snapshot(booking);
  const drafts: NotificationDraft[] = [
    {
      userId: booking.organizerId,
      bookingId: booking.id,
      type: 'BOOKING_CREATED',
      title: 'Бронирование создано',
      message: `Вы забронировали «${resourceName}»: ${period}.`,
      data,
    },
  ];

  for (const participant of booking.participants) {
    drafts.push({
      userId: participant.userId,
      bookingId: booking.id,
      type: 'BOOKING_PARTICIPANT_ADDED',
      title: 'Вы добавлены в бронирование',
      message: `${fullName(booking.organizer)} добавил(а) вас в бронирование «${resourceName}»: ${period}.`,
      data,
    });
  }

  return drafts;
}

export interface UpdatedNotificationContext {
  booking: BookingRecord;
  actor: ActorName;
  previousParticipantIds: string[];
  coreChanged: boolean;
}

export function buildUpdatedNotifications({
  booking,
  actor,
  previousParticipantIds,
  coreChanged,
}: UpdatedNotificationContext): NotificationDraft[] {
  const resourceName = booking.resource.name;
  const period = formatBookingPeriod(booking.startAt, booking.endAt);
  const data = snapshot(booking);
  const previous = new Set(previousParticipantIds);
  const current = getParticipantIds(booking);
  const currentSet = new Set(current);
  const existingParticipantIds = current.filter((userId) => previous.has(userId));
  const addedParticipantIds = current.filter((userId) => !previous.has(userId));
  const removedParticipantIds = previousParticipantIds.filter((userId) => !currentSet.has(userId));
  const drafts: NotificationDraft[] = [];

  if (coreChanged) {
    const recipientIds = new Set<string>([booking.organizerId, ...existingParticipantIds]);
    recipientIds.delete(actor.id);
    for (const userId of recipientIds) {
      drafts.push({
        userId,
        bookingId: booking.id,
        type: 'BOOKING_UPDATED',
        title: 'Бронирование изменено',
        message: `Бронирование «${resourceName}» изменено. Новые параметры: ${period}.`,
        data,
      });
    }
  }

  for (const userId of addedParticipantIds) {
    if (userId === actor.id) continue;
    drafts.push({
      userId,
      bookingId: booking.id,
      type: 'BOOKING_PARTICIPANT_ADDED',
      title: 'Вы добавлены в бронирование',
      message: `${fullName(actor)} добавил(а) вас в бронирование «${resourceName}»: ${period}.`,
      data,
    });
  }

  for (const userId of removedParticipantIds) {
    if (userId === actor.id) continue;
    drafts.push({
      userId,
      bookingId: booking.id,
      type: 'BOOKING_PARTICIPANT_REMOVED',
      title: 'Вы исключены из бронирования',
      message: `Вы больше не участвуете в бронировании «${resourceName}»: ${period}.`,
      data,
    });
  }

  return drafts;
}

export function buildCancelledNotifications(
  booking: BookingRecord,
  actorId: string,
): NotificationDraft[] {
  const recipientIds = new Set<string>([booking.organizerId, ...getParticipantIds(booking)]);
  recipientIds.delete(actorId);
  const period = formatBookingPeriod(booking.startAt, booking.endAt);
  const data = snapshot(booking);

  return [...recipientIds].map((userId) => ({
    userId,
    bookingId: booking.id,
    type: 'BOOKING_CANCELLED' as const,
    title: 'Бронирование отменено',
    message: `Бронирование «${booking.resource.name}» на ${period} отменено${
      booking.cancellationReason ? `: ${booking.cancellationReason}` : '.'
    }`,
    data,
  }));
}

export function buildParticipantAddedNotification(
  booking: BookingRecord,
  actor: ActorName,
): NotificationDraft[] {
  return getParticipantIds(booking)
    .filter((userId) => userId !== actor.id)
    .map((userId) => ({
      userId,
      bookingId: booking.id,
      type: 'BOOKING_PARTICIPANT_ADDED' as const,
      title: 'Вы добавлены в бронирование',
      message: `${fullName(actor)} добавил(а) вас в бронирование «${booking.resource.name}»: ${formatBookingPeriod(
        booking.startAt,
        booking.endAt,
      )}.`,
      data: snapshot(booking),
    }));
}

export function buildParticipantRemovedNotification(
  booking: BookingRecord,
  actorId: string,
  removedUserId: string,
): NotificationDraft[] {
  if (removedUserId === actorId) return [];
  return [
    {
      userId: removedUserId,
      bookingId: booking.id,
      type: 'BOOKING_PARTICIPANT_REMOVED',
      title: 'Вы исключены из бронирования',
      message: `Вы больше не участвуете в бронировании «${booking.resource.name}»: ${formatBookingPeriod(
        booking.startAt,
        booking.endAt,
      )}.`,
      data: snapshot(booking),
    },
  ];
}
