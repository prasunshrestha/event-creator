import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCalendar} from '../calendar.js';
import {createShareLink, readShareLink, shareLifetime} from '../share.js';

const base = 'https://example.github.io/event-creator/?old=1#previous';
const identity = {uid:'test-id', createdAt:0};
const sharedAt = Date.UTC(2026, 11, 17);
const event = {
  title: 'काठमाडौँ & friends', startDate: '2026-12-20', endDate: '2026-12-20',
  startTime: '20:00', endTime: '22:30', timeZone: 'Asia/Kathmandu',
  location: 'Library, Kathmandu', notes: 'Bring a book.\nhttps://example.com/invite#details', allDay: false,
};

test('shares the reviewed event and the same calendar file without including source data', () => {
  const url = new URL(createShareLink(base, {...event, sourceText:'private source text'}, identity, sharedAt));
  assert.equal(url.pathname, '/event-creator/');
  assert.equal(url.search, '');
  assert.match(url.hash, /^#event=[\w-]+$/);
  const shared = readShareLink(url.hash, sharedAt);
  assert.deepEqual(shared, {event, ...identity, expiresAt:sharedAt + shareLifetime});
  assert.equal(buildCalendar(shared.event, shared.createdAt, shared.uid), buildCalendar(event, identity.createdAt, identity.uid));
});

test('expires a shared link exactly 48 hours after sharing, independently of calendar creation', () => {
  const url = new URL(createShareLink(base, event, identity, sharedAt));
  const expiry = sharedAt + 48 * 60 * 60 * 1000;
  assert.deepEqual(readShareLink(url.hash, expiry - 1).event, event);
  assert.deepEqual(readShareLink(url.hash, expiry), {expired:true});
});

test('uses the calendar creation time for older links', () => {
  const legacy = {...identity, createdAt:sharedAt};
  const token = Buffer.from(JSON.stringify({version:1, event, ...legacy})).toString('base64url');
  const hash = '#event=' + token;
  assert.deepEqual(readShareLink(hash, sharedAt + shareLifetime - 1).event, event);
  assert.deepEqual(readShareLink(hash, sharedAt + shareLifetime), {expired:true});
});

test('preserves inclusive all-day dates in the shared file', () => {
  const allDay = {...event, allDay:true, endDate:'2026-12-21', startTime:'', endTime:'', timeZone:''};
  const shared = readShareLink(new URL(createShareLink(base, allDay, identity)).hash);
  assert.match(buildCalendar(shared.event, shared.createdAt, shared.uid), /DTEND;VALUE=DATE:20261222\r\n/);
});

test('rejects malformed share links and calendar IDs with injected properties', () => {
  assert.throws(() => readShareLink('#event=%%%'), /invalid or incomplete/);
  const injected = new URL(createShareLink(base, event, {...identity, uid:'id\r\nATTENDEE:malicious@example.com'}));
  assert.throws(() => readShareLink(injected.hash), /invalid or incomplete/);
  assert.throws(() => createShareLink(base, {...event, notes:'x'.repeat(20_000)}, identity), /Shorten the event details/);
});
