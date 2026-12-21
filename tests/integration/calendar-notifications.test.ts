import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { registerNotificationChannel } from '../../src/modules/notifications/notification.dispatcher.js';
import type { NotificationView } from '../../src/modules/notifications/notifications.select.js';
import {
  at,
  bookingPayload,
  createAdmin,
  createBookingOk,
  createCategory,
  createManager,
  createResource,
  futureBase,
  iso,
  registerUser,
  type TestUser,
} from '../helpers/api.js';
import { closeDatabase, resetDatabase } from '../helpers/db.js';

const app = createApp();
const capturedNotifications: NotificationView[] = [];

registerNotificationChannel({
  name: 'test-capture',
  async send(notification) {
    capturedNotifications.push(notification);
  },
});
registerNotificationChannel({
  name: 'test-failing-delivery',
  async send() {
    throw new Error('Имитация недоступности внешнего канала');
  },
});

beforeEach(async () => {
  await resetDatabase();
  capturedNotifications.length = 0;
});

afterAll(async () => {
  await closeDatabase();
});

async function calendarScenario() {
  const admin = await createAdmin(app);
  const organizer = await registerUser(app, { firstName: 'Olga', lastName: 'Organizer' });
  const participant = await registerUser(app, { firstName: 'Pavel', lastName: 'Participant' });
  const other = await registerUser(app, { firstName: 'Oleg', lastName: 'Other' });
  const manager = await createManager(app, { firstName: 'Maria', lastName: 'Manager' });
  const category = await createCategory(app, admin, { name: 'Calendar category' });
  const resource = await createResource(app, admin, category.id, {
    name: 'Calendar room',
    managerIds: [manager.id],
  });
  const base = futureBase();
  const bookingOne = await createBookingOk(
    app,
    organizer,
    bookingPayload(resource.id, at(base, 60), 60, {
      purpose: 'Секретная встреча организатора',
      participantIds: [participant.id],
    }),
  );
  const bookingTwo = await createBookingOk(
    app,
    participant,
    bookingPayload(resource.id, at(base, 180), 60, {
      purpose: 'Встреча участника',
    }),
  );
  return {
    admin,
    organizer,
    participant,
    other,
    manager,
    category,
    resource,
    base,
    bookingOne,
    bookingTwo,
  };
}

function calendarUrl(base: Date, minutesFrom = 0, minutesTo = 360, extra = '') {
  return `/api/v1/calendar?from=${encodeURIComponent(iso(at(base, minutesFrom)))}&to=${encodeURIComponent(
    iso(at(base, minutesTo)),
  )}${extra}`;
}

async function notificationsOf(user: TestUser, query = '') {
  const response = await request(app)
    .get(`/api/v1/notifications${query}`)
    .set('Authorization', user.authHeader);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body.data as Array<Record<string, any>>;
}

