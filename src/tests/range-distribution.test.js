import test from 'node:test';
import assert from 'node:assert/strict';
import {rangeDistribution} from '../web/range-distribution.js';
test('selected weeks clip dates, include empty weeks and retain project contributions',()=>{
 const projects=[{id:'a',color:'#123456'},{id:'b',color:'#abcdef'}];
 const entries=[{date:'2026-11-30',projectId:'a',kind:'hours',hours:99},{date:'2026-12-01',projectId:'a',kind:'hours',hours:2},{date:'2026-12-03',projectId:'b',kind:'短',hours:0},{date:'2026-12-15',projectId:'a',kind:'hours',hours:3}];
 const result=rangeDistribution(entries,projects,{'短':1},{start:'2026-12-01',end:'2026-12-16'});
 assert.deepEqual(result.weeks.map(w=>[w.start,w.end,w.total]),[['2026-12-01','2026-12-06',3],['2026-12-07','2026-12-13',0],['2026-12-14','2026-12-16',3]]);
 assert.deepEqual(result.rows.map(r=>[r.p.id,r.total]),[['a',5],['b',1]]);
 assert.equal(result.weeks[0].segments.reduce((n,x)=>n+x.total,0),3);
});

test('group granularity aggregates the same project totals and weekly stacks',()=>{
 const projects=[{id:'a',name:'A',group:'Research',color:'#123456'},{id:'b',name:'B',group:'Research',color:'#abcdef'},{id:'c',name:'C',group:'Teaching',color:'#999999'}];
 const entries=[{date:'2026-12-01',projectId:'a',kind:'hours',hours:2},{date:'2026-12-03',projectId:'b',kind:'hours',hours:3},{date:'2026-12-08',projectId:'c',kind:'hours',hours:4}];
 const grouped=rangeDistribution(entries,projects,{}, {start:'2026-11-30',end:'2026-12-13'}, {grouped:true,groupColors:{Research:'#654321',Teaching:'#fedcba'}});
 assert.deepEqual(grouped.rows.map(r=>[r.p.name,r.total,r.p.color]),[['Research',5,'#654321'],['Teaching',4,'#fedcba']]);
 assert.deepEqual(grouped.weeks.map(w=>w.segments.map(s=>s.total)),[[5,0],[0,4]]);
 assert.deepEqual(grouped.weeks.map(w=>w.total),[5,4]);
});
