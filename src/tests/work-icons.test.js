import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveWorkIcon,workIcon,workIconOptions} from '../web/work-icons.js';

test('work icons identify local documents by final suffix and preserve folder identity',()=>{
 for(const [address,id] of [
  ['答辩稿.PPTX','ppt'],['D:\\成果\\进展.pptm','ppt'],['/资料/报告.DOCX','word'],
  ['draft.xlsx','excel'],['调研.MD','markdown'],['notes.markdown','markdown'],
  ['a.pdf','pdf'],['experiment.ipynb','source'],['out.plot.png','image'],
  ['slides.tar.gz','archive'],['folder.md/report','file'],['doc.pdf.bak','file']
 ])assert.equal(resolveWorkIcon({kind:'file',address}),id,address);
 assert.equal(resolveWorkIcon({kind:'folder',address:'/资料/2026.md'}),'folder');
 assert.equal(resolveWorkIcon({kind:'folder',address:'.',root:'p'}),'folder');
});

test('service recognition checks parsed host and protocol, not arbitrary address text',()=>{
 for(const [address,id] of [
  ['https://chatgpt.com/c/abc','chat'],['https://chatgpt.com/g/g-a/c/abc','chat'],
  ['https://chatgpt.com/g/g-a/project?f=1','work'],['codex://threads/abc-123','work'],
  ['https://chatgpt.com/codex/tasks/abc','work'],['https://GEMINI.google.com/app/t','gemini'],
  ['https://g.co/gemini/share/abc','gemini'],['https://claude.ai/chat/example','claude'],
  ['https://example.org/文献%2EPDF?download=1','pdf'],['https://example.org/out.PPT#p2','ppt'],
  ['https://example.org/?file=abc.md','web'],['https://example.org/claude.ai','web'],
  ['https://chatgpt.com.example.org/c/abc','web'],['https://claude.ai.evil.example','web'],
  ['https://notclaude.ai','web'],['https://example.org@gemini.google.com/','web'],
  ['ftp://claude.ai','web'],['codex://invalid/threads','web'],['https://example.org/%zz','web']
 ])assert.equal(resolveWorkIcon({kind:'web',address}),id,address);
});

test('manual overrides are independent of destination and unknown ids fall back to automatic',()=>{
 const item={kind:'file',address:'report.docx',icon:'gemini'};
 assert.equal(resolveWorkIcon(item),'gemini');
 assert.equal(workIcon(item),workIcon({address:'https://gemini.google.com/'}));
 assert.equal(item.address,'report.docx');
 for(const icon of ['',null,'future','__proto__','constructor','<script>alert(1)</script>']){
  assert.equal(workIcon({...item,icon}),workIcon({icon:'word'}));
 }
});

test('each selectable icon provides a distinct, offline graphic with the common viewBox',()=>{
 const ids=new Set(),graphics=new Set();
 for(const {id,label} of workIconOptions){
  assert.ok(label&&id&&id!=='auto');
  const markup=workIcon({icon:id});
  assert.match(markup,/^<svg viewBox="0 0 24 24" aria-hidden="true".*<\/svg>$/);
  assert.doesNotMatch(markup,/href|<image|<script|<foreignObject|fill="#|stroke="#/i);
  ids.add(id);graphics.add(markup);
 }
 assert.equal(ids.size,workIconOptions.length);
 assert.equal(graphics.size,workIconOptions.length);
});
