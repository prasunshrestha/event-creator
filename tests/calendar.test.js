import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCalendar,formatEventTime,localToUtc,parseEventDate,parseEventTime} from '../calendar.js';

test('parses named and relative dates and rejects invalid or ambiguous dates', () => {
  const today = '2026-12-31';
  assert.equal(parseEventDate('today', today), '2026-12-31');
  assert.equal(parseEventDate(' tomorrow ', today), '2027-01-01');
  assert.equal(parseEventDate('Dec 20', today), '2026-12-20');
  assert.equal(parseEventDate('29 February 2028', today), '2028-02-29');
  assert.equal(parseEventDate('2026-12-20', today), '2026-12-20');
  for (const invalid of ['Feb 29, 2027', 'Apr 31', 'Smarch 12', '12/01/2026']) {
    assert.equal(parseEventDate(invalid, today), '');
  }
});

test('normalizes typed 12-hour and 24-hour times and rejects incomplete times', () => {
  for (const [input, expected] of [
    ['8pm', '20:00'], ['8 PM', '20:00'], ['8:30 pm', '20:30'], ['20:30', '20:30'],
    ['1030p', '22:30'], ['1030PM', '22:30'], ['930a', '09:30'], ['12:15 p.m.', '12:15'],
    ['12am', '00:00'], ['12pm', '12:00'], ['midnight', '00:00'], ['noon', '12:00'],
  ]) {
    assert.equal(parseEventTime(input), expected);
  }
  for (const invalid of ['8', '0pm', '13pm', '8:60pm', '24:00', '8:3pm', '1030', '1060p', '1300pm']) {
    assert.equal(parseEventTime(invalid), '');
  }
});

test('displays editable times in AM/PM and preserves their export values', () => {
  for (const [time, display] of [
    ['00:00', '12:00 AM'], ['08:05', '8:05 AM'], ['12:00', '12:00 PM'], ['20:30', '8:30 PM'],
  ]) {
    assert.equal(formatEventTime(time), display);
    assert.equal(parseEventTime(display), time);
  }
  assert.equal(formatEventTime('8pm'), '8:00 PM');
  assert.equal(formatEventTime(''), '');
});

test('typed dates and times export in the selected event time zone', () => {
  const date = parseEventDate('tomorrow', '2026-12-19');
  const result = buildCalendar({
    title: 'Dinner', allDay: false, startDate: date, endDate: date,
    startTime: parseEventTime('8pm'), endTime: parseEventTime('9:30pm'), timeZone: 'Asia/Kathmandu',
  }, 0, '123');
  assert.match(result, /DTSTART:20261220T141500Z\r\n/);
  assert.match(result, /DTEND:20261220T154500Z\r\n/);
});
test('uses the event local timezone and date-specific daylight saving',()=>{
  assert.equal(new Date(localToUtc('2027-01-04','18:00','Asia/Kathmandu')).toISOString(),'2027-01-04T12:15:00.000Z');
  assert.equal(new Date(localToUtc('2027-07-04','18:00','America/New_York')).toISOString(),'2027-07-04T22:00:00.000Z');
  assert.equal(new Date(localToUtc('2027-01-04','18:00','America/New_York')).toISOString(),'2027-01-04T23:00:00.000Z');
});
test('rejects skipped and ambiguous daylight saving times',()=>{
  assert.throws(()=>localToUtc('2027-03-14','02:30','America/New_York'),/does not exist/);
  assert.throws(()=>localToUtc('2027-11-07','01:30','America/New_York'),/occurs twice/);
});
test('writes valid all-day inclusive end and escapes text',()=>{
  const result=buildCalendar({title:'Coffee, tea; & plans',startDate:'2027-03-01',endDate:'2027-03-02',allDay:true,location:'A, B',notes:'Line 1\nLine 2'},0,'123');
  assert.match(result,/DTSTART;VALUE=DATE:20270301\r\n/); assert.match(result,/DTEND;VALUE=DATE:20270303\r\n/);
  assert.match(result,/SUMMARY:Coffee\\, tea\\; & plans/); assert.match(result,/DESCRIPTION:Line 1\\nLine 2/);
});
test('folds long unicode lines at 75 UTF-8 octets',()=>{
  const result=buildCalendar({title:'क'.repeat(90),startDate:'2027-03-01',endDate:'2027-03-01',allDay:true},0,'123');
  for(const line of result.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
});
test('rejects missing or reversed times',()=>{
  assert.throws(()=>buildCalendar({title:'Dinner',startDate:'2027-02-01',endDate:'2027-02-01',allDay:false,startTime:'18:00',endTime:'17:00',timeZone:'Asia/Kathmandu'},0,'123'),/end must be after/);
});
