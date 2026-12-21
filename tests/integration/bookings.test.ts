import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import {
  at,
  bookingPayload,
  createAdmin,
  createBooking,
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

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await closeDatabase();
});

async function availabilityScenario() {
  const admin = await createAdmin(app);
  const organizer = await registerUser(app, { firstName: 'Olga', lastName: 'Organizer' });
  const other = await registerUser(app, { firstName: 'Oleg', lastName: 'Other' });
  const participant = await registerUser(app, { firstName: 'Pavel', lastName: 'Participant' });
  const manager = await createManager(app, { firstName: 'Maria', lastName: 'Manager' });
  const unassignedManager = await createManager(app, {
    firstName: 'Nikolay',
    lastName: 'Observer',
  });
  const category = await createCategory(app, admin, { name: 'Переговорные комнаты' });
  const resource = await createResource(app, admin, category.id, {
    name: 'Переговорная «Север»',
    managerIds: [manager.id],
  });
  return {
    admin,
    organizer,
    other,
    participant,
    manager,
    unassignedManager,
    category,
    resource,
    base: futureBase(),
  };
}

async function notificationsOf(user: TestUser, query = '') {
  const response = await request(app)
    .get(`/api/v1/notifications${query}`)
    .set('Authorization', user.authHeader);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body.data as Array<Record<string, any>>;
}