describe('Календарь и доступность', () => {
  it('возвращает полные данные только тем, кому разрешено, и скрывает чужие бронирования за busy-интервалами', async () => {
    const s = await calendarScenario();
    const url = calendarUrl(s.base);

    const organizerCalendar = await request(app)
      .get(url)
      .set('Authorization', s.organizer.authHeader);
    expect(organizerCalendar.status, JSON.stringify(organizerCalendar.body)).toBe(200);
    expect(organizerCalendar.body.data.range).toEqual({
      from: iso(s.base),
      to: iso(at(s.base, 360)),
    });
    expect(organizerCalendar.body.data.timezone).toBe('UTC');
    const organizerItems = organizerCalendar.body.data.items;
    expect(organizerItems).toHaveLength(2);

    const ownItem = organizerItems.find(
      (item: { resourceId: string; visibility: string; id?: string }) =>
        item.visibility === 'full' && item.id === s.bookingOne.id,
    );
    expect(ownItem).toMatchObject({
      visibility: 'full',
      id: s.bookingOne.id,
      purpose: 'Секретная встреча организатора',
      organizer: { id: s.organizer.id },
      participantsCount: 1,
      isMine: true,
    });

    const hiddenItem = organizerItems.find(
      (item: { visibility: string; startAt: string }) =>
        item.visibility === 'busy' && item.startAt === iso(at(s.base, 180)),
    );
    expect(hiddenItem).toMatchObject({
      visibility: 'busy',
      resourceId: s.resource.id,
      resourceName: 'Calendar room',
      categoryId: s.category.id,
      categoryName: 'Calendar category',
      startAt: iso(at(s.base, 180)),
      endAt: iso(at(s.base, 240)),
      status: 'ACTIVE',
    });
    expect(hiddenItem).not.toHaveProperty('id');
    expect(hiddenItem).not.toHaveProperty('purpose');
    expect(hiddenItem).not.toHaveProperty('organizer');
    expect(hiddenItem).not.toHaveProperty('participantsCount');

    const otherCalendar = await request(app).get(url).set('Authorization', s.other.authHeader);
    expect(otherCalendar.status).toBe(200);
    expect(otherCalendar.body.data.items).toHaveLength(2);
    expect(
      otherCalendar.body.data.items.every(
        (item: { visibility: string }) => item.visibility === 'busy',
      ),
    ).toBe(true);
    expect(JSON.stringify(otherCalendar.body)).not.toContain('Секретная встреча');

    const participantCalendar = await request(app)
      .get(url)
      .set('Authorization', s.participant.authHeader);
    expect(participantCalendar.status).toBe(200);
    expect(
      participantCalendar.body.data.items.every(
        (item: { visibility: string }) => item.visibility === 'full',
      ),
    ).toBe(true);
    expect(
      participantCalendar.body.data.items.find(
        (item: { id: string }) => item.id === s.bookingOne.id,
      ).isMine,
    ).toBe(true);

    const managerCalendar = await request(app).get(url).set('Authorization', s.manager.authHeader);
    expect(
      managerCalendar.body.data.items.every(
        (item: { visibility: string }) => item.visibility === 'full',
      ),
    ).toBe(true);

    const adminCalendar = await request(app).get(url).set('Authorization', s.admin.authHeader);
    expect(adminCalendar.body.data.items).toHaveLength(2);
    expect(adminCalendar.body.data.items[0].isMine).toBe(false);
  });

  it('фильтрует календарь по ресурсу, категории и статусу, отклоняет некорректный период', async () => {
    const s = await calendarScenario();
    const adminAuth = s.admin.authHeader;

    const byResource = await request(app)
      .get(calendarUrl(s.base, 0, 360, `&resourceId=${s.resource.id}`))
      .set('Authorization', adminAuth);
    expect(byResource.status).toBe(200);
    expect(byResource.body.data.items).toHaveLength(2);

    const byCategory = await request(app)
      .get(calendarUrl(s.base, 0, 360, `&categoryId=${s.category.id}`))
      .set('Authorization', adminAuth);
    expect(byCategory.body.data.items).toHaveLength(2);

    const unknownCategory = await request(app)
      .get(calendarUrl(s.base, 0, 360, `&categoryId=${crypto.randomUUID()}`))
      .set('Authorization', adminAuth);
    expect(unknownCategory.body.data.items).toHaveLength(0);

    const byStatus = await request(app)
      .get(calendarUrl(s.base, 0, 360, '&status=CANCELLED'))
      .set('Authorization', adminAuth);
    expect(byStatus.status).toBe(200);
    expect(byStatus.body.data.items).toHaveLength(0);

    await request(app)
      .delete(`/api/v1/bookings/${s.bookingTwo.id}`)
      .set('Authorization', s.participant.authHeader)
      .expect(200);

    const activeDefault = await request(app)
      .get(calendarUrl(s.base))
      .set('Authorization', adminAuth);
    expect(activeDefault.body.data.items.map((item: { id: string }) => item.id)).toEqual([
      s.bookingOne.id,
    ]);

    const cancelled = await request(app)
      .get(calendarUrl(s.base, 0, 360, '&status=CANCELLED'))
      .set('Authorization', adminAuth);
    expect(cancelled.body.data.items.map((item: { id: string }) => item.id)).toEqual([
      s.bookingTwo.id,
    ]);

    const all = await request(app)
      .get(calendarUrl(s.base, 0, 360, '&status=ALL'))
      .set('Authorization', adminAuth);
    expect(all.body.data.items).toHaveLength(2);

    const invalidRange = await request(app)
      .get(calendarUrl(s.base, 120, 120))
      .set('Authorization', adminAuth);
    expect(invalidRange.status).toBe(422);
    expect(invalidRange.body.error.details[0].path).toBe('to');

    const tooWide = await request(app)
      .get(
        `/api/v1/calendar?from=${encodeURIComponent(iso(s.base))}&to=${encodeURIComponent(
          iso(at(s.base, 367 * 24 * 60)),
        )}`,
      )
      .set('Authorization', adminAuth);
    expect(tooWide.status).toBe(422);
    expect(tooWide.body.error.details[0].path).toBe('to');

    const badDate = await request(app)
      .get('/api/v1/calendar?from=not-a-date&to=2030-01-01T00:00:00Z')
      .set('Authorization', adminAuth);
    expect(badDate.status).toBe(422);
  });

  it('отдаёт расписание ресурса с учётом роли и проверяет существование ресурса', async () => {
    const s = await calendarScenario();
    const range = `from=${encodeURIComponent(iso(at(s.base, 0)))}&to=${encodeURIComponent(
      iso(at(s.base, 360)),
    )}`;

    const managerSchedule = await request(app)
      .get(`/api/v1/calendar/resources/${s.resource.id}/schedule?${range}`)
      .set('Authorization', s.manager.authHeader);
    expect(managerSchedule.status, JSON.stringify(managerSchedule.body)).toBe(200);
    expect(managerSchedule.body.data.resource).toMatchObject({
      id: s.resource.id,
      name: 'Calendar room',
      managers: [expect.objectContaining({ id: s.manager.id })],
    });
    expect(managerSchedule.body.data.timezone).toBe('UTC');
    expect(managerSchedule.body.data.items).toHaveLength(2);
    expect(
      managerSchedule.body.data.items.every(
        (item: { visibility: string }) => item.visibility === 'full',
      ),
    ).toBe(true);

    const otherSchedule = await request(app)
      .get(`/api/v1/calendar/resources/${s.resource.id}/schedule?${range}`)
      .set('Authorization', s.other.authHeader);
    expect(otherSchedule.status).toBe(200);
    expect(
      otherSchedule.body.data.items.every(
        (item: { visibility: string; id?: string }) =>
          item.visibility === 'busy' && item.id === undefined,
      ),
    ).toBe(true);

    const missing = await request(app)
      .get(`/api/v1/calendar/resources/${crypto.randomUUID()}/schedule?${range}`)
      .set('Authorization', s.manager.authHeader);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('RESOURCE_NOT_FOUND');

    const badRange = await request(app)
      .get(
        `/api/v1/calendar/resources/${s.resource.id}/schedule?from=${encodeURIComponent(
          iso(at(s.base, 360)),
        )}&to=${encodeURIComponent(iso(s.base))}`,
      )
      .set('Authorization', s.manager.authHeader);
    expect(badRange.status).toBe(422);
  });

  it('рассчитывает занятость и свободные интервалы, объединяет соседние бронирования и учитывает неактивность ресурса', async () => {
    const s = await calendarScenario();
    const range = `from=${encodeURIComponent(iso(s.base))}&to=${encodeURIComponent(
      iso(at(s.base, 240)),
    )}`;
    const availabilityUrl = `/api/v1/calendar/resources/${s.resource.id}/availability?${range}`;

    const initial = await request(app)
      .get(availabilityUrl)
      .set('Authorization', s.other.authHeader);
    expect(initial.status, JSON.stringify(initial.body)).toBe(200);
    expect(initial.body.data).toMatchObject({
      resource: {
        id: s.resource.id,
        name: 'Calendar room',
        categoryId: s.category.id,
        isActive: true,
      },
      range: { from: iso(s.base), to: iso(at(s.base, 240)) },
      bookableFrom: iso(s.base),
      timezone: 'UTC',
      isAvailable: true,
      busy: [
        { startAt: iso(at(s.base, 60)), endAt: iso(at(s.base, 120)) },
        { startAt: iso(at(s.base, 180)), endAt: iso(at(s.base, 240)) },
      ],
      free: [
        { startAt: iso(s.base), endAt: iso(at(s.base, 60)) },
        { startAt: iso(at(s.base, 120)), endAt: iso(at(s.base, 180)) },
      ],
    });
    expect(initial.body.data.generatedAt).toEqual(expect.any(String));

    // Заполняем промежуток [120, 180): оба соседних интервала становятся одним занятым [60, 240).
    await createBookingOk(app, s.other, bookingPayload(s.resource.id, at(s.base, 120), 60));
    const merged = await request(app).get(availabilityUrl).set('Authorization', s.other.authHeader);
    expect(merged.status).toBe(200);
    expect(merged.body.data.busy).toEqual([
      { startAt: iso(at(s.base, 60)), endAt: iso(at(s.base, 240)) },
    ]);
    expect(merged.body.data.free).toEqual([{ startAt: iso(s.base), endAt: iso(at(s.base, 60)) }]);

    const deactivated = await request(app)
      .patch(`/api/v1/resources/${s.resource.id}`)
      .set('Authorization', s.admin.authHeader)
      .send({ isActive: false });
    expect(deactivated.status).toBe(200);

    const inactive = await request(app)
      .get(availabilityUrl)
      .set('Authorization', s.other.authHeader);
    expect(inactive.status).toBe(200);
    expect(inactive.body.data.isAvailable).toBe(false);
    expect(inactive.body.data.free).toEqual([]);
    expect(inactive.body.data.busy).toEqual([
      { startAt: iso(at(s.base, 60)), endAt: iso(at(s.base, 240)) },
    ]);

    const missing = await request(app)
      .get(
        `/api/v1/calendar/resources/${crypto.randomUUID()}/availability?from=${encodeURIComponent(
          iso(s.base),
        )}&to=${encodeURIComponent(iso(at(s.base, 240)))}`,
      )
      .set('Authorization', s.other.authHeader);
    expect(missing.status).toBe(404);
  });
});

