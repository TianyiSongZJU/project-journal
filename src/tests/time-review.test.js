import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTimeReview,sanitizeTimeReview,timeReviewRange,timeReviewDayCount} from '../web/time-review-model.js';
import {sanitizeViewState} from '../web/view-state.js';
const date='2026-10-28',block=(start,end,projectId='a')=>({id:`${start}/${projectId}`,start,end,projectId});
function fixture(){return {projects:[{id:'a',name:'论文',color:'#315c46'},{id:'b',name:'实验',color:'#aabbaa'}],settings:{estimates:{中:2}},entries:[{projectId:'a',date,kind:'hours',hours:3.5},{projectId:'b',date,kind:'中',hours:0}],timelineDays:{[date]:{applied:[block(420,480),block(540,630)],blocks:[block(420,480),block(540,630),block(900,960,'b')]}}}}
const options={start:date,end:date,startHour:8};
test('time review uses applied allocations only, keeps unlocated totals separate, and reports hidden early time',()=>{
 const state=fixture(),before=structuredClone(state),m=buildTimeReview(state,options);
 assert.equal(m.totalMinutes,150);assert.equal(m.visibleMinutes,90);assert.equal(m.hiddenMinutes,60);
 assert.equal(m.unlocatedHours,3);assert.equal(m.estimatedHours,2);assert.equal(m.recordedDays,1);assert.equal(m.summary.length,64);
 assert.equal(m.rows[0].cells[4].minutes,15);assert.equal(m.rows[0].cells[28].minutes,0,'unconfirmed selection is excluded');
 assert.deepEqual(m.rows[0].projectMinutes,[{projectId:'a',minutes:150}],'daily distribution includes early hours but excludes unconfirmed blocks');assert.equal(m.rows[0].unlocatedHours,3);
 assert.equal(m.summary.reduce((s,c)=>s+c.minutes,0),90);assert.deepEqual(state,before,'review must not modify records');
 const all=buildTimeReview(state,{...options,startHour:0});assert.equal(all.summary.length,96);assert.equal(all.visibleMinutes,150);assert.equal(all.hiddenMinutes,0);
});
test('project filters include confirmed blocks even without an entry and ignore unknown projects and malformed times',()=>{
 const state=fixture();state.timelineDays[date].applied.push(block(720,765,'b'),block(100,200,'deleted'),block(-1,600),block(900,1500));
 const m=buildTimeReview(state,{...options,projectIds:['b']});assert.equal(m.totalMinutes,45);assert.equal(m.unlocatedHours,1.25);assert.deepEqual(m.usedProjects,['b']);
 state.entries=[];assert.equal(buildTimeReview(state,{...options,projectIds:['b']}).totalMinutes,45);
});
test('duplicate and overlapping allocations count unique minutes and flag ambiguous attribution',()=>{
 const state=fixture();state.timelineDays[date].applied=[block(540,600),block(540,600),block(570,630,'b')];
 const m=buildTimeReview(state,options);assert.equal(m.totalMinutes,90);assert.equal(m.conflictMinutes,30);assert.equal(m.summary.reduce((s,c)=>s+c.minutes,0),90);
 assert.deepEqual(m.rows[0].cells[6].parts,[{projectId:'!conflict',minutes:15}]);assert.equal(m.rows[0].projectMinutes.reduce((n,p)=>n+p.minutes,0),90,'daily hover totals use unique minutes including a separate conflict bucket');
});
test('ranges retain empty dates, support leap day and have a bounded size',()=>{
 const state=fixture();const m=buildTimeReview(state,{start:'2024-02-28',end:'2024-03-01'});assert.equal(m.rows.length,3);assert.equal(m.rows[1].date,'2024-02-29');assert.equal(m.totalMinutes,0);assert(m.rows.every(r=>r.cells.every(c=>c.minutes===0)));
 assert.throws(()=>buildTimeReview(state,{start:'2026-02-30',end:'2026-03-05'}));assert.throws(()=>buildTimeReview(state,{start:'2026-10-29',end:date}));
 assert.equal(buildTimeReview(state,{start:'2024-01-01',end:'2024-12-31'}).rows.length,366);
 assert.throws(()=>buildTimeReview(state,{start:'2024-01-01',end:'2025-01-01'}),/366/);
 assert.equal(timeReviewDayCount('2025-03-08','2026-03-08'),366,'date counts do not depend on DST');
});
test('missing estimates are reported rather than invented and existing other-time fields take precedence',()=>{
 const state=fixture();state.settings.estimates={};const m=buildTimeReview(state,options);assert.equal(m.missingEstimates,1);assert.equal(m.unlocatedHours,1);
 state.entries[0]={projectId:'a',date,kind:'hours',hours:3,otherKind:'hours',otherHours:.5};assert.equal(buildTimeReview(state,options).unlocatedHours,.5);
});
test('fixed date windows migrate old preferences and support either endpoint across month and leap boundaries',()=>{
 const saved={start:'2026-10-15',end:date,startHour:0,colorMode:'project',highlightWeekends:false,preset:'14',anchorSide:'end',selectedDate:'2026-10-20',scrollTop:25,scrollLeft:0};
 assert.deepEqual(sanitizeTimeReview(saved,date),saved);assert.equal(sanitizeTimeReview({...saved,highlightWeekends:true},date).highlightWeekends,true);assert.equal(sanitizeTimeReview({...saved,highlightWeekends:'true'},date).highlightWeekends,false);
 assert.equal(sanitizeTimeReview({...saved,selectedDate:'2026-09-30'},date).selectedDate,'');
 const v=sanitizeViewState({mode:'time',timeReview:saved});assert.equal(v.mode,'time');assert.deepEqual(v.timeReview,saved);
 assert.deepEqual(timeReviewRange('7',date),{start:'2026-10-22',end:date,preset:'7',anchorSide:'end'});
 assert.deepEqual(timeReviewRange('30','2024-02-01','start'),{start:'2024-02-01',end:'2024-03-01',preset:'30',anchorSide:'start'});
 const legacy=sanitizeTimeReview({start:'2025-01-01',end:date,preset:'custom'},date);assert.equal(timeReviewDayCount(legacy.start,legacy.end),14);
 assert.equal(sanitizeTimeReview({end:date,preset:'28'},date).preset,'30');
});

