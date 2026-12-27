import { token, siteUrl } from './http.js';

const stamp = (d) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, '');
const text = (t) => String(t).replace(/\\/g, '\\\\').replace(/[,;]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
const fold = (line) => { // calendar files allow 75 bytes a line
  const out = []; let cur = '';
  for (const ch of line) { if (Buffer.byteLength(cur + ch) > 73) { out.push(cur); cur = ' '; } cur += ch; }
  return [...out, cur].join('\r\n');
};
const endOf = (slot) => new Date(+new Date(slot.starts_at) + slot.minutes * 60_000);
const addr = () => (process.env.MAIL_FROM || 'Pells Keeper School <bookings@example.com>').match(/<([^>]+)>/)?.[1] || process.env.MAIL_FROM;

// The same UID with a higher SEQUENCE is what makes a phone move the event instead of adding a second one.
export function ics(slot, booking, method, now) {
  const invite = method !== 'PUBLISH';
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Pells Keeper School//Booking//EN', 'CALSCALE:GREGORIAN', `METHOD:${method}`,
    'BEGIN:VEVENT', `UID:${booking.id}@pellskeeperschool.com`, `SEQUENCE:${slot.version * 2 + (method === 'CANCEL' ? 1 : 0)}`,
    `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(slot.starts_at)}`, `DTEND:${stamp(endOf(slot))}`,
    `SUMMARY:${text(`Keeper training: ${booking.keeper}`)}`, `LOCATION:${text(slot.place || '')}`,
    `DESCRIPTION:${text(`Pells Keeper School with Laurie. See or cancel: ${siteUrl()}/booking#${token('parent', booking.id)}`)}`,
    `STATUS:${method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`,
    ...(invite ? [`ORGANIZER;CN=Pells Keeper School:mailto:${addr()}`, `ATTENDEE;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${booking.email}`] : []),
    'END:VEVENT', 'END:VCALENDAR', ''].map(fold).join('\r\n');
}

export const googleLink = (slot, booking) => `https://calendar.google.com/calendar/render?${new URLSearchParams({
  action: 'TEMPLATE', text: `Keeper training: ${booking.keeper}`, dates: `${stamp(slot.starts_at)}/${stamp(endOf(slot))}`,
  location: slot.place || '', details: 'Pells Keeper School with Laurie. If the time or place changes, you’ll get an email.',
})}`;
