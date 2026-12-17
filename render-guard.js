import {createHash} from 'node:crypto';
import {validTurnstileToken, verifyTurnstile} from './worker/turnstile.js';

const MINUTE = 60_000;
const DAY = 86_400_000;
const TOKEN_LIFETIME = 5 * MINUTE;
const MAX_CHECKS_IN_FLIGHT = 16;
const tooManyRequests = {status: 429, error: 'Too many requests. Try again shortly.'};
const fingerprint = value => createHash('sha256').update(value).digest('hex');

export function createRenderGuard() {
  const attemptsByIp = new Map();
  const pendingTokens = new Set();
  const usedTokens = new Map();
  let accepted = [];

  function hasCapacity(now) {
    accepted = accepted.filter(time => time > now - DAY);
    return accepted.length < 100 && accepted.filter(time => time > now - MINUTE).length < 12;
  }

  return async function guard(env, body, origin, ip) {
    if (!env.TURNSTILE_SECRET) {
      return {status: 503, error: 'The verification service is not configured.'};
    }
    const token = body?.turnstileToken;
    if (!validTurnstileToken(token)) {
      return {status: 403, error: 'Verification is required. Reload the page and try again.'};
    }

    const now = Date.now();
    const tokenId = fingerprint(token);
    for (const [id, expires] of usedTokens) {
      if (expires <= now) usedTokens.delete(id);
    }
    if (pendingTokens.has(tokenId) || usedTokens.has(tokenId)) {
      return {status: 403, error: 'This verification was already used. Try again.'};
    }

    if (pendingTokens.size >= MAX_CHECKS_IN_FLIGHT || !hasCapacity(now)) return tooManyRequests;
    for (const [id, times] of attemptsByIp) {
      const active = times.filter(time => time > now - MINUTE);
      if (active.length) attemptsByIp.set(id, active);
      else attemptsByIp.delete(id);
    }
    const ipId = fingerprint(ip);
    const attempts = attemptsByIp.get(ipId) ?? [];
    if (attempts.length >= 4) return tooManyRequests;
    attemptsByIp.set(ipId, [...attempts, now]);

    pendingTokens.add(tokenId);
    try {
      const failure = await verifyTurnstile(env.TURNSTILE_SECRET, token, new URL(origin).hostname, ip);
      if (failure) return failure;
      const verifiedAt = Date.now();
      // Reserve quota only after verification, including when checks finish concurrently.
      usedTokens.set(tokenId, verifiedAt + TOKEN_LIFETIME);
      if (!hasCapacity(verifiedAt)) return tooManyRequests;
      accepted.push(verifiedAt);
      return null;
    } finally {
      pendingTokens.delete(tokenId);
    }
  };
}
