import test from 'node:test';
import assert from 'node:assert/strict';
import {noteRevisions} from '../web/note-versions.js';
test('project version preview ignores redo history and unrelated edits',()=>{
 const history={cursor:3,versions:['a','a','b','','redo'].map((note,at)=>({at,snapshot:{projects:[{id:'one',note}],entries:[{projectId:'one',date:'2026-01-02',note:'day'}]}}))};
 assert.deepEqual(noteRevisions({history},'one','').map(r=>r.text),['','b','a']);
 assert.deepEqual(noteRevisions({history},'one','2026-01-02'),[{text:'day',at:0}]);
 assert.deepEqual(noteRevisions({history},'two',''),[]);
});
