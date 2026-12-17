export function validTurnstileToken(token) {
  return typeof token === 'string' && token.length <= 2048 && token.trim().length > 0;
}

export async function verifyTurnstile(secret, token, hostname, ip) {
  if (!secret) return {status: 503, error: 'The verification service is not configured.'};
  if (!validTurnstileToken(token)) {
    return {status: 403, error: 'Verification is required. Reload the page and try again.'};
  }

  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({secret, response: token, remoteip: ip}),
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    });
    if (response.ok) {
      const result = await response.json();
      if (result.success === true && result.hostname === hostname && result.action === 'event_creator') {
        return null;
      }
      if (result.success === false && !result['error-codes']?.includes('internal-error')) {
        return {status: 403, error: 'Verification failed or expired. Try again.'};
      }
      if (result.success === true) {
        return {status: 403, error: 'Verification failed. Try again.'};
      }
    }
  } catch {
    // Treat any network, timeout, or parse error as unavailable.
  }
  return {status: 503, error: 'Verification is temporarily unavailable. Try again shortly.'};
}