describe('Создание бронирований', () => {
  it('создаёт бронирование по endAt, добавляет участников и сохраняет уведомления', async () => {
    const s = await availabilityScenario();
    const start = at(s.base, 60);
    const end = at(start, 90);

    const response = await createBooking(app, s.organizer, {
      resourceId: s.resource.id,
      startAt: iso(start),
      endAt: iso(end),
      purpose: '  Квартальное планирование  ',
      participantIds: [s.participant.id, s.participant.id, s.organizer.id, s.other.id],
    });

    expect(response.status, JSON.stringify(response.body)).toBe(201);
    const booking = response.body.data;
    expect(booking).toMatchObject({
      resourceId: s.resource.id,
      organizerId: s.organizer.id,
      purpose: 'Квартальное планирование',
      startAt: iso(start),
      endAt: iso(end),
      durationMinutes: 90,
      status: 'ACTIVE',
      cancellationReason: null,
      resource: {
        id: s.resource.id,
        name: 'Переговорная «Север»',
        category: { id: s.category.id, name: 'Переговорные комнаты' },
        isActive: true,
        isArchived: false,
      },
      organizer: { id: s.organizer.id, firstName: 'Olga', lastName: 'Organizer' },
    });
    expect(new Set(booking.participantIds)).toEqual(new Set([s.participant.id, s.other.id]));
    expect(booking.participants).toHaveLength(2);
    expect(booking.participants[0]).toMatchObject({
      id: expect.any(String),
      addedAt: expect.any(String),
    });

    const organizerNotifications = await notificationsOf(s.organizer);
    expect(organizerNotifications).toHaveLength(1);
    expect(organizerNotifications[0]).toMatchObject({
      bookingId: booking.id,
      type: 'BOOKING_CREATED',
      title: 'Бронирование создано',
      isRead: false,
      readAt: null,
    });
    expect(organizerNotifications[0]!.message).toContain('Переговорная «Север»');
    expect(organizerNotifications[0]!.data).toMatchObject({
      bookingId: booking.id,
      resourceId: s.resource.id,
      status: 'ACTIVE',
    });

    for (const invitee of [s.participant, s.other]) {
      const notifications = await notificationsOf(invitee);
      expect(notifications).toHaveLength(1);
      expect(notifications[0]).toMatchObject({
        bookingId: booking.id,
        type: 'BOOKING_PARTICIPANT_ADDED',
        title: 'Вы добавлены в бронирование',
      });
      expect(notifications[0]!.message).toContain('Olga Organizer');
    }
    expect(await notificationsOf(s.admin)).toHaveLength(0);
  });

  it('поддерживает durationMinutes, граничные интервалы [start, end) и понятный конфликт', async () => {
    const s = await availabilityScenario();
    const start = at(s.base, 60);

    const original = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, start, 60),
    );
    expect(original.durationMinutes).toBe(60);

    const conflicts = [
      { start: at(start, 30), duration: 30 },
      { start: at(start, -30), duration: 90 },
      { start: at(start, 45), duration: 15 },
      { start, duration: 60 },
    ];
    for (const candidate of conflicts) {
      const response = await createBooking(
        app,
        s.other,
        bookingPayload(s.resource.id, candidate.start, candidate.duration),
      );
      expect(response.status, JSON.stringify(response.body)).toBe(409);
      expect(response.body).toMatchObject({
        success: false,
        error: { code: 'BOOKING_CONFLICT' },
      });
      expect(response.body.error.message).toContain('уже забронирован');
      expect(response.body.error).not.toHaveProperty('details');
    }

    // Соседние интервалы не пересекаются: [start-60, start) и [start+60, start+120).
    const before = await createBookingOk(
      app,
      s.other,
      bookingPayload(s.resource.id, at(start, -60), 60),
    );
    const after = await createBookingOk(
      app,
      s.participant,
      bookingPayload(s.resource.id, at(start, 60), 60),
    );
    expect(before.endAt).toBe(iso(start));
    expect(after.startAt).toBe(iso(at(start, 60)));
    expect(await prisma.booking.count({ where: { resourceId: s.resource.id } })).toBe(3);
  });

  it('при одновременных запросах создаёт только одно пересекающееся бронирование', async () => {
    const s = await availabilityScenario();
    const start = at(s.base, 60);
    const payload = bookingPayload(s.resource.id, start, 60);

    const [first, second] = await Promise.all([
      createBooking(app, s.organizer, payload),
      createBooking(app, s.other, payload),
    ]);

    expect([first.status, second.status].sort()).toEqual([201, 409]);
    const conflict = first.status === 409 ? first : second;
    expect(conflict.body.error.code).toBe('BOOKING_CONFLICT');
    expect(
      await prisma.booking.count({
        where: { resourceId: s.resource.id, status: 'ACTIVE' },
      }),
    ).toBe(1);
  });

  it('защищает от пересечений на уровне PostgreSQL даже в обход сервиса', async () => {
    const s = await availabilityScenario();
    const start = at(s.base, 60);
    await createBookingOk(app, s.organizer, bookingPayload(s.resource.id, start, 60));

    const constraints = await prisma.$queryRaw<
      Array<{ conname: string; contype: string; definition: string }>
    >`
      SELECT conname,
             contype::text AS contype,
             pg_get_constraintdef(oid) AS definition
      FROM pg_constraint
      WHERE conrelid = '"bookings"'::regclass
        AND conname = 'bookings_no_overlapping_active'
    `;
    expect(constraints).toHaveLength(1);
    expect(constraints[0]!.contype).toBe('x');
    expect(constraints[0]!.definition).toContain('tstzrange');
    expect(constraints[0]!.definition).toContain('resource_id');

    let caught: unknown;
    try {
      await prisma.booking.create({
        data: {
          resourceId: s.resource.id,
          organizerId: s.other.id,
          purpose: 'Прямая вставка в обход сервиса',
          startAt: at(start, 30),
          endAt: at(start, 90),
          status: 'ACTIVE',
        },
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeDefined();
    const serialized = `${(caught as Error).message} ${JSON.stringify(
      (caught as { meta?: unknown }).meta ?? {},
    )}`;
    expect(serialized).toMatch(/23P01|bookings_no_overlapping_active|exclusion/i);
    expect(await prisma.booking.count({ where: { resourceId: s.resource.id } })).toBe(1);
  });
});

describe('Редактирование и отмена', () => {
  it('проверяет конфликты при изменении, исключает текущее бронирование и сохраняет длительность', async () => {
    const s = await availabilityScenario();
    const start = at(s.base, 60);
    const bookingA = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, start, 60),
    );
    await createBookingOk(app, s.other, bookingPayload(s.resource.id, at(start, 120), 60));

    // Собственное бронирование не конфликтует само с собой.
    const extended = await request(app)
      .patch(`/api/v1/bookings/${bookingA.id}`)
      .set('Authorization', s.organizer.authHeader)
      .send({ durationMinutes: 120 });
    expect(extended.status, JSON.stringify(extended.body)).toBe(200);
    expect(extended.body.data).toMatchObject({
      startAt: iso(start),
      endAt: iso(at(start, 120)),
      durationMinutes: 120,
    });

    const tooLong = await request(app)
      .patch(`/api/v1/bookings/${bookingA.id}`)
      .set('Authorization', s.organizer.authHeader)
      .send({ durationMinutes: 121 });
    expect(tooLong.status).toBe(409);
    expect(tooLong.body.error.code).toBe('BOOKING_CONFLICT');

    const unchanged = await request(app)
      .get(`/api/v1/bookings/${bookingA.id}`)
      .set('Authorization', s.organizer.authHeader);
    expect(unchanged.body.data.durationMinutes).toBe(120);
    expect(unchanged.body.data.endAt).toBe(iso(at(start, 120)));

    // Только startAt: длительность 120 минут сохраняется, новый интервал пересекает второе бронирование.
    const shiftConflict = await request(app)
      .patch(`/api/v1/bookings/${bookingA.id}`)
      .set('Authorization', s.organizer.authHeader)
      .send({ startAt: iso(at(start, 15)) });
    expect(shiftConflict.status).toBe(409);
    expect(shiftConflict.body.error.code).toBe('BOOKING_CONFLICT');

    const shiftedWithDuration = await request(app)
      .patch(`/api/v1/bookings/${bookingA.id}`)
      .set('Authorization', s.organizer.authHeader)
      .send({ startAt: iso(at(start, 15)), durationMinutes: 60 });
    expect(shiftedWithDuration.status, JSON.stringify(shiftedWithDuration.body)).toBe(200);
    expect(shiftedWithDuration.body.data).toMatchObject({
      startAt: iso(at(start, 15)),
      endAt: iso(at(start, 75)),
      durationMinutes: 60,
    });

    const later = await request(app)
      .patch(`/api/v1/bookings/${bookingA.id}`)
      .set('Authorization', s.organizer.authHeader)
      .send({ startAt: iso(at(start, 30)) });
    expect(later.status).toBe(200);
    expect(later.body.data).toMatchObject({
      startAt: iso(at(start, 30)),
      endAt: iso(at(start, 90)),
      durationMinutes: 60,
    });
  });

  it('обновляет участников, рассылает уведомления только затронутым пользователям и запрещает редактирование чужим', async () => {
    const s = await availabilityScenario();
    const start = at(s.base, 60);
    const booking = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, start, 60, { participantIds: [s.participant.id] }),
    );

    const updated = await request(app)
      .patch(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.organizer.authHeader)
      .send({ purpose: 'Обновлённая цель', participantIds: [s.other.id] });
    expect(updated.status, JSON.stringify(updated.body)).toBe(200);
    expect(updated.body.data).toMatchObject({ purpose: 'Обновлённая цель' });
    expect(updated.body.data.participantIds).toEqual([s.other.id]);

    // Организатор — автор изменения, ему уведомление об изменении не создаётся.
    expect((await notificationsOf(s.organizer, '?type=BOOKING_UPDATED')).length).toBe(0);
    expect((await notificationsOf(s.participant, '?type=BOOKING_PARTICIPANT_REMOVED')).length).toBe(
      1,
    );
    expect((await notificationsOf(s.participant, '?type=BOOKING_UPDATED')).length).toBe(0);
    expect((await notificationsOf(s.other, '?type=BOOKING_PARTICIPANT_ADDED')).length).toBe(1);
    expect((await notificationsOf(s.other, '?type=BOOKING_UPDATED')).length).toBe(0);

    // Исключённый участник теряет доступ, новый участник его получает.
    await request(app)
      .get(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.participant.authHeader)
      .expect(404);
    await request(app)
      .get(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.other.authHeader)
      .expect(200);

    const adminUpdate = await request(app)
      .patch(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.admin.authHeader)
      .send({ purpose: 'Цель изменена администратором' });
    expect(adminUpdate.status).toBe(200);

    const organizerUpdates = await notificationsOf(s.organizer, '?type=BOOKING_UPDATED');
    expect(organizerUpdates).toHaveLength(1);
    expect(organizerUpdates[0]).toMatchObject({
      title: 'Бронирование изменено',
      bookingId: booking.id,
    });
    const participantUpdates = await notificationsOf(s.other, '?type=BOOKING_UPDATED');
    expect(participantUpdates).toHaveLength(1);
    expect(participantUpdates[0]!.message).toContain('изменено');
    expect(participantUpdates[0]!.data).toMatchObject({
      purpose: 'Цель изменена администратором',
    });
    expect((await notificationsOf(s.admin, '?type=BOOKING_UPDATED')).length).toBe(0);
  });

  it('отменяет бронирование, освобождает интервал, сохраняет историю и уведомляет участников', async () => {
    const s = await availabilityScenario();
    const start = at(s.base, 60);
    const booking = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, start, 60, { participantIds: [s.participant.id] }),
    );

    await request(app)
      .delete(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.participant.authHeader)
      .expect(403);
    await request(app)
      .delete(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.other.authHeader)
      .expect(404);

    const cancelled = await request(app)
      .delete(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.organizer.authHeader)
      .send({ reason: 'Изменились планы' });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    expect(cancelled.body.data).toMatchObject({
      status: 'CANCELLED',
      cancellationReason: 'Изменились планы',
      cancelledById: s.organizer.id,
      cancelledBy: { id: s.organizer.id },
      cancelledAt: expect.any(String),
    });

    const participantCancelled = await notificationsOf(s.participant, '?type=BOOKING_CANCELLED');
    expect(participantCancelled).toHaveLength(1);
    expect(participantCancelled[0]!.message).toContain('Изменились планы');
    expect((await notificationsOf(s.organizer, '?type=BOOKING_CANCELLED')).length).toBe(0);

    const editCancelled = await request(app)
      .patch(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.organizer.authHeader)
      .send({ purpose: 'Нельзя изменить отменённое' });
    expect(editCancelled.status).toBe(409);
    expect(editCancelled.body.error.code).toBe('BOOKING_CANCELLED');

    const cancelAgain = await request(app)
      .delete(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.organizer.authHeader);
    expect(cancelAgain.status).toBe(409);
    expect(cancelAgain.body.error.code).toBe('BOOKING_ALREADY_CANCELLED');

    const rebooked = await createBookingOk(app, s.other, bookingPayload(s.resource.id, start, 60));
    expect(rebooked.status).toBe('ACTIVE');
    expect(rebooked.organizerId).toBe(s.other.id);

    const history = await request(app)
      .get('/api/v1/bookings/history')
      .set('Authorization', s.organizer.authHeader);
    expect(history.status).toBe(200);
    expect(history.body.data.map((item: { id: string }) => item.id)).toContain(booking.id);
    expect(history.body.data.find((item: { id: string }) => item.id === booking.id).status).toBe(
      'CANCELLED',
    );
  });
});

