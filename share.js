export const eventFragment = '#event=';
export const shareLifetime = 48 * 60 * 60 * 1000;
const maxTokenLength = 16_384;
const fields = ['title', 'startDate', 'endDate', 'startTime', 'endTime', 'timeZone', 'location', 'notes'];
const invalidLink = 'This event link is invalid or incomplete.';

function shareFields(event) {
  return Object.fromEntries(fields.map(field => [field, event[field] ?? '']));
}

export function createShareLink(base, event, {uid, createdAt}, sharedAt = Date.now()) {
  const bytes = new TextEncoder().encode(JSON.stringify({
    version: 2, event: {...shareFields(event), allDay:event.allDay}, uid, createdAt, sharedAt,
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

export function readShareLink(hash, now = Date.now()) {
  const token = hash.slice(eventFragment.length);
  if (!hash.startsWith(eventFragment) || token.length > maxTokenLength || !/^[\w-]+$/.test(token)) {
    throw new Error(invalidLink);
  }

  try {
    const data = atob(token.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(data, char => char.charCodeAt(0));
    const {version, event, uid, createdAt, sharedAt} = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes));
    const issuedAt = version === 1 ? createdAt : sharedAt;
    const expiresAt = issuedAt + shareLifetime;
    if ((version === 1 || version === 2) && typeof event?.allDay === 'boolean' && fields.every(field => typeof event[field] === 'string') &&
        typeof uid === 'string' && /^[\w-]{1,64}$/.test(uid) && Number.isSafeInteger(createdAt) && createdAt >= 0 &&
        Number.isSafeInteger(issuedAt) && issuedAt >= 0 && Number.isSafeInteger(expiresAt)) {
      if (now >= expiresAt) return {expired:true};
      return {event:{...shareFields(event), allDay:event.allDay}, uid, createdAt, expiresAt};
    }
  } catch {
    // Invalid fragments open an error state instead of a downloadable file.
  }
  throw new Error(invalidLink);
}
