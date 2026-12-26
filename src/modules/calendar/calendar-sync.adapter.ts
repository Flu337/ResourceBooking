import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildBookingIcs } from './calendar-ics.js';
import type { CalendarSyncPort } from './calendar-sync.port.js';

/**
 * Writes one .ics file per booking and removes it on cancellation.
 * The file is replaced atomically, so readers never observe a partial event.
 */
export class FileCalendarSyncAdapter implements CalendarSyncPort {
  private readonly storageDir: string;

  constructor(storageDir: string = path.resolve(process.cwd(), 'storage/calendars')) {
    this.storageDir = path.resolve(storageDir);
  }

  filePath(bookingId: string): string {
    return path.join(this.storageDir, `${bookingId}.ics`);
  }

  async sync(
    action: 'created' | 'updated' | 'cancelled',
    booking: Parameters<CalendarSyncPort['sync']>[1],
  ): Promise<void> {
    const target = this.filePath(booking.id);

    if (action === 'cancelled' || booking.status === 'CANCELLED') {
      await rm(target, { force: true });
      return;
    }

    await mkdir(this.storageDir, { recursive: true });
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, buildBookingIcs(booking), 'utf8');
      await rename(temporary, target);
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => undefined);
      throw error;
    }
  }
}
