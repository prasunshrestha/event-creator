import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCalendar,localToUtc} from '../calendar.js';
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
