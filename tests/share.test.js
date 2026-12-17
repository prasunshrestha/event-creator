import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCalendar} from '../calendar.js';
import {createShareLink, readShareLink} from '../share.js';

const base = 'https://example.github.io/event-creator/?old=1#previous';
const identity = {uid:'test-id', createdAt:0};
const event = {
  title: 'काठमाडौँ & friends', startDate: '2026-12-20', endDate: '2026-12-20',
  startTime: '20:00', endTime: '22:30', timeZone: 'Asia/Kathmandu',
  location: 'Library, Kathmandu', notes: 'Bring a book.\nhttps://example.com/invite#details', allDay: false,
};

test('shares the reviewed event and the same calendar file without including source data', () => {
  const url = new URL(createShareLink(base, {...event, sourceText:'private source text'}, identity));
  assert.equal(url.pathname, '/event-creator/');
  assert.equal(url.search, '');
  assert.match(url.hash, /^#event=[\w-]+$/);
  const shared = readShareLink(url.hash);
  assert.deepEqual(shared, {event, ...identity});
  assert.equal(buildCalendar(shared.event, shared.createdAt, shared.uid), buildCalendar(event, identity.createdAt, identity.uid));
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
