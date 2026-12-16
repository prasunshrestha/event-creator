// Calendar times are exported in UTC after validating the event's local time zone.
function dateParts(date, time = '00:00') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) throw new Error('Enter a valid date and time.');
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const value = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(value);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || hour > 23 || minute > 59) throw new Error('Enter a valid date and time.');
  return { year, month, day, hour, minute, value };
}

export function localToUtc(date, time, zone) {
  const target = dateParts(date, time);
  let formatter;
  try { formatter = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); }
  catch { throw new Error('Enter a valid IANA time zone, such as Asia/Kathmandu.'); }
  const parts = ms => Object.fromEntries(formatter.formatToParts(ms).filter(p => p.type !== 'literal').map(p => [p.type, Number(p.value)]));
  const offsets = new Set();
  for (let h = -48; h <= 48; h += 6) {
    const t = target.value + h * 3600000;
    const p = parts(t);
    offsets.add(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - t);
  }
  const matches = [...offsets].map(offset => target.value - offset).filter(ms => {
    const p = parts(ms);
    return p.year === target.year && p.month === target.month && p.day === target.day && p.hour === target.hour && p.minute === target.minute;
  });
  if (!matches.length) throw new Error('That local time does not exist because of a clock change. Please choose another time.');
  if (matches.length > 1) throw new Error('That local time occurs twice because of a clock change. Please choose an unambiguous time.');
  return matches[0];
}
const escapeText = s => String(s || '').replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
const compactDate = date => date.replaceAll('-', '');
const stamp = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
function fold(line) {
  const encoder = new TextEncoder();
  const lines = []; let part = ''; let bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    if (bytes + size > 75) { lines.push(part); part = ' '; bytes = 1; }
    part += ch; bytes += size;
  }
  lines.push(part); return lines.join('\r\n');
}
export function buildCalendar(event, now = Date.now(), uid = globalThis.crypto.randomUUID()) {
  if (!event.title.trim()) throw new Error('Add an event name.');
  const start = dateParts(event.startDate); const end = dateParts(event.endDate);
  let dates;
  if (event.allDay) {
    if (end.value < start.value) throw new Error('The end date must be on or after the start date.');
    dates = [`DTSTART;VALUE=DATE:${compactDate(event.startDate)}`, `DTEND;VALUE=DATE:${stamp(end.value + 86400000).slice(0, 8)}`];
  } else {
    if (!event.startTime || !event.endTime || !event.timeZone.trim()) throw new Error('Add a start time, end time, and event time zone.');
    const from = localToUtc(event.startDate, event.startTime, event.timeZone.trim());
    const to = localToUtc(event.endDate, event.endTime, event.timeZone.trim());
    if (to <= from) throw new Error('The end must be after the start.');
    dates = [`DTSTART:${stamp(from)}`, `DTEND:${stamp(to)}`];
  }
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Gather//Event Creator//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT', `UID:${uid}@gather-event`, `DTSTAMP:${stamp(now)}`, ...dates, `SUMMARY:${escapeText(event.title)}`];
  if (event.location) lines.push(`LOCATION:${escapeText(event.location)}`);
  if (event.notes) lines.push(`DESCRIPTION:${escapeText(event.notes)}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
