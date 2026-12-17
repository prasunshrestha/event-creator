export const eventFragment = '#event=';
export const shareFragment = '#share=';
export const shareLifetime = 48 * 60 * 60 * 1000;
export const maxShareTokenLength = 16_384;
export const invalidShareLink = 'This event link is invalid or incomplete.';
export const expiredShareLink = 'This event link has expired.';
const fields = ['title', 'startDate', 'endDate', 'startTime', 'endTime', 'timeZone', 'location', 'notes'];

export function sharedEvent(value) {
  const {event, uid, createdAt} = value ?? {};
  if (typeof event?.allDay !== 'boolean' || fields.some(field => typeof event[field] !== 'string') ||
      typeof uid !== 'string' || !/^[\w-]{1,64}$/.test(uid) || !Number.isSafeInteger(createdAt) || createdAt < 0) {
    throw new Error(invalidShareLink);
  }
  return {
    event: {...Object.fromEntries(fields.map(field => [field, event[field]])), allDay:event.allDay},
    uid, createdAt,
  };
}

export function isShareToken(token) {
  return typeof token === 'string' && token.length <= maxShareTokenLength &&
    /^[0-9a-z]{8,11}\.[A-Za-z0-9_-]{38,}$/.test(token);
}

export function createShareLink(base, token) {
  if (!isShareToken(token)) throw new Error(invalidShareLink);
  const url = new URL(base);
  url.search = '';
  url.hash = `${shareFragment}${token}`;
  return url.href;
}

// Older links contain readable event details. Keep opening them until the original UI cutoff.
export function readLegacyShareLink(hash, now = Date.now()) {
  const token = hash.slice(eventFragment.length);
  if (!hash.startsWith(eventFragment) || token.length > maxShareTokenLength || !/^[\w-]+$/.test(token)) {
    throw new Error(invalidShareLink);
  }

  try {
    const data = atob(token.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(data, char => char.charCodeAt(0));
    const content = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes));
    const {version, createdAt, sharedAt} = content;
    const issuedAt = version === 1 ? createdAt : sharedAt;
    const expiresAt = issuedAt + shareLifetime;
    if ((version === 1 || version === 2) && Number.isSafeInteger(issuedAt) && issuedAt >= 0 && Number.isSafeInteger(expiresAt)) {
      const shared = sharedEvent(content);
      if (now >= expiresAt) return {expired:true};
      return {...shared, expiresAt};
    }
  } catch {
    // Invalid fragments open an error state instead of a downloadable file.
  }
  throw new Error(invalidShareLink);
}
