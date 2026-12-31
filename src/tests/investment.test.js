import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTimeReview} from '../web/time-review-model.js';
import {countsGroup,reviewIncludes} from '../web/investment.js';

test('default investment and explicit selection agree for totals, distribution and manually entered hours',()=>{
 const date='2026-12-31',state={projects:[{id:'a',group:'科研'},{id:'b',group:'休闲'},{id:'c',group:'休闲'}],
  settings:{estimates:{}},timelineDays:{[date]:{applied:[{projectId:'a',start:545,end:550},{projectId:'b',start:550,end:555}]}},
  entries:[{projectId:'c',date,kind:'hours',hours:2}]};
 const review=projectIds=>buildTimeReview(state,{projectIds,start:date,end:date});
 assert.deepEqual(review().projects.map(x=>x.id),['a']);
 assert.equal(review().totalMinutes,5);
 assert.equal(review().unlocatedHours,0);
 assert.equal(review(['a','b']).totalMinutes,10);
 assert.equal(review(['b','c']).unlocatedHours,2);
 assert.deepEqual(review(['b']).usedProjects,['b']);
 assert.equal(reviewIncludes(state,new Set(['c']))('c'),true);
 state.settings.groupInvestment={'休闲':true,'科研':false};
 assert.equal(countsGroup(state.settings,'休闲'),true);
 assert.deepEqual(review().projects.map(x=>x.id),['b','c']);
});
