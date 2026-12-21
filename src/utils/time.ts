export const MIN_BOOKING_DURATION_MINUTES = 15;
export const MAX_BOOKING_DURATION_MINUTES = 7 * 24 * 60;
export const MAX_CALENDAR_RANGE_DAYS = 366;

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

export function differenceInMinutes(later: Date, earlier: Date): number {
  return Math.round((later.getTime() - earlier.getTime()) / 60_000);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

export function formatUtc(date: Date): string {
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export function formatBookingPeriod(startAt: Date, endAt: Date): string {
  return `${formatUtc(startAt)} — ${formatUtc(endAt)}`;
}
