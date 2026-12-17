import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCalendar} from '../calendar.js';
import {createShareLink, readLegacyShareLink, shareLifetime} from '../share.js';
import {randomBytes} from 'node:crypto';
import {createSharedEvent, openSharedEvent} from '../worker/share-links.js';
import {handleRequest} from '../worker/index.js';

const base = 'https://example.github.io/event-creator/?old=1#previous';
const identity = {uid:'test-id', createdAt:0};
const sharedAt = Date.UTC(2026, 11, 17);
const event = {
  title: 'काठमाडौँ & friends', startDate: '2026-12-20', endDate: '2026-12-20',
  startTime: '20:00', endTime: '22:30', timeZone: 'Asia/Kathmandu',
  location: 'Library, Kathmandu', notes: 'Bring a book.\nhttps://example.com/invite#details', allDay: false,
};
const secret = randomBytes(32).toString('base64url');
const clock = now => () => now;
const legacyHash = content => '#event=' + Buffer.from(JSON.stringify(content)).toString('base64url');

test('shares an encrypted reviewed event and recovers the same calendar file', async () => {
  const request = {event:{...event, sourceText:'private source text'}, ...identity};
  const {status, body:{token}} = await createSharedEvent(request, secret, sharedAt);
  assert.equal(status, 201);
  const url = new URL(createShareLink(base, token));
  assert.equal(url.pathname, '/event-creator/');
  assert.equal(url.search, '');
  assert.equal(url.hash, '#share=' + token);
  assert.doesNotMatch(Buffer.from(token.split('.')[1], 'base64url').toString(), /काठमाडौँ|Bring a book|private source text/);
  assert.notEqual((await createSharedEvent(request, secret, sharedAt)).body.token, token);
  const {body:shared} = await openSharedEvent(token, secret, clock(sharedAt));
  assert.deepEqual(shared, {event, ...identity, expiresIn:shareLifetime});
  assert.equal(buildCalendar(shared.event, shared.createdAt, shared.uid), buildCalendar(event, identity.createdAt, identity.uid));
});

test('refuses to decrypt a saved token at 48 hours and rejects changes to the deadline', async () => {
  const {body:{token}} = await createSharedEvent({event, ...identity}, secret, sharedAt);
  const expiry = sharedAt + 48 * 60 * 60 * 1000;
  assert.deepEqual((await openSharedEvent(token, secret, clock(expiry - 1))).body.event, event);
  assert.deepEqual(await openSharedEvent(token, secret, clock(expiry)),
    {status:410, body:{error:'This event link has expired.'}});
  const [, ciphertext] = token.split('.');
  assert.equal((await openSharedEvent(`${(expiry + 1_000).toString(36)}.${ciphertext}`, secret, clock(expiry))).status, 404);
  const corrupted = Buffer.from(ciphertext, 'base64url');
  corrupted[12] ^= 1;
  assert.equal((await openSharedEvent(`${expiry.toString(36)}.${corrupted.toString('base64url')}`, secret, clock(expiry - 1))).status, 404);
  assert.equal((await openSharedEvent(token, randomBytes(32).toString('base64url'), clock(expiry - 1))).status, 404);
});

test('respects the original display cutoff for both generations of legacy links', () => {
  const legacy = {...identity, createdAt:sharedAt};
  const old = legacyHash({version:1, event, ...legacy});
  const recent = legacyHash({version:2, event, ...identity, sharedAt});
  for (const hash of [old, recent]) {
    assert.deepEqual(readLegacyShareLink(hash, sharedAt + shareLifetime - 1).event, event);
    assert.deepEqual(readLegacyShareLink(hash, sharedAt + shareLifetime), {expired:true});
  }
});

test('preserves inclusive all-day dates in the shared file', async () => {
  const allDay = {...event, allDay:true, endDate:'2026-12-21', startTime:'', endTime:'', timeZone:''};
  const {body:{token}} = await createSharedEvent({event:allDay, ...identity}, secret, sharedAt);
  const {body:shared} = await openSharedEvent(token, secret, clock(sharedAt));
  assert.match(buildCalendar(shared.event, shared.createdAt, shared.uid), /DTEND;VALUE=DATE:20261222\r\n/);
});

test('rejects malformed links, invalid IDs, and large events', async () => {
  assert.throws(() => readLegacyShareLink('#event=%%%'), /invalid or incomplete/);
  await assert.rejects(createSharedEvent({event, ...identity, uid:'id\r\nATTENDEE:malicious@example.com'}, secret), /invalid or incomplete/);
  assert.equal((await openSharedEvent('%%%', secret)).status, 404);
  assert.equal((await createSharedEvent({event:{...event, notes:'x'.repeat(20_000)}, ...identity}, secret)).status, 413);
});

test('requires verification to create a share, and opens it without using the Gemini cap', async () => {
  const origin = new URL(base).origin;
  const env = {ALLOWED_ORIGINS:origin, SHARE_LINK_KEY:secret};
  let verifications = 0;
  const verify = async (request, options, body) => {
    verifications++;
    return body?.turnstileToken === 'test-token' ? null : {status:403,error:'Verification is required.'};
  };
  const reserve = () => assert.fail('Sharing should never reserve a Gemini request.');
  function request(path, body) {
    return handleRequest(new Request(origin + path, {
      method:'POST', headers:{Origin:origin, 'Content-Type':'application/json'}, body:JSON.stringify(body),
    }), env, verify, reserve);
  }
  assert.equal((await request('/shares', {event, ...identity})).status, 403);
  const created = await request('/shares', {event, ...identity, turnstileToken:'test-token'});
  assert.equal(created.status, 201);
  const {token} = await created.json();
  const opened = await request('/shares/read', {token});
  assert.equal(opened.status, 200);
  assert.equal(opened.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual((await opened.json()).event, event);
  const old = await createSharedEvent({event, ...identity}, secret, Date.now() - shareLifetime);
  const expired = await request('/shares/read', {token:old.body.token});
  assert.equal(expired.status, 410);
  assert.deepEqual(await expired.json(), {error:'This event link has expired.'});
  assert.equal(verifications, 2);
});
