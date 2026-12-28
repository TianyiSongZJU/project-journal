import test from 'node:test';
import assert from 'node:assert/strict';
import {notebookIndex,searchNotebook,headings} from '../web/notebook-index.js';

test('local index resolves work mentions, ignores quoted code references, and deduplicates sources',()=>{
 const ref='[@](#journal-work/a/item)';
 const {sources,rows}=notebookIndex({projects:[
  {id:'a',name:'研究',workLinks:[{id:'item',name:'Meeting',note:'测试摘要'}]},
  {id:'b',name:'项目',note:'[关键结论](#journal-mark/finding) 实验 '+ref+' '+ref+'\n[数据](#journal-note/a/2026-12-23/section/%E5%9B%BE)'},
  {id:'c',name:'代码',note:'`'+ref+'`\n~~~md\n'+ref+'\n~~~'}
 ]});
 assert.deepEqual(sources.get('#journal-work/a/item').map(r=>r.pid),['b']);
 assert.deepEqual(sources.get('#journal-note/a/2026-12-23').map(r=>r.pid),['b']);
 assert.equal(searchNotebook(rows,'项目 meeting','notes').length,1);
 assert.equal(searchNotebook(rows,'关键结论 实验','mark')[0].row.pid,'b');
 assert.equal(searchNotebook(rows,'测试','work').length,1);
});
test('sections skip code and index headings 1 to 3',()=>{
 assert.deepEqual(headings('## 记录\n~~~\n# Code\n~~~\n### 来源\n#### 参考'),[{level:2,title:'记录'},{level:3,title:'来源'}]);
});
