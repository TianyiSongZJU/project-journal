import test from 'node:test';
import assert from 'node:assert/strict';
import {relativeDateLabel} from '../web/model.js';

test('relative dates use local days, week boundaries, and nearby-day names first',()=>{
 for(const [date,label] of [
  ['2026-12-05','昨天'],['2026-12-06','今天'],['2026-12-07','明天'],
  ['2026-12-08','后天'],['2026-12-09','大后天'],['2026-12-10','下周四'],
  ['2026-12-13','下周日'],['2026-12-14',''],['2026-12-04',''],['',''],['2026-02-30','']
 ])assert.equal(relativeDateLabel(date,'2026-12-06'),label);
 assert.equal(relativeDateLabel('2026-12-11','2026-12-07'),'这周五');
 assert.equal(relativeDateLabel('2027-01-01','2026-12-28'),'这周五');
 assert.equal(relativeDateLabel('2027-01-04','2026-12-28'),'下周一');
 assert.equal(relativeDateLabel('2027-01-11','2026-12-28'),'');
});
