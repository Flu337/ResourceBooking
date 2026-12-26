import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildBookingCalendarLinks,
  buildBookingIcs,
  type CalendarEventSource,
} from '../../src/modules/calendar/calendar-ics.js';
import { FileCalendarSyncAdapter } from '../../src/modules/calendar/calendar-sync.adapter.js';
import type { BookingView } from '../../src/modules/bookings/bookings.select.js';

const startAt = new Date('2026-05-20T10:00:00.000Z');
const endAt = new Date('2026-05-20T11:30:00.000Z');
const createdAt = new Date('2026-05-01T08:00:00.000Z');
const updatedAt = new Date('2026-05-02T09:15:30.000Z');

function eventSource(overrides: Partial<CalendarEventSource> = {}): CalendarEventSource {
  return {
    id: '2f66e3c0-6e7a-4e8e-9b11-7a4c3cd1a001',
    purpose: 'Планирование; бюджет, Q4',
    startAt,
    endAt,
    status: 'ACTIVE',
    cancellationReason: null,
    createdAt,
    updatedAt,
    resource: {
      name: 'Переговорная «Север»',
      location: 'Офис, этаж 3',
      category: { name: 'Переговорные комнаты' },
    },
    organizer: {
      firstName: 'Ольга',
      lastName: 'Организатор',
      middleName: null,
      email: 'olga@example.com',
    },
    participants: [
      {
        firstName: 'Павел',
        lastName: 'Участник',
        email: 'pavel@example.com',
      },
    ],
    ...overrides,
  };
}

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('Генерация iCalendar', () => {
  it('формирует корректный RFC 5545 файл с UTC-временем, участниками и экранированием', () => {
    const ics = buildBookingIcs(eventSource());
    const unfolded = ics.replace(/\r\n /g, '');

    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n');
    expect(ics).not.toContain('\r\r');
    for (const line of ics.split('\r\n').filter(Boolean)) {
      expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    }

    expect(unfolded).toContain('BEGIN:VCALENDAR\r\n');
    expect(unfolded).toContain('VERSION:2.0\r\n');
    expect(unfolded).toContain('BEGIN:VEVENT\r\n');
    expect(unfolded).toContain('UID:2f66e3c0-6e7a-4e8e-9b11-7a4c3cd1a001@resourcebooking\r\n');
    expect(unfolded).toContain('DTSTART:20260520T100000Z\r\n');
    expect(unfolded).toContain('DTEND:20260520T113000Z\r\n');
    expect(unfolded).toContain('DTSTAMP:20260502T091530Z\r\n');
    expect(unfolded).toContain('STATUS:CONFIRMED\r\n');
    expect(unfolded).toContain('ORGANIZER;CN="Организатор Ольга":mailto:olga@example.com\r\n');
    expect(unfolded).toContain('ATTENDEE;CN="Участник Павел"');
    expect(unfolded).toContain('mailto:pavel@example.com\r\n');
    expect(unfolded).toContain('LOCATION:Офис\\, этаж 3\r\n');
    expect(unfolded).toContain('Планирование\\; бюджет\\, Q4');
    expect(unfolded).toContain('END:VEVENT\r\nEND:VCALENDAR\r\n');
  });

  it('экранирует переводы строк, обратные слэши и кавычки, помечает отмену', () => {
    const ics = buildBookingIcs(
      eventSource({
        purpose: 'Строка 1\nСтрока 2 \\ "цитата"',
        status: 'CANCELLED',
        cancellationReason: 'Перенос; встреча, отменена',
        organizer: { ...eventSource().organizer, lastName: 'Фамилия "Кавычки"' },
      }),
    );
    const unfolded = ics.replace(/\r\n /g, '');

    expect(unfolded).toContain('STATUS:CANCELLED\r\n');
    expect(unfolded).toContain('Строка 1\\nСтрока 2 \\\\ "цитата"');
    expect(unfolded).toContain('Причина отмены: Перенос\\; встреча\\, отменена');
    expect(unfolded).toContain('CN="Фамилия \\"Кавычки\\" Ольга"');
    expect(unfolded.split('\r\n').some((line) => line === 'Строка 2 \\ "цитата"')).toBe(false);
  });
});

describe('Ссылки во внешние календари', () => {
  it('строит ссылку на .ics и deep links для Google и Outlook', () => {
    const links = buildBookingCalendarLinks(eventSource(), 'https://booking.example.com/');

    expect(links.icsUrl).toBe(
      'https://booking.example.com/api/v1/bookings/2f66e3c0-6e7a-4e8e-9b11-7a4c3cd1a001/calendar.ics',
    );

    const google = new URL(links.googleUrl);
    expect(google.origin + google.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(google.searchParams.get('action')).toBe('TEMPLATE');
    expect(google.searchParams.get('text')).toBe('Планирование; бюджет, Q4 — Переговорная «Север»');
    expect(google.searchParams.get('dates')).toBe('20260520T100000Z/20260520T113000Z');
    expect(google.searchParams.get('location')).toBe('Офис, этаж 3');
    expect(google.searchParams.get('details')).toContain('pavel@example.com');

    const outlook = new URL(links.outlookUrl);
    expect(outlook.origin + outlook.pathname).toBe(
      'https://outlook.live.com/calendar/0/deeplink/compose',
    );
    expect(outlook.searchParams.get('path')).toBe('/calendar/action/compose');
    expect(outlook.searchParams.get('rru')).toBe('addevent');
    expect(outlook.searchParams.get('subject')).toBe(
      'Планирование; бюджет, Q4 — Переговорная «Север»',
    );
    expect(outlook.searchParams.get('startdt')).toBe('2026-05-20T10:00:00.000Z');
    expect(outlook.searchParams.get('enddt')).toBe('2026-05-20T11:30:00.000Z');
  });
});

describe('Файловый адаптер календаря', () => {
  it('создаёт .ics, перезаписывает его при изменении и удаляет при отмене', async () => {
    const storageDir = await mkdtemp(path.join(os.tmpdir(), 'calendar-sync-test-'));
    tempDirs.push(storageDir);
    const adapter = new FileCalendarSyncAdapter(storageDir);
    const base = eventSource();
    const booking = {
      ...base,
      calendar: buildBookingCalendarLinks(base, 'http://localhost:3000'),
    } as BookingView;
    const file = adapter.filePath(base.id);

    await adapter.sync('created', booking);
    expect((await readFile(file, 'utf8')).replace(/\r\n /g, '')).toContain(
      'Планирование\\; бюджет\\, Q4',
    );
    expect(await readdir(storageDir)).toEqual([`${base.id}.ics`]);

    await adapter.sync('updated', {
      ...booking,
      purpose: 'Новая цель',
      endAt: new Date('2026-05-20T12:00:00.000Z'),
    });
    const updated = (await readFile(file, 'utf8')).replace(/\r\n /g, '');
    expect(updated).toContain('Новая цель');
    expect(updated).not.toContain('Планирование');
    expect(updated).toContain('DTEND:20260520T120000Z');
    expect(await readdir(storageDir)).toEqual([`${base.id}.ics`]);

    await adapter.sync('cancelled', booking);
    expect(await readdir(storageDir)).toEqual([]);
    await expect(adapter.sync('cancelled', booking)).resolves.toBeUndefined();
  });
});
