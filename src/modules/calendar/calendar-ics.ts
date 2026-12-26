const ICS_LINE_OCTETS = 75;
const textEncoder = new TextEncoder();

export interface CalendarEventSource {
  id: string;
  purpose: string;
  startAt: Date;
  endAt: Date;
  status: 'ACTIVE' | 'CANCELLED';
  cancellationReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  resource: {
    name: string;
    location: string | null;
    category: { name: string };
  };
  organizer: {
    firstName: string;
    lastName: string;
    middleName?: string | null;
    email: string;
  };
  participants: Array<{
    firstName: string;
    lastName: string;
    middleName?: string | null;
    email: string;
  }>;
}

export interface BookingCalendarLinks {
  icsUrl: string;
  googleUrl: string;
  outlookUrl: string;
}

function fullName(person: { firstName: string; lastName: string; middleName?: string | null }) {
  return [person.lastName, person.firstName, person.middleName].filter(Boolean).join(' ');
}

export function formatIcsUtc(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function escapeIcsParam(value: string): string {
  return `"${value
    .replace(/[\r\n]+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')}"`;
}

function foldLine(line: string): string[] {
  const folded: string[] = [];
  let current = '';
  let currentOctets = 0;

  for (const char of line) {
    const charOctets = textEncoder.encode(char).length;
    if (currentOctets + charOctets > ICS_LINE_OCTETS) {
      folded.push(current);
      current = ` ${char}`;
      currentOctets = 1 + charOctets;
    } else {
      current += char;
      currentOctets += charOctets;
    }
  }
  folded.push(current);
  return folded;
}

function eventSummary(booking: CalendarEventSource): string {
  return `${booking.purpose} — ${booking.resource.name}`;
}

function eventDescription(booking: CalendarEventSource): string {
  const lines = [
    `Ресурс: ${booking.resource.name} (${booking.resource.category.name})`,
    `Организатор: ${fullName(booking.organizer)} <${booking.organizer.email}>`,
  ];
  if (booking.participants.length > 0) {
    lines.push(
      `Участники: ${booking.participants
        .map((participant) => `${fullName(participant)} <${participant.email}>`)
        .join(', ')}`,
    );
  }
  if (booking.status === 'CANCELLED') {
    lines.push('Статус: бронирование отменено');
    if (booking.cancellationReason) {
      lines.push(`Причина отмены: ${booking.cancellationReason}`);
    }
  }
  return lines.join('\n');
}

export function buildBookingIcs(booking: CalendarEventSource): string {
  const organizer = `ORGANIZER;CN=${escapeIcsParam(fullName(booking.organizer))}:mailto:${booking.organizer.email}`;
  const attendees = booking.participants.map(
    (participant) =>
      `ATTENDEE;CN=${escapeIcsParam(fullName(participant))};ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${participant.email}`,
  );
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ResourceBooking//Calendar Sync//RU',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${booking.id}@resourcebooking`,
    `DTSTAMP:${formatIcsUtc(booking.updatedAt)}`,
    `CREATED:${formatIcsUtc(booking.createdAt)}`,
    `LAST-MODIFIED:${formatIcsUtc(booking.updatedAt)}`,
    `DTSTART:${formatIcsUtc(booking.startAt)}`,
    `DTEND:${formatIcsUtc(booking.endAt)}`,
    `SUMMARY:${escapeIcsText(eventSummary(booking))}`,
    `DESCRIPTION:${escapeIcsText(eventDescription(booking))}`,
    `LOCATION:${escapeIcsText(booking.resource.location ?? booking.resource.name)}`,
    `STATUS:${booking.status === 'ACTIVE' ? 'CONFIRMED' : 'CANCELLED'}`,
    organizer,
    ...attendees,
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.flatMap(foldLine).join('\r\n')}\r\n`;
}

export function buildBookingCalendarLinks(
  booking: CalendarEventSource,
  baseUrl: string,
): BookingCalendarLinks {
  const summary = eventSummary(booking);
  const details = eventDescription(booking);
  const location = booking.resource.location ?? booking.resource.name;
  const startUtc = formatIcsUtc(booking.startAt);
  const endUtc = formatIcsUtc(booking.endAt);

  const googleParams = new URLSearchParams({
    action: 'TEMPLATE',
    text: summary,
    dates: `${startUtc}/${endUtc}`,
    details,
    location,
  });
  const outlookParams = new URLSearchParams({
    path: '/calendar/action/compose',
    rru: 'addevent',
    subject: summary,
    startdt: booking.startAt.toISOString(),
    enddt: booking.endAt.toISOString(),
    body: details,
    location,
  });

  return {
    icsUrl: `${baseUrl.replace(/\/+$/, '')}/api/v1/bookings/${booking.id}/calendar.ics`,
    googleUrl: `https://calendar.google.com/calendar/render?${googleParams.toString()}`,
    outlookUrl: `https://outlook.live.com/calendar/0/deeplink/compose?${outlookParams.toString()}`,
  };
}