describe('Права доступа, списки и участники', () => {
  it('разграничивает просмотр и управление для участника, менеджера ресурса и администратора', async () => {
    const s = await availabilityScenario();
    const start = at(s.base, 60);
    const booking = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, start, 60, { participantIds: [s.participant.id] }),
    );
    const secondResource = await createResource(app, s.admin, s.category.id, {
      name: 'Ресурс без ответственного',
    });

    await request(app)
      .get(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.other.authHeader)
      .expect(404);
    await request(app)
      .patch(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.other.authHeader)
      .send({ purpose: 'Чужое изменение' })
      .expect(404);
    await request(app)
      .delete(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.other.authHeader)
      .expect(404);
    await request(app)
      .get(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.unassignedManager.authHeader)
      .expect(404);

    await request(app)
      .get(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.participant.authHeader)
      .expect(200);
    await request(app)
      .patch(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.participant.authHeader)
      .send({ purpose: 'Участник не управляет' })
      .expect(403);
    await request(app)
      .delete(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.participant.authHeader)
      .expect(403);
    await request(app)
      .post(`/api/v1/bookings/${booking.id}/participants`)
      .set('Authorization', s.participant.authHeader)
      .send({ userId: s.other.id })
      .expect(403);

    const managerUpdate = await request(app)
      .patch(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.manager.authHeader)
      .send({ purpose: 'Цель уточнена ответственным' });
    expect(managerUpdate.status, JSON.stringify(managerUpdate.body)).toBe(200);
    expect(managerUpdate.body.data.purpose).toBe('Цель уточнена ответственным');

    // Ответственный за текущий ресурс не может перенести чужое бронирование на неуправляемый ресурс.
    const managerMove = await request(app)
      .patch(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.manager.authHeader)
      .send({ resourceId: secondResource.id });
    expect(managerMove.status).toBe(403);

    // Владелец бронирования может перенести его на любой активный ресурс.
    const ownerMove = await request(app)
      .patch(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.organizer.authHeader)
      .send({ resourceId: secondResource.id });
    expect(ownerMove.status, JSON.stringify(ownerMove.body)).toBe(200);
    expect(ownerMove.body.data.resourceId).toBe(secondResource.id);

    // После переноса прежний ответственный больше не управляет этим бронированием.
    await request(app)
      .patch(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.manager.authHeader)
      .send({ purpose: 'Старый ответственный' })
      .expect(404);

    const adminView = await request(app)
      .get(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.admin.authHeader);
    expect(adminView.status).toBe(200);
    const adminEdit = await request(app)
      .patch(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.admin.authHeader)
      .send({ purpose: 'Цель изменена администратором' });
    expect(adminEdit.status).toBe(200);
  });

  it('отменяет чужое бронирование ответственным за ресурс и уведомляет организатора и участников', async () => {
    const s = await availabilityScenario();
    const start = at(s.base, 60);
    const booking = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, start, 60, { participantIds: [s.participant.id] }),
    );

    const cancelled = await request(app)
      .delete(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.manager.authHeader)
      .send({ reason: 'Ресурс нужен для обслуживания' });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    expect(cancelled.body.data.status).toBe('CANCELLED');

    for (const recipient of [s.organizer, s.participant]) {
      const list = await notificationsOf(recipient, '?type=BOOKING_CANCELLED');
      expect(list).toHaveLength(1);
      expect(list[0]!.message).toContain('обслуживания');
    }
    expect((await notificationsOf(s.manager, '?type=BOOKING_CANCELLED')).length).toBe(0);
  });

  it('ограничивает общий список бронирований и поддерживает фильтры, сортировку и пагинацию', async () => {
    const s = await availabilityScenario();
    const start = at(s.base, 60);
    const bookingA = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, start, 60, { participantIds: [s.participant.id] }),
    );
    const bookingB = await createBookingOk(
      app,
      s.other,
      bookingPayload(s.resource.id, at(s.base, 240), 60),
    );
    const bookingC = await createBookingOk(
      app,
      s.participant,
      bookingPayload(s.resource.id, at(s.base, 420), 60),
    );

    const forOther = await request(app)
      .get('/api/v1/bookings')
      .set('Authorization', s.other.authHeader);
    expect(forOther.status).toBe(200);
    expect(forOther.body.data.map((item: { id: string }) => item.id)).toEqual([bookingB.id]);

    const forParticipant = await request(app)
      .get('/api/v1/bookings')
      .set('Authorization', s.participant.authHeader);
    expect(new Set(forParticipant.body.data.map((item: { id: string }) => item.id))).toEqual(
      new Set([bookingA.id, bookingC.id]),
    );

    const forManager = await request(app)
      .get('/api/v1/bookings')
      .set('Authorization', s.manager.authHeader);
    expect(new Set(forManager.body.data.map((item: { id: string }) => item.id))).toEqual(
      new Set([bookingA.id, bookingB.id, bookingC.id]),
    );

    const forUnassigned = await request(app)
      .get('/api/v1/bookings')
      .set('Authorization', s.unassignedManager.authHeader);
    expect(forUnassigned.body.data).toHaveLength(0);

    const allForAdmin = await request(app)
      .get('/api/v1/bookings')
      .set('Authorization', s.admin.authHeader);
    expect(allForAdmin.status).toBe(200);
    expect(allForAdmin.body.data).toHaveLength(3);
    expect(allForAdmin.body.meta.pagination.total).toBe(3);

    const period = await request(app)
      .get(
        `/api/v1/bookings?from=${encodeURIComponent(iso(at(s.base, 90)))}&to=${encodeURIComponent(
          iso(at(s.base, 360)),
        )}&sortBy=startAt&sortOrder=asc`,
      )
      .set('Authorization', s.admin.authHeader);
    expect(period.status, JSON.stringify(period.body)).toBe(200);
    expect(period.body.data.map((item: { id: string }) => item.id)).toEqual([
      bookingA.id,
      bookingB.id,
    ]);

    const byCategory = await request(app)
      .get(`/api/v1/bookings?categoryId=${s.category.id}`)
      .set('Authorization', s.admin.authHeader);
    expect(byCategory.body.data).toHaveLength(3);

    const byOrganizer = await request(app)
      .get(`/api/v1/bookings?organizerId=${s.organizer.id}`)
      .set('Authorization', s.admin.authHeader);
    expect(byOrganizer.body.data.map((item: { id: string }) => item.id)).toEqual([bookingA.id]);

    const byParticipant = await request(app)
      .get(`/api/v1/bookings?participantId=${s.participant.id}`)
      .set('Authorization', s.admin.authHeader);
    expect(byParticipant.body.data.map((item: { id: string }) => item.id)).toEqual([bookingA.id]);

    const secondPage = await request(app)
      .get('/api/v1/bookings?limit=1&page=2&sortBy=startAt&sortOrder=asc')
      .set('Authorization', s.admin.authHeader);
    expect(secondPage.status).toBe(200);
    expect(secondPage.body.data.map((item: { id: string }) => item.id)).toEqual([bookingB.id]);
    expect(secondPage.body.meta.pagination).toMatchObject({
      page: 2,
      limit: 1,
      total: 3,
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: true,
    });

    await request(app)
      .patch(`/api/v1/bookings/${bookingC.id}`)
      .set('Authorization', s.participant.authHeader)
      .send({ purpose: 'Будет отменено' })
      .expect(200);
    await request(app)
      .delete(`/api/v1/bookings/${bookingC.id}`)
      .set('Authorization', s.participant.authHeader)
      .expect(200);
    const cancelledOnly = await request(app)
      .get('/api/v1/bookings?status=CANCELLED')
      .set('Authorization', s.admin.authHeader);
    expect(cancelledOnly.body.data.map((item: { id: string }) => item.id)).toEqual([bookingC.id]);
  });

  it('возвращает предстоящие бронирования и историю текущего пользователя', async () => {
    const s = await availabilityScenario();
    const bookingA = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, at(s.base, 60), 60, { participantIds: [s.participant.id] }),
    );
    const bookingB = await createBookingOk(
      app,
      s.participant,
      bookingPayload(s.resource.id, at(s.base, 120), 60),
    );
    const bookingC = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, at(s.base, 600), 60),
    );
    const bookingD = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, at(s.base, 300), 60),
    );
    await request(app)
      .delete(`/api/v1/bookings/${bookingD.id}`)
      .set('Authorization', s.organizer.authHeader)
      .expect(200);

    const upcomingOrganizer = await request(app)
      .get('/api/v1/bookings/upcoming')
      .set('Authorization', s.organizer.authHeader);
    expect(upcomingOrganizer.status).toBe(200);
    expect(upcomingOrganizer.body.data.map((item: { id: string }) => item.id)).toEqual([
      bookingA.id,
      bookingC.id,
    ]);

    const upcomingParticipant = await request(app)
      .get('/api/v1/bookings/upcoming')
      .set('Authorization', s.participant.authHeader);
    expect(upcomingParticipant.body.data.map((item: { id: string }) => item.id)).toEqual([
      bookingA.id,
      bookingB.id,
    ]);

    const oneDay = await request(app)
      .get('/api/v1/bookings/upcoming?days=1')
      .set('Authorization', s.organizer.authHeader);
    expect(oneDay.body.data).toHaveLength(0);

    const threeDays = await request(app)
      .get('/api/v1/bookings/upcoming?days=4&limit=1&page=2')
      .set('Authorization', s.organizer.authHeader);
    expect(threeDays.status).toBe(200);
    expect(threeDays.body.data.map((item: { id: string }) => item.id)).toEqual([bookingC.id]);
    expect(threeDays.body.meta.pagination.total).toBe(2);

    const historyBefore = await request(app)
      .get('/api/v1/bookings/history')
      .set('Authorization', s.organizer.authHeader);
    expect(historyBefore.status).toBe(200);
    expect(historyBefore.body.data.map((item: { id: string }) => item.id)).toEqual([bookingD.id]);

    // Перемещаем активное бронирование в прошлое напрямую в БД, чтобы проверить историю.
    await prisma.booking.update({
      where: { id: bookingC.id },
      data: {
        startAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
        endAt: new Date(Date.now() - 60 * 60 * 1000),
      },
    });

    const upcomingAfter = await request(app)
      .get('/api/v1/bookings/upcoming')
      .set('Authorization', s.organizer.authHeader);
    expect(upcomingAfter.body.data.map((item: { id: string }) => item.id)).toEqual([bookingA.id]);

    const historyAfter = await request(app)
      .get('/api/v1/bookings/history')
      .set('Authorization', s.organizer.authHeader);
    expect(new Set(historyAfter.body.data.map((item: { id: string }) => item.id))).toEqual(
      new Set([bookingC.id, bookingD.id]),
    );
    expect(historyAfter.body.data[0].id).toBe(bookingD.id);
  });

  it('добавляет и удаляет участников с проверкой прав, дубликатов и уведомлений', async () => {
    const s = await availabilityScenario();
    const start = at(s.base, 60);
    const booking = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, start, 60),
    );

    const added = await request(app)
      .post(`/api/v1/bookings/${booking.id}/participants`)
      .set('Authorization', s.organizer.authHeader)
      .send({ userId: s.participant.id });
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    expect(added.body.data.participantIds).toEqual([s.participant.id]);

    const duplicate = await request(app)
      .post(`/api/v1/bookings/${booking.id}/participants`)
      .set('Authorization', s.organizer.authHeader)
      .send({ userId: s.participant.id });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('PARTICIPANT_ALREADY_EXISTS');

    const organizerAsParticipant = await request(app)
      .post(`/api/v1/bookings/${booking.id}/participants`)
      .set('Authorization', s.organizer.authHeader)
      .send({ userId: s.organizer.id });
    expect(organizerAsParticipant.status).toBe(409);

    const unknownUser = await request(app)
      .post(`/api/v1/bookings/${booking.id}/participants`)
      .set('Authorization', s.organizer.authHeader)
      .send({ userId: crypto.randomUUID() });
    expect(unknownUser.status).toBe(422);

    await request(app)
      .post(`/api/v1/bookings/${booking.id}/participants`)
      .set('Authorization', s.participant.authHeader)
      .send({ userId: s.other.id })
      .expect(403);

    const participantNotifications = await notificationsOf(
      s.participant,
      '?type=BOOKING_PARTICIPANT_ADDED',
    );
    expect(participantNotifications).toHaveLength(1);
    expect(participantNotifications[0]!.bookingId).toBe(booking.id);

    const listed = await request(app)
      .get(`/api/v1/bookings/${booking.id}/participants`)
      .set('Authorization', s.other.authHeader);
    expect(listed.status).toBe(404);
    const listedByOrganizer = await request(app)
      .get(`/api/v1/bookings/${booking.id}/participants`)
      .set('Authorization', s.organizer.authHeader);
    expect(listedByOrganizer.status).toBe(200);
    expect(listedByOrganizer.body.data).toHaveLength(1);
    expect(listedByOrganizer.body.data[0]).toMatchObject({ id: s.participant.id });

    await request(app)
      .delete(`/api/v1/bookings/${booking.id}/participants/${s.participant.id}`)
      .set('Authorization', s.participant.authHeader)
      .expect(403);
    await request(app)
      .delete(`/api/v1/bookings/${booking.id}/participants/${s.other.id}`)
      .set('Authorization', s.organizer.authHeader)
      .expect(404);

    const removed = await request(app)
      .delete(`/api/v1/bookings/${booking.id}/participants/${s.participant.id}`)
      .set('Authorization', s.organizer.authHeader);
    expect(removed.status).toBe(204);
    await request(app)
      .get(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.participant.authHeader)
      .expect(404);
    expect((await notificationsOf(s.participant, '?type=BOOKING_PARTICIPANT_REMOVED')).length).toBe(
      1,
    );

    // Администратор может добавить участника в чужое бронирование.
    const addedByAdmin = await request(app)
      .post(`/api/v1/bookings/${booking.id}/participants`)
      .set('Authorization', s.admin.authHeader)
      .send({ userId: s.other.id });
    expect(addedByAdmin.status).toBe(201);
    expect(addedByAdmin.body.data.participantIds).toEqual([s.other.id]);

    await request(app)
      .patch(`/api/v1/users/${s.participant.id}`)
      .set('Authorization', s.admin.authHeader)
      .send({ isActive: false })
      .expect(200);
    const inactiveAdded = await request(app)
      .post(`/api/v1/bookings/${booking.id}/participants`)
      .set('Authorization', s.organizer.authHeader)
      .send({ userId: s.participant.id });
    expect(inactiveAdded.status).toBe(422);
  });
});

