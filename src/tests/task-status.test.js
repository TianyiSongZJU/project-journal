import test from 'node:test';
import assert from 'node:assert/strict';
import {deadlineClosed,deadlineStatus,setDeadlineStatus,deadlineResultText,deadlineResultDetail,completionsOnDate} from '../web/task-status.js';
import {projectNodeOverview} from '../web/desktop-editor.js';
test('completion keeps the planned date and records the actual day',()=>{const d={date:'2026-12-05'};setDeadlineStatus(d,'done','2026-12-07');assert.equal(d.date,'2026-12-05');assert.equal(d.completedDate,'2026-12-07');assert.equal(deadlineResultText(d),'12月7日完成 · 晚2天');assert(deadlineClosed(d));});
test('legacy completed tasks retain an unknown completion date',()=>{const d={date:'2026-12-05',done:true};setDeadlineStatus(d,'done');assert.equal(d.completedDate,undefined);assert.equal(deadlineResultText(d),'已完成');});
test('cancel and restore clear incompatible outcome metadata',()=>{const d={date:'2026-12-05',done:true,completedDate:'2026-12-07'};setDeadlineStatus(d,'cancelled');d.cancelReason='计划调整';assert(!d.done);assert(!d.completedDate);assert.equal(deadlineStatus(d),'cancelled');assert.equal(deadlineResultText(d),'已取消 · 计划调整');setDeadlineStatus(d,'pending');assert(!deadlineClosed(d));assert(!d.cancelReason);});
test('completion projections do not duplicate same-day tasks or count effort',()=>{const d={id:'late',date:'2026-12-05',done:true,completedDate:'2026-12-07'},p={id:'p',deadlines:[d,{id:'same',date:'2026-12-07',done:true,completedDate:'2026-12-07'},{id:'old',date:'2026-12-05',done:true},{id:'cancelled',date:'2026-12-05',cancelled:true}]};assert.deepEqual(completionsOnDate([p],'2026-12-07'),[{p,d}]);assert.equal(completionsOnDate([p],'2026-12-06').length,0);});
test('cancelled tasks are neither pending nor completed in native counts',()=>{assert.deepEqual(projectNodeOverview({deadlines:[{date:'2026-12-01',cancelled:true},{date:'2026-12-02',done:true}]}),{pending:0,done:1,next:null});});

test('compact task rows omit redundant completion labels and retain useful outcome details',()=>{
 assert.equal(deadlineResultDetail({done:true,date:'2026-12-05'}),'');
 assert.equal(deadlineResultDetail({done:true,date:'2026-12-05',completedDate:'2026-12-05'}),'');
 assert.equal(deadlineResultDetail({done:true,date:'2026-12-05',completedDate:'2026-12-07'}),'12月7日完成 · 晚2天');
 assert.equal(deadlineResultDetail({cancelled:true}),'');
 assert.equal(deadlineResultDetail({cancelled:true,cancelReason:'计划调整'}),'已取消 · 计划调整');
});
