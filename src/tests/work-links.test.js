import test from 'node:test';
import assert from 'node:assert/strict';
import {parseWorkAddress,bindAddress,resolveWorkAddress} from '../web/work-links.js';

test('work links recognize conversation URLs, titles and local files',()=>{
 assert.equal(parseWorkAddress('[进度](codex://threads/abcd)').name,'进度');
 assert.equal(parseWorkAddress('https://chatgpt.com/c/a').kind,'chat');
 assert.equal(parseWorkAddress('https://chatgpt.com.example.com/c/a').kind,'web');
 assert.equal(parseWorkAddress('file:///Users/me/%E8%AE%A1%E5%88%92.pdf').name,'计划.pdf');
 for(const value of ['javascript:alert(1)','data:text/html,foo','codex://execute/foo','//example.org','https://user@example.org/'])assert.equal(parseWorkAddress(value),undefined);
});
test('relative work links use the deepest matching folder and refuse ambiguous or unsafe paths',()=>{
 const roots=[{path:'/me/School'},{path:'/me/School/Project'}];
 const entry=bindAddress(parseWorkAddress('/me/School/Project/papers/a.pdf'),roots);
 assert.equal(entry.root,'Project');
 assert.equal(entry.address,'papers/a.pdf');
 assert.equal(resolveWorkAddress(entry,[{path:'D:\\Project'}]),'D:\\Project\\papers\\a.pdf');
 assert.equal(resolveWorkAddress(entry,[...roots,{path:'/other/Project'}]),'');
 assert.equal(resolveWorkAddress({...entry,address:'../a.pdf'},roots),'');
 assert.equal(resolveWorkAddress(entry,[]),'');
 assert.equal(bindAddress(parseWorkAddress('/me/Schools/a'),roots).root,undefined);
});
