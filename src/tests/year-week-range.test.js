import test from 'node:test';
import assert from 'node:assert/strict';
import {setupYearWeekRange} from '../web/year-week-range.js';
const weeks=[{start:'2026-11-02',end:'2026-11-08'},{start:'2026-11-09',end:'2026-11-15'},{start:'2026-11-16',end:'2026-11-22'},{start:'2026-11-23',end:'2026-11-29'},{start:'2026-11-30',end:'2026-12-06'}];
function fixture(first,last){let range={start:weeks[first].start,end:weeks[last].end};const handlers={};setupYearWeekRange({calendar:{addEventListener:(name,fn)=>handlers[name]=fn},getWeeks:()=>weeks,getRange:()=>range,onChange:value=>range=value,onFinish:()=>{}});return {range:()=>range,key:(key,shiftKey=false)=>handlers.keydown({key,shiftKey,target:{closest:()=>true},preventDefault(){},stopImmediatePropagation(){}})}}
test('three-week window slides one week in either direction',()=>{const f=fixture(1,3);f.key('ArrowRight');assert.deepEqual(f.range(),{start:weeks[2].start,end:weeks[4].end});f.key('ArrowLeft');assert.deepEqual(f.range(),{start:weeks[1].start,end:weeks[3].end})});
test('full window stays intact at finite calendar boundaries',()=>{const f=fixture(0,2);f.key('ArrowLeft');assert.deepEqual(f.range(),{start:weeks[0].start,end:weeks[2].end});for(let i=0;i<5;i++)f.key('ArrowRight');assert.deepEqual(f.range(),{start:weeks[2].start,end:weeks[4].end})});
test('single-week movement and shift extension still work',()=>{const f=fixture(1,1);f.key('ArrowRight');assert.deepEqual(f.range(),{start:weeks[2].start,end:weeks[2].end});f.key('ArrowRight',true);assert.deepEqual(f.range(),{start:weeks[2].start,end:weeks[3].end})});