test('weekday averages exclude weekend effort and dates while totals and daily rows stay unchanged',()=>{
 const state={projects:[{id:'a',name:'A'}],entries:[],settings:{},timelineDays:{}};
 for(const [date,minutes]of [['2026-12-11',60],['2026-12-12',120],['2026-12-13',180],['2026-12-14',60]])state.timelineDays[date]={applied:[block(540,540+minutes)]};
 const range={start:'2026-12-11',end:'2026-12-14'},all=buildTimeReview(state,range),work=buildTimeReview(state,{...range,highlightWeekends:true});
 assert.equal(all.totalMinutes,420);assert.equal(work.totalMinutes,420);assert.deepEqual(work.rows,all.rows);assert.deepEqual(work.summary,all.summary);
 assert.equal(all.averageVisibleMinutes/all.averageDays,105);assert.equal(work.averageVisibleMinutes/work.averageDays,60);assert.equal(work.averageDays,2);
 assert.equal(work.averageSummary.reduce((n,c)=>n+c.minutes,0),120);
 const weekend=buildTimeReview(state,{start:'2026-12-12',end:'2026-12-13',highlightWeekends:true});assert.equal(weekend.totalMinutes,300);assert.equal(weekend.averageDays,0);assert.equal(weekend.averageVisibleMinutes,0);assert(weekend.averageSummary.every(c=>c.minutes===0));
 const emptyWorkday=buildTimeReview(state,{start:'2026-12-10',end:'2026-12-11',highlightWeekends:true});assert.equal(emptyWorkday.averageDays,2);assert.equal(emptyWorkday.averageVisibleMinutes/emptyWorkday.averageDays,30);
});

test('partial quarters count the actual minutes of each accepted project',()=>{
 const state=fixture();
 state.timelineDays[date].applied=[block(540,545),block(545,550,'b')];
 const m=buildTimeReview(state,options);
 assert.equal(m.totalMinutes,10);
 assert.equal(m.rows[0].cells[4].minutes,10);
 assert.deepEqual(m.rows[0].projectMinutes,[{projectId:'a',minutes:5},{projectId:'b',minutes:5}]);
});

test('the overview can join matching quarters without moving minority minutes or filling gaps',()=>{
 const state=fixture();
 state.timelineDays[date].applied=[block(540,545),block(545,550,'b'),block(550,560),block(565,570)];
 const m=buildTimeReview(state,options);
 const [one,two]=m.rows[0].cells.slice(4,6);
 assert.deepEqual([one.dominant,two.dominant],['a','a']);
 assert.deepEqual(one.spans.map(p=>[p.start,p.end,p.projectId]),[[540,545,'a'],[545,550,'b'],[550,555,'a']]);
 assert.deepEqual(two.spans.map(p=>[p.start,p.end]),[[555,560],[565,570]]);
 assert.equal(m.totalMinutes,25);
 assert.deepEqual(m.averageSummary[4].parts,[{projectId:'a',minutes:10},{projectId:'b',minutes:5}]);
 assert.equal(m.summary[5].minutes,10);
});

test('a partial overlap cannot hide confirmed projects or add duplicate minutes',()=>{
 const state=fixture();
 state.timelineDays[date].applied=[block(540,550),block(548,555,'b')];
 const m=buildTimeReview(state,options);
 assert.equal(m.rows[0].cells[4].dominant,'a');
 assert.equal(m.totalMinutes,15);
 assert.deepEqual(m.summary[4].parts,[{projectId:'a',minutes:8},{projectId:'!conflict',minutes:2},{projectId:'b',minutes:5}]);
 assert.deepEqual(m.averageSummary[4].parts,m.summary[4].parts);
});
test('minute totals include the short project and leave idle gaps out of the trend',()=>{
 const state=fixture();
 state.timelineDays[date].applied=[block(540,542),block(544,548,'b'),block(550,555)];
 const m=buildTimeReview(state,options);
 assert.equal(m.totalMinutes,11);
 assert.equal(m.rows[0].cells[4].dominant,'a');
 for(const summary of [m.summary,m.averageSummary]){
  assert.deepEqual(summary[4].parts,[{projectId:'a',minutes:7},{projectId:'b',minutes:4}]);
  assert.equal(summary[4].minutes,11);
 }
});