describe('Уведомления', () => {
  it('хранит, фильтрует, пагинирует уведомления и управляет статусом прочтения', async () => {
    const s = await calendarScenario();
    const thirdBooking = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, at(s.base, 300), 60),
    );
    expect(thirdBooking.id).toEqual(expect.any(String));

    const organizerCreated = await notificationsOf(s.organizer, '?type=BOOKING_CREATED');
    expect(organizerCreated).toHaveLength(2);
    expect((await notificationsOf(s.participant, '?type=BOOKING_CREATED')).length).toBe(1);
    expect((await notificationsOf(s.participant, '?type=BOOKING_PARTICIPANT_ADDED')).length).toBe(
      1,
    );
    expect(await notificationsOf(s.other)).toHaveLength(0);

    const unread = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', s.organizer.authHeader);
    expect(unread.status).toBe(200);
    expect(unread.body.data).toEqual({ unreadCount: 2 });

    const firstPage = await request(app)
      .get('/api/v1/notifications?limit=1&page=1&unreadOnly=true&sortOrder=desc')
      .set('Authorization', s.organizer.authHeader);
    expect(firstPage.status).toBe(200);
    expect(firstPage.body.data).toHaveLength(1);
    expect(firstPage.body.meta.pagination).toMatchObject({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2,
      hasNextPage: true,
      hasPreviousPage: false,
    });
    const notificationId = firstPage.body.data[0].id as string;

    const otherCannotRead = await request(app)
      .patch(`/api/v1/notifications/${notificationId}/read`)
      .set('Authorization', s.other.authHeader);
    expect(otherCannotRead.status).toBe(404);
    expect(otherCannotRead.body.error.code).toBe('NOTIFICATION_NOT_FOUND');

    const marked = await request(app)
      .patch(`/api/v1/notifications/${notificationId}/read`)
      .set('Authorization', s.organizer.authHeader);
    expect(marked.status, JSON.stringify(marked.body)).toBe(200);
    expect(marked.body.data).toMatchObject({ id: notificationId, isRead: true });
    expect(marked.body.data.readAt).toEqual(expect.any(String));
    const readAt = marked.body.data.readAt;

    const markedAgain = await request(app)
      .patch(`/api/v1/notifications/${notificationId}/read`)
      .set('Authorization', s.organizer.authHeader);
    expect(markedAgain.status).toBe(200);
    expect(markedAgain.body.data.readAt).toBe(readAt);

    const afterOne = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', s.organizer.authHeader);
    expect(afterOne.body.data.unreadCount).toBe(1);
    const unreadOnly = await request(app)
      .get('/api/v1/notifications?unreadOnly=true')
      .set('Authorization', s.organizer.authHeader);
    expect(unreadOnly.body.data).toHaveLength(1);
    expect(unreadOnly.body.data[0].id).not.toBe(notificationId);

    const markedAll = await request(app)
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', s.organizer.authHeader);
    expect(markedAll.status).toBe(200);
    expect(markedAll.body.data).toEqual({ updatedCount: 1 });
    const afterAll = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', s.organizer.authHeader);
    expect(afterAll.body.data.unreadCount).toBe(0);
    const markedAllAgain = await request(app)
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', s.organizer.authHeader);
    expect(markedAllAgain.body.data).toEqual({ updatedCount: 0 });

    // Уведомления другого пользователя не затронуты.
    const participantUnread = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', s.participant.authHeader);
    expect(participantUnread.body.data.unreadCount).toBe(2);
  });

  it('передаёт сохранённые уведомления в зарегистрированные каналы доставки и переживает сбой внешнего канала', async () => {
    const s = await calendarScenario();
    capturedNotifications.length = 0;
    const booking = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, at(s.base, 420), 60, { participantIds: [s.other.id] }),
    );

    expect(capturedNotifications.map((item) => item.bookingId)).toEqual(
      expect.arrayContaining([booking.id]),
    );
    expect(
      capturedNotifications.filter(
        (item) => item.bookingId === booking.id && item.type === 'BOOKING_CREATED',
      ),
    ).toHaveLength(1);
    expect(
      capturedNotifications.filter(
        (item) =>
          item.bookingId === booking.id &&
          item.type === 'BOOKING_PARTICIPANT_ADDED' &&
          item.title === 'Вы добавлены в бронирование',
      ),
    ).toHaveLength(1);

    const stored = await prismaNotificationCount(booking.id);
    expect(stored).toBe(2);
  });
});

async function prismaNotificationCount(bookingId: string): Promise<number> {
  const { prisma } = await import('../../src/lib/prisma.js');
  return prisma.notification.count({ where: { bookingId } });
}
