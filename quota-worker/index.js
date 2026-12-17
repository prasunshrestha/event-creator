const pacificDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const encoder = new TextEncoder();

export function geminiQuotaDay(now = new Date()) {
  const parts = Object.fromEntries(pacificDate.formatToParts(now).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// A single SQLite write checks and increments together, even for concurrent requests.
const reserve = `
  INSERT INTO gemini_daily_usage (pacific_day, requests) VALUES (?1, 1)
  ON CONFLICT (pacific_day) DO UPDATE SET requests = requests + 1
  WHERE requests < ?2
  RETURNING requests
`;

export function reserveDailySlot(db, day, cap) {
  return db.prepare(reserve).bind(day, cap).first();
}

const reply = (status, body) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});

export default {
  async fetch(request, env) {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/reserve') {
      return reply(404, {error: 'not_found'});
    }

    const secret = env.QUOTA_SECRET;
    if (!secret || secret.length < 32) return reply(503, {error: 'not_configured'});

    const supplied = request.headers.get('Authorization') ?? '';
    const expected = `Bearer ${secret}`;
    if (supplied.length !== expected.length ||
        !crypto.subtle.timingSafeEqual(encoder.encode(supplied), encoder.encode(expected))) {
      return reply(401, {error: 'unauthorized'});
    }

    const cap = Number(env.GEMINI_DAILY_CAP);
    if (!env.QUOTA_DB || !Number.isSafeInteger(cap) || cap < 1) {
      return reply(503, {error: 'not_configured'});
    }

    try {
      const day = geminiQuotaDay();
      const row = await reserveDailySlot(env.QUOTA_DB, day, cap);
      if (row === null) return reply(429, {error: 'daily_limit', day});
      return reply(200, {reserved: true, day});
    } catch {
      return reply(503, {error: 'storage_unavailable'});
    }
  },
};