describe('Валидация и временные зоны', () => {
  it('отклоняет некорректные интервалы, недоступные ресурсы и несуществующих участников', async () => {
    const s = await availabilityScenario();
    const start = at(s.base, 60);
    const inactiveResource = await createResource(app, s.admin, s.category.id, {
      name: 'Неактивный ресурс',
      isActive: false,
    });

    const both = await createBooking(app, s.organizer, {
      resourceId: s.resource.id,
      startAt: iso(start),
      endAt: iso(at(start, 60)),
      durationMinutes: 60,
      purpose: 'Некорректные поля',
    });
    expect(both.status).toBe(422);

    const neither = await createBooking(app, s.organizer, {
      resourceId: s.resource.id,
      startAt: iso(start),
      purpose: 'Нет длительности',
    });
    expect(neither.status).toBe(422);

    const past = await createBooking(
      app,
      s.organizer,
      bookingPayload(s.resource.id, new Date(Date.now() - 60 * 60 * 1000), 60),
    );
    expect(past.status).toBe(422);
    expect(past.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'startAt' })]),
    );

    const tooShort = await createBooking(app, s.organizer, {
      resourceId: s.resource.id,
      startAt: iso(start),
      durationMinutes: 10,
      purpose: 'Слишком короткое бронирование',
    });
    expect(tooShort.status).toBe(422);

    const tooLong = await createBooking(app, s.organizer, {
      resourceId: s.resource.id,
      startAt: iso(start),
      endAt: iso(at(start, 7 * 24 * 60 + 1)),
      purpose: 'Слишком длинное бронирование',
    });
    expect(tooLong.status).toBe(422);

    const endBeforeStart = await createBooking(app, s.organizer, {
      resourceId: s.resource.id,
      startAt: iso(start),
      endAt: iso(at(start, -60)),
      purpose: 'Некорректный конец интервала',
    });
    expect(endBeforeStart.status).toBe(422);

    const inactive = await createBooking(
      app,
      s.organizer,
      bookingPayload(inactiveResource.id, start, 60),
    );
    expect(inactive.status).toBe(409);
    expect(inactive.body.error.code).toBe('RESOURCE_UNAVAILABLE');

    const missingResource = await createBooking(
      app,
      s.organizer,
      bookingPayload(crypto.randomUUID(), start, 60),
    );
    expect(missingResource.status).toBe(404);
    expect(missingResource.body.error.code).toBe('RESOURCE_NOT_FOUND');

    const missingParticipant = await createBooking(
      app,
      s.organizer,
      bookingPayload(s.resource.id, start, 60, { participantIds: [crypto.randomUUID()] }),
    );
    expect(missingParticipant.status).toBe(422);
    expect(missingParticipant.body.error.details[0].path).toBe('participantIds');
  });

  it('принимает ISO 8601 с часовым поясом и сохраняет момент времени в UTC', async () => {
    const s = await availabilityScenario();
    const response = await createBooking(app, s.organizer, {
      resourceId: s.resource.id,
      startAt: '2030-05-20T10:00:00+10:00',
      durationMinutes: 45,
      purpose: 'Проверка часового пояса',
    });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    expect(response.body.data.startAt).toBe('2030-05-20T00:00:00.000Z');
    expect(response.body.data.endAt).toBe('2030-05-20T00:45:00.000Z');
    expect(response.body.data.durationMinutes).toBe(45);

    const stored = await prisma.booking.findUniqueOrThrow({
      where: { id: response.body.data.id },
    });
    expect(stored.startAt.toISOString()).toBe('2030-05-20T00:00:00.000Z');
  });

  it('не позволяет изменять или отменять уже начавшееся бронирование', async () => {
    const s = await availabilityScenario();
    const booking = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, at(s.base, 60), 60),
    );
    await prisma.booking.update({
      where: { id: booking.id },
      data: {
        startAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
        endAt: new Date(Date.now() - 60 * 60 * 1000),
      },
    });

    const edit = await request(app)
      .patch(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.organizer.authHeader)
      .send({ purpose: 'Нельзя изменить прошедшее' });
    expect(edit.status).toBe(409);
    expect(edit.body.error.code).toBe('BOOKING_ALREADY_STARTED');

    const cancel = await request(app)
      .delete(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', s.organizer.authHeader);
    expect(cancel.status).toBe(409);
    expect(cancel.body.error.code).toBe('BOOKING_ALREADY_STARTED');
  });
});
