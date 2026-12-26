import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import {
  at,
  bookingPayload,
  createAdmin,
  createBookingOk,
  createCategory,
  createResource,
  futureBase,
  registerUser,
} from '../helpers/api.js';
import { closeDatabase, resetDatabase } from '../helpers/db.js';

const app = createApp();
const storageDir = path.resolve(env.CALENDAR_STORAGE_DIR);

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await closeDatabase();
});

async function scenario() {
  const admin = await createAdmin(app);
  const organizer = await registerUser(app, { firstName: 'Olga', lastName: 'Organizer' });
  const participant = await registerUser(app, { firstName: 'Pavel', lastName: 'Participant' });
  const other = await registerUser(app, { firstName: 'Oleg', lastName: 'Other' });
  const category = await createCategory(app, admin, { name: 'Календарная категория' });
  const resource = await createResource(app, admin, category.id, {
    name: 'Переговорная «Север»',
    location: 'Офис, этаж 3',
  });
  return { admin, organizer, participant, other, category, resource, base: futureBase() };
}

describe('Синхронизация бронирований с календарями', () => {
  it('создаёт .ics после брони, возвращает ссылки во внешние календари и отдаёт файл с учётом прав', async () => {
    const s = await scenario();
    const start = at(s.base, 60);
    const end = at(start, 90);
    const purpose = 'Планирование; бюджет, Q4';

    const created = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, start, 90, {
        purpose,
        participantIds: [s.participant.id],
      }),
    );

    expect(created.calendar.icsUrl).toBe(
      `${env.APP_BASE_URL}/api/v1/bookings/${created.id}/calendar.ics`,
    );
    expect(created.calendar.googleUrl).toContain('https://calendar.google.com/calendar/render?');
    expect(created.calendar.outlookUrl).toContain(
      'https://outlook.live.com/calendar/0/deeplink/compose?',
    );
    expect(new URL(created.calendar.googleUrl).searchParams.get('dates')).toBe(
      `${start
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}Z$/, 'Z')}/${end
        .toISOString()
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}Z$/, 'Z')}`,
    );

    const file = path.join(storageDir, `${created.id}.ics`);
    const stored = await readFile(file, 'utf8');
    const unfoldedStored = stored.replace(/\r\n /g, '');
    expect(stored).toContain('BEGIN:VCALENDAR\r\n');
    expect(stored).toContain(`UID:${created.id}@resourcebooking\r\n`);
    expect(unfoldedStored).toContain('Планирование\\; бюджет\\, Q4');
    expect(unfoldedStored).toContain('LOCATION:Офис\\, этаж 3\r\n');
    expect(unfoldedStored).toContain('mailto:pavel@');
    expect(unfoldedStored).toContain('STATUS:CONFIRMED\r\n');
    expect(unfoldedStored).toContain('DTSTART:');
    expect(unfoldedStored).toContain('DTEND:');

    const downloaded = await request(app)
      .get(`/api/v1/bookings/${created.id}/calendar.ics`)
      .set('Authorization', s.organizer.authHeader);
    expect(downloaded.status, downloaded.text).toBe(200);
    expect(downloaded.headers['content-type']).toContain('text/calendar');
    expect(downloaded.headers['content-disposition']).toContain(
      `filename="booking-${created.id}.ics"`,
    );
    expect(downloaded.text).toBe(stored);

    const participantDownload = await request(app)
      .get(`/api/v1/bookings/${created.id}/calendar.ics`)
      .set('Authorization', s.participant.authHeader);
    expect(participantDownload.status).toBe(200);

    const otherDownload = await request(app)
      .get(`/api/v1/bookings/${created.id}/calendar.ics`)
      .set('Authorization', s.other.authHeader);
    expect(otherDownload.status).toBe(404);
    expect(otherDownload.body.error.code).toBe('BOOKING_NOT_FOUND');

    const anonymous = await request(app).get(`/api/v1/bookings/${created.id}/calendar.ics`);
    expect(anonymous.status).toBe(401);
  });

  it('обновляет .ics после изменения брони и удаляет файл после отмены', async () => {
    const s = await scenario();
    const created = await createBookingOk(
      app,
      s.organizer,
      bookingPayload(s.resource.id, at(s.base, 60), 60, { purpose: 'Исходная цель' }),
    );
    const file = path.join(storageDir, `${created.id}.ics`);
    expect(existsSync(file)).toBe(true);

    const newStart = at(s.base, 180);
    const updated = await request(app)
      .patch(`/api/v1/bookings/${created.id}`)
      .set('Authorization', s.organizer.authHeader)
      .send({ purpose: 'Обновлённая цель', startAt: newStart.toISOString() });
    expect(updated.status, JSON.stringify(updated.body)).toBe(200);
    expect(updated.body.data.calendar.icsUrl).toBe(created.calendar.icsUrl);

    const updatedFile = await readFile(file, 'utf8');
    const unfoldedUpdatedFile = updatedFile.replace(/\r\n /g, '');
    expect(unfoldedUpdatedFile).toContain('Обновлённая цель');
    expect(unfoldedUpdatedFile).not.toContain('Исходная цель');
    const expectedStart = newStart
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}Z$/, 'Z');
    expect(unfoldedUpdatedFile).toContain(`DTSTART:${expectedStart}`);

    const cancelled = await request(app)
      .delete(`/api/v1/bookings/${created.id}`)
      .set('Authorization', s.organizer.authHeader)
      .send({ reason: 'Планы изменились' });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    expect(cancelled.body.data.status).toBe('CANCELLED');
    expect(existsSync(file)).toBe(false);

    const cancelledDownload = await request(app)
      .get(`/api/v1/bookings/${created.id}/calendar.ics`)
      .set('Authorization', s.organizer.authHeader);
    expect(cancelledDownload.status).toBe(200);
    const unfoldedCancelled = cancelledDownload.text.replace(/\r\n /g, '');
    expect(unfoldedCancelled).toContain('STATUS:CANCELLED');
    expect(unfoldedCancelled).toContain('Причина отмены: Планы изменились');
  });
});
