import test from 'node:test';
import assert from 'node:assert/strict';
import {reserveGeminiRequest} from '../gemini-budget.js';
import {geminiQuotaDay} from '../quota-worker/index.js';
import {handleRequest} from '../worker/index.js';

const config = {
  GEMINI_QUOTA_URL: 'https://quota.example/reserve',
  QUOTA_SECRET: 'test-secret',
  GEMINI_API_KEY: 'test-key',
  ALLOWED_ORIGINS: 'https://prasunshrestha.github.io',
};
function extract(text = 'Dinner') {
  const request = new Request('https://render.example/extract', {
    method: 'POST',
    headers: {Origin: config.ALLOWED_ORIGINS, 'Content-Type': 'application/json'},
    body: JSON.stringify({text, images: [], today: '2027-01-01'}),
  });
  return handleRequest(request, config, async () => null, reserveGeminiRequest);
}

test('Gemini quota day changes at midnight Pacific in standard and daylight time', () => {
  assert.equal(geminiQuotaDay(new Date('2027-01-10T07:59:59Z')), '2027-01-09');
  assert.equal(geminiQuotaDay(new Date('2027-01-10T08:00:00Z')), '2027-01-10');
  assert.equal(geminiQuotaDay(new Date('2027-07-10T06:59:59Z')), '2027-07-09');
  assert.equal(geminiQuotaDay(new Date('2027-07-10T07:00:00Z')), '2027-07-10');
});

test('a failed, stale or exhausted reservation cannot trigger Gemini', async t => {
  let reserveResponse;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    calls++;
    assert.equal(url, config.GEMINI_QUOTA_URL);
    return reserveResponse;
  });
  assert.equal((await extract('')).status, 400);
  assert.equal(calls, 0);

  reserveResponse = Response.json({error: 'daily_limit', day: geminiQuotaDay()}, {status: 429});
  const exhausted = await extract();
  assert.equal(exhausted.status, 429);
  assert.match((await exhausted.json()).error, /midnight Pacific/);

  reserveResponse = Response.json({error: 'storage_unavailable'}, {status: 503});
  assert.equal((await extract()).status, 503);

  reserveResponse = Response.json({reserved: true, day: '2020-01-01'});
  assert.equal((await extract()).status, 503);
  assert.equal(calls, 3);
});

test('valid extraction reserves one slot before sending data to Gemini', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url);
    if (url === config.GEMINI_QUOTA_URL) {
      assert.equal(options.headers.Authorization, 'Bearer test-secret');
      assert.equal(options.body, undefined);
      return Response.json({reserved: true, day: geminiQuotaDay()});
    }
    return Response.json({candidates: [{content: {parts: [{text: '{"foundEvent":true,"title":"Dinner"}'}]}}]});
  });
  const response = await extract();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Server-Timing'), /^turnstile;dur=\d+, quota;dur=\d+, gemini;dur=\d+$/);
  assert.equal((await response.json()).event.title, 'Dinner');
  assert.equal(calls.length, 2);
  assert.equal(calls[0], config.GEMINI_QUOTA_URL);
  assert.match(calls[1], /^https:\/\/generativelanguage.googleapis.com\//);
});
