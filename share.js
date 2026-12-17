export const eventFragment = '#event=';
const maxTokenLength = 16_384;
const fields = ['title', 'startDate', 'endDate', 'startTime', 'endTime', 'timeZone', 'location', 'notes'];
const invalidLink = 'This event link is invalid or incomplete.';

function shareFields(event) {
  return Object.fromEntries(fields.map(field => [field, event[field] ?? '']));
}

export function createShareLink(base, event, {uid, createdAt}) {
  const bytes = new TextEncoder().encode(JSON.stringify({
    version: 1, event: {...shareFields(event), allDay:event.allDay}, uid, createdAt,
  }));
  if (Math.ceil(bytes.length * 4 / 3) > maxTokenLength) {
    throw new Error('Shorten the event details to share a link.');
  }
  const token = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  const url = new URL(base);
  url.search = '';
  url.hash = `${eventFragment}${token}`;
  return url.href;
}

export function readShareLink(hash) {
  const token = hash.slice(eventFragment.length);
  if (!hash.startsWith(eventFragment) || token.length > maxTokenLength || !/^[\w-]+$/.test(token)) {
    throw new Error(invalidLink);
  }

  try {
    const data = atob(token.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(data, char => char.charCodeAt(0));
    const {version, event, uid, createdAt} = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes));
    if (version === 1 && typeof event?.allDay === 'boolean' && fields.every(field => typeof event[field] === 'string') &&
        typeof uid === 'string' && /^[\w-]{1,64}$/.test(uid) && Number.isSafeInteger(createdAt) && createdAt >= 0) {
      return {event:{...shareFields(event), allDay:event.allDay}, uid, createdAt};
    }
  } catch {
    // Invalid fragments open an error state instead of a downloadable file.
  }
  throw new Error(invalidLink);
}
