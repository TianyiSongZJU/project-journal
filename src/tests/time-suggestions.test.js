import test from 'node:test';import assert from 'node:assert/strict';import {suggestTimeSlots,availableSuggestions,adoptSuggestion,dedupeFileChanges} from '../web/time-suggestions.js';
const a=(start,pid='a',basis='document',seconds=900)=>({start,end:start+15,seconds,projectId:pid,basis:{[basis]:seconds}}),f=(at,pid='a',extra={})=>({at,projectId:pid,path:'报告.docx',...extra});const infer=(activities=[],files=[],rest={})=>suggestTimeSlots({activities,files,projectIds:['a','b'],...rest});
test('bound document is strong, filename is medium, unclassified app alone stays unknown',()=>{assert.equal(infer([a(540)])[0].confidence,'strong');assert.equal(infer([a(540,'a','filename')])[0].confidence,'medium');assert.deepEqual(infer([a(540,'')]),[])});
test('conflicting projects are not assigned and short incidental foreground use buys no quarter',()=>{assert.deepEqual(infer([a(540,'a','document',600),a(540,'b','document',300)]),[]);assert.deepEqual(infer([a(540,'a','document',60)]),[])});
test('one save, legacy mtimes and batch synchronization cannot generate effort',()=>{assert.deepEqual(infer([],[f(541)]),[]);assert.deepEqual(infer([],[f(541,'a',{bulk:true}),f(550,'a',{bulk:true})]),[]);assert.deepEqual(infer([],[f(541,'a',{legacy:true}),f(550,'a',{legacy:true})]),[])});
test('recurring file changes suggest a weak span and can guide unknown foreground activity',()=>{assert.equal(infer([],[f(541),f(550)])[0].confidence,'low');const slots=infer([a(540,'')],[f(535),f(555)]);assert.equal(slots[0].projectId,'a');assert.equal(slots[0].confidence,'low');assert.deepEqual(infer([a(540,'')],[f(541),f(550,'b')]),[])});
test('short gap connects only active same-project anchors and obeys configured interval',()=>{const activity=[a(540),a(555,''),a(570)];const slots=infer(activity);assert.equal(slots.length,3);assert.equal(slots[1].confidence,'low');assert.equal(infer(activity,[],{gapMinutes:5}).length,2);assert.equal(infer([a(540),a(570)]).length,2);assert.equal(infer([a(540),a(555,''),a(570,'b')]).length,2)});
test('manual selections always win and future or hidden quarters are excluded',()=>{const slots=infer([a(540),a(555),a(570)]),blocks=[{start:555,end:570,projectId:'b'}];const out=availableSuggestions(slots,blocks,{start:540,end:1440,nowEnd:585});assert.deepEqual(out.map(x=>[x.start,x.end]),[[540,555],[570,585]]);assert.equal(availableSuggestions(slots,[],{start:540,end:1440,nowEnd:560})[0].end,555);assert.deepEqual(availableSuggestions(slots,[],{start:600,end:1440}),[])});
test('adjacent quarters merge without mutating cached evidence; duplicate observations do not inflate displayed duration',()=>{const slots=infer([a(540),a(540),a(555)]),before=structuredClone(slots),out=availableSuggestions(slots,[]);assert.equal(out.length,1);assert.equal(out[0].end-out[0].start,30);assert.equal(out[0].observedMinutes,30);assert.deepEqual(slots,before)});
test('removed projects never receive suggestions',()=>{assert.deepEqual(infer([a(540,'missing')],[f(541,'missing'),f(550,'missing')]),[])});

test('same project merges across different evidence strengths, retaining all reasons',()=>{const slots=infer([a(540),a(555,''),a(570)]),out=availableSuggestions(slots,[]);assert.equal(out.length,1);assert.equal(out[0].start,540);assert.equal(out[0].end,585);assert.equal(out[0].confidence,'mixed');assert.equal(out[0].reasons.length,2);assert.equal(availableSuggestions(slots,[{start:555,end:570}]).length,2)});
test('each optional attribution rule can be disabled independently',()=>{assert.deepEqual(infer([a(540)],[],{rules:{document:false}}),[]);assert.equal(infer([a(540,'a','filename')],[],{rules:{document:false}}).length,1);assert.deepEqual(infer([a(540,'a','filename')],[],{rules:{filename:false}}),[]);assert.deepEqual(infer([a(540,'a','folder')],[],{rules:{folder:false}}),[]);assert.deepEqual(infer([],[f(541),f(550)],{rules:{files:false}}),[]);assert.equal(infer([a(540),a(555,''),a(570)],[],{rules:{gap:false}}).length,2);assert.equal(infer([],[f(541,'a',{bulk:true}),f(550,'a',{bulk:true})],{rules:{ignoreBulk:false}}).length,1)});
test('disabling a basis does not claim its seconds as another rule',()=>{const activity={...a(540),basis:{document:600,filename:300}};assert.deepEqual(infer([activity],[],{rules:{document:false}}),[])});

