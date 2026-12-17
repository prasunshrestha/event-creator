import {geminiQuotaDay, reserveDailySlot} from './quota-worker/index.js';

const unavailable = {
  status: 503,
  error: 'The daily Gemini limit could not be checked. Please try again shortly.',
};
const exhausted = {
  status: 429,
  error: 'Gather reached its daily Gemini request limit. It resets at midnight Pacific time.',
};

export async function reserveGeminiInD1(env) {
  const cap = Number(env.GEMINI_DAILY_CAP);
  if (!env.QUOTA_DB || !Number.isSafeInteger(cap) || cap < 1) return unavailable;

  try {
    const day = geminiQuotaDay();
    const row = await reserveDailySlot(env.QUOTA_DB, day, cap);
    if (geminiQuotaDay() === day) return row === null ? exhausted : null;
  } catch {
    // If a reservation cannot be confirmed, do not call Gemini.
  }
  return unavailable;
}

export async function reserveGeminiRequest(env) {
  if (!env.GEMINI_QUOTA_URL || !env.QUOTA_SECRET) return unavailable;

  try {
    const response = await fetch(env.GEMINI_QUOTA_URL, {
      method: 'POST',
      headers: {Authorization: `Bearer ${env.QUOTA_SECRET}`},
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
    });
    const result = await response.json();
    const today = geminiQuotaDay();
    if (response.status === 429 && result.error === 'daily_limit' && result.day === today) {
      return exhausted;
    }
    if (response.status === 200 && result.reserved === true && result.day === today) return null;
  } catch {
    // If a reservation cannot be confirmed, do not call Gemini.
  }
  return unavailable;
}
