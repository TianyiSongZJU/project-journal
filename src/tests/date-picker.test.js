import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeCalendarValue,calendarMonthDays} from '../web/date-picker.js';
test('typed dates normalize separators and reject invalid days',()=>{
 for(const value of ['2026-2-3','2026/02/03','2026.2.3','20260203'])assert.equal(normalizeCalendarValue(value),'2026-02-03');
 assert.equal(normalizeCalendarValue('2026/2','month'),'2026-02');
 assert.equal(normalizeCalendarValue('202602','month'),'2026-02');
 for(const value of ['2026-02-29','2026-13-01','2026-04-31','2026-2',''])assert.equal(normalizeCalendarValue(value),'');
 assert.equal(normalizeCalendarValue('2028-02-29'),'2028-02-29');
});
test('month grid starts Monday and includes complete weeks',()=>{
 const days=calendarMonthDays('2026-12');
 assert.equal(days[0],'2026-11-30');
 assert.equal(days.length,42);
 assert.equal(days[6],'2026-12-06');
});
test('relative typed dates use the local week and remain invalid in month fields',()=>{
 for(const [text,want] of [['今天','2026-12-27'],['明天','2026-12-28'],['本周一','2026-12-21'],['下周五','2027-01-01'],['下星期天','2027-01-03'],['下周八','']]){
  assert.equal(normalizeCalendarValue(text,'date','2026-12-27'),want);
  assert.equal(normalizeCalendarValue(text,'month','2026-12-27'),'');
 }
});