test('adoption connects both touching sides, preserves unrelated projects and does not mutate saved blocks',()=>{const blocks=[{id:'left',start:540,end:555,projectId:'a'},{id:'right',start:570,end:585,projectId:'a'},{id:'other',start:585,end:600,projectId:'b'},{id:'gap',start:615,end:630,projectId:'a'}],before=structuredClone(blocks);const result=adoptSuggestion(blocks,{id:'new',start:555,end:570,projectId:'a'});assert.equal(result.blocks.length,3);assert.deepEqual([result.block.start,result.block.end],[540,585]);assert.ok(['left','right'].includes(result.block.id));assert.deepEqual(blocks,before)});

test('same project across devices uses max duration, not summed evidence',()=>{const out=infer([{...a(540,'a','document',180),deviceId:'mac',device:'Mac'},{...a(540,'a','document',180),deviceId:'win',device:'Windows'}]);assert.deepEqual(out,[]);const strong=infer([{...a(540),deviceId:'mac',device:'Mac'},{...a(540),deviceId:'win',device:'Windows'}]);assert.equal(strong.length,1);assert.equal(strong[0].observedMinutes,15);assert.deepEqual(strong[0].devices,['Mac','Windows'])});
test('cross-device contradictory projects are visible but cannot be adopted automatically',()=>{const out=infer([{...a(540),deviceId:'mac',device:'Mac'},{...a(540,'b'),deviceId:'win',device:'Windows'}]);assert.equal(out.length,1);assert.equal(out[0].confidence,'conflict');assert.equal(out[0].projectId,'');assert.deepEqual(out[0].projectIds,['a','b']);assert.equal(availableSuggestions(out,[{start:540,end:555}]).length,0)});
test('synchronized copies of the same file version cannot invent repeated saves',()=>{const duplicate=[f(541,'a',{relativePath:'报告.docx',stamp:'same',device:'Mac'}),f(550,'a',{relativePath:'报告.docx',stamp:'same',device:'Windows'})];assert.deepEqual(infer([],duplicate),[]);assert.equal(infer([],[...duplicate,f(551,'a',{relativePath:'报告.docx',stamp:'new',device:'Mac'})])[0].confidence,'low')});

test('file dedup normalizes Windows paths and retains both source devices',()=>{const out=dedupeFileChanges([{at:541,projectId:'a',relativePath:'web/app.js',stamp:'v1',device:'Mac'},{at:550,projectId:'a',relativePath:'web\\app.js',stamp:'v1',device:'Windows'}]);assert.equal(out.length,1);assert.equal(out[0].at,541);assert.deepEqual(out[0].devices,['Mac','Windows'])});

test('ordinary file evidence wins over conflicting notes and keeps same-project notes',()=>{
 const note=(at,pid,device)=>f(at,pid,{note:true,path:'总体笔记.md',device});
 const files=[f(541,'b',{device:'电脑'}),f(550,'b',{device:'电脑'}),note(543,'a','手机'),note(548,'a','手机')];
 const [winner]=infer([],files);
 assert.equal(winner.projectId,'b');
 assert.deepEqual(winner.devices,['电脑']);
 assert.equal(infer([a(540,'')],files)[0].projectId,'b');
 assert.equal(infer([],files.slice(2))[0].projectId,'a');
 assert.match(infer([],[files[0],note(548,'b')])[0].reasons[0],/文件和手记/);
 assert.deepEqual(infer([],[files[0],...files.slice(2)]),[]);
 assert.deepEqual(infer([],[...files,f(545,'a')]),[]);
});
test('a conflicting note does not block a short gap backed by a matching ordinary file',()=>{
 const activity=[a(540),a(555,''),a(570)];
 assert.equal(infer(activity,[f(557),f(558,'b',{note:true,path:'总体笔记.md'})]).find(s=>s.start===555)?.projectId,'a');
 assert.equal(infer(activity,[f(557,'b'),f(558,'a',{note:true,path:'总体笔记.md'})]).find(s=>s.start===555),undefined);
});

test('dismissal filters only its project and quarter before merging without changing observations',()=>{
 const slots=infer([a(540),a(555),a(570)]),before=structuredClone(slots),dismissed=[{start:555,end:570,projectId:'a'}];
 assert.deepEqual(availableSuggestions(slots,[],{dismissed}).map(s=>[s.start,s.end]),[[540,555],[570,585]]);
 assert.equal(availableSuggestions(slots,[],{dismissed:[{start:540,end:585,projectId:'b'}]}).length,1);
 assert.deepEqual(slots,before);
 assert.equal(availableSuggestions(slots,[],{dismissed:[]})[0].end,585);
});

test('display retains quiet dismissed traces separately from adjacent active quarters',()=>{
 const slots=infer([a(540),a(555),a(570)]),dismissed=[{start:555,end:570,projectId:'a'}];
 const shown=availableSuggestions(slots,[],{dismissed,includeDismissed:true});assert.deepEqual(shown.map(s=>[s.start,s.end,s.dismissed]),[[540,555,false],[555,570,true],[570,585,false]]);
 assert.equal(availableSuggestions(slots,[],{dismissed}).length,2);
 assert.equal(availableSuggestions(slots,[{start:555,end:570,projectId:'a'}],{dismissed,includeDismissed:true}).length,2);
});
