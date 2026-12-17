import test from 'node:test';
import assert from 'node:assert/strict';
import {createRenderGuard} from '../render-guard.js';
import {handleRequest} from '../worker/index.js';

const hostname = 'prasunshrestha.github.io';
const origin = `https://${hostname}`;
const config = {ALLOWED_ORIGINS: origin, TURNSTILE_SECRET: 'test-secret', GEMINI_API_KEY: 'test-key'};
const success = {success: true, hostname, action: 'event_creator'};

function extract(guard, token, env = config, ip = '192.0.2.1') {
  const request = new Request('https://render.example/extract', {
    method: 'POST',
    headers: {Origin: origin, 'Content-Type': 'application/json'},
    body: JSON.stringify({text: 'Dinner', images: [], today: '2027-01-01', turnstileToken: token}),
  });
  return handleRequest(request, env, (_request, service, body, allowedOrigin) =>
    guard(service, body, allowedOrigin, ip));
}

test('Render rejects missing, invalid and mismatched verification before Gemini', async t => {
  let check;
  let verificationCalls = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    assert.match(url, /turnstile\/v0\/siteverify$/);
    verificationCalls++;
    return Response.json(check);
  });

  const guard = createRenderGuard();
  assert.equal((await extract(guard, undefined)).status, 403);
  assert.equal((await extract(guard, 'x'.repeat(2049))).status, 403);
  assert.equal((await extract(guard, 'sample-token', {...config, TURNSTILE_SECRET: ''})).status, 503);
  assert.equal(verificationCalls, 0);

  for (check of [
    {success: false},
    {...success, hostname: 'another.example'},
    {...success, action: 'another_action'},
  ]) {
    assert.equal((await extract(guard, 'sample-token')).status, 403);
  }
  check = {success: false, 'error-codes': ['internal-error']};
  assert.equal((await extract(guard, 'sample-token')).status, 503);
  assert.equal(verificationCalls, 4);
});

test('Render calls Gemini only after verification, and rejects concurrent and later reuse', async t => {
  const calls = [];
  let finishVerification;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(new URL(url).hostname);
    if (url.includes('siteverify')) {
      assert.equal(JSON.parse(options.body).response, 'sample-token');
      return new Promise(resolve => { finishVerification = () => resolve(Response.json(success)); });
    }
    return Response.json({candidates: [{content: {parts: [{text: '{"foundEvent":true,"title":"Dinner"}'}]}}]});
  });
  const guard = createRenderGuard();
  const first = extract(guard, 'sample-token');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(finishVerification);
  assert.equal((await extract(guard, 'sample-token')).status, 403);
  assert.deepEqual(calls, ['challenges.cloudflare.com']);
  finishVerification();
  assert.equal((await first).status, 200);
  assert.equal((await extract(guard, 'sample-token')).status, 403);
  assert.deepEqual(calls, ['challenges.cloudflare.com', 'generativelanguage.googleapis.com']);
});

test('Rejected challenges do not consume the shared Gemini request allowance', async t => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.match(url, /turnstile\/v0\/siteverify$/);
    return Response.json(JSON.parse(options.body).response.startsWith('valid') ? success : {success: false});
  });
  const guard = createRenderGuard();
  for (let i = 1; i <= 15; i++) {
    assert.equal((await guard(config, {turnstileToken: `invalid-${i}`}, origin, `192.0.2.${i}`)).status, 403);
  }
  for (let i = 1; i <= 12; i++) {
    assert.equal(await guard(config, {turnstileToken: `valid-${i}`}, origin, `192.0.2.${i}`), null);
  }
  assert.equal((await guard(config, {turnstileToken: 'valid-limit'}, origin, '192.0.2.1')).status, 429);
});
