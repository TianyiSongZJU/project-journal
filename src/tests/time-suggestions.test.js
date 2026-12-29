import {bulkEligible} from '../web/minute-suggestions.js';
import {visionReviewParts} from '../web/suggestion-rows.js';
import test from 'node:test';import assert from 'node:assert/strict';import {suggestTimeSlots,availableSuggestions,adoptSuggestion,dedupeFileChanges} from '../web/time-suggestions.js';
const a=(start,pid='a',basis='document',seconds=900)=>({start,end:start+15,seconds,projectId:pid,basis:{[basis]:seconds}}),f=(at,pid='a',extra={})=>({at,projectId:pid,path:'报告.docx',...extra});const infer=(activities=[],files=[],rest={})=>suggestTimeSlots({activities,files,projectIds:['a','b'],...rest});
test('bound document is strong, filename is medium, unclassified app alone stays unknown',()=>{assert.equal(infer([a(540)])[0].confidence,'strong');assert.equal(infer([a(540,'a','filename')])[0].confidence,'medium');assert.deepEqual(infer([a(540,'')]),[])});
test('conflicting projects are not assigned and short incidental foreground use buys no quarter',()=>{assert.deepEqual(infer([a(540,'a','document',600),a(540,'b','document',300)]),[]);assert.deepEqual(infer([a(540,'a','document',60)]),[])});
test('one save, legacy mtimes and batch synchronization cannot generate effort',()=>{assert.deepEqual(infer([],[f(541)]),[]);assert.deepEqual(infer([],[f(541,'a',{bulk:true}),f(550,'a',{bulk:true})]),[]);assert.deepEqual(infer([],[f(541,'a',{legacy:true}),f(550,'a',{legacy:true})]),[])});
test('recurring file changes require foreground activity',()=>{assert.deepEqual(infer([],[f(541),f(550)]),[]);const slots=infer([a(540,'')],[f(535),f(555)]);assert.equal(slots[0].projectId,'a');assert.equal(slots[0].confidence,'low');assert.deepEqual(infer([a(540,'')],[f(541),f(550,'b')]),[])});
test('short gap connects only active same-project anchors and obeys configured interval',()=>{const activity=[a(540),a(555,''),a(570)];const slots=infer(activity);assert.equal(slots.length,3);assert.equal(slots[1].confidence,'low');assert.equal(infer(activity,[],{gapMinutes:5}).length,2);assert.equal(infer([a(540),a(570)]).length,2);assert.equal(infer([a(540),a(555,''),a(570,'b')]).length,2)});
test('manual selections always win and future or hidden quarters are excluded',()=>{const slots=infer([a(540),a(555),a(570)]),blocks=[{start:555,end:570,projectId:'b'}];const out=availableSuggestions(slots,blocks,{start:540,end:1440,nowEnd:585});assert.deepEqual(out.map(x=>[x.start,x.end]),[[540,555],[570,585]]);assert.equal(availableSuggestions(slots,[],{start:540,end:1440,nowEnd:560})[0].end,555);assert.deepEqual(availableSuggestions(slots,[],{start:600,end:1440}),[])});
test('adjacent quarters merge without mutating cached evidence; duplicate observations do not inflate displayed duration',()=>{const slots=infer([a(540),a(540),a(555)]),before=structuredClone(slots),out=availableSuggestions(slots,[]);assert.equal(out.length,1);assert.equal(out[0].end-out[0].start,30);assert.equal(out[0].observedMinutes,30);assert.deepEqual(slots,before)});
test('removed projects never receive suggestions',()=>{assert.deepEqual(infer([a(540,'missing')],[f(541,'missing'),f(550,'missing')]),[])});

test('same project merges across different evidence strengths, retaining all reasons',()=>{const slots=infer([a(540),a(555,''),a(570)]),out=availableSuggestions(slots,[]);assert.equal(out.length,1);assert.equal(out[0].start,540);assert.equal(out[0].end,585);assert.equal(out[0].confidence,'mixed');assert.equal(out[0].reasons.length,2);assert.equal(availableSuggestions(slots,[{start:555,end:570}]).length,2)});
test('each optional attribution rule can be disabled independently',()=>{assert.deepEqual(infer([a(540)],[],{rules:{document:false}}),[]);assert.equal(infer([a(540,'a','filename')],[],{rules:{document:false}}).length,1);assert.deepEqual(infer([a(540,'a','filename')],[],{rules:{filename:false}}),[]);assert.deepEqual(infer([a(540,'a','folder')],[],{rules:{folder:false}}),[]);assert.deepEqual(infer([a(540,'')],[f(541),f(550)],{rules:{files:false}}),[]);assert.equal(infer([a(540),a(555,''),a(570)],[],{rules:{gap:false}}).length,2);assert.equal(infer([a(540,'')],[f(541,'a',{bulk:true}),f(550,'a',{bulk:true})],{rules:{ignoreBulk:false}}).length,1)});
test('disabling a basis does not claim its seconds as another rule',()=>{const activity={...a(540),basis:{document:600,filename:300}};assert.deepEqual(infer([activity],[],{rules:{document:false}}),[])});

test('adoption connects both touching sides, preserves unrelated projects and does not mutate saved blocks',()=>{const blocks=[{id:'left',start:540,end:555,projectId:'a'},{id:'right',start:570,end:585,projectId:'a'},{id:'other',start:585,end:600,projectId:'b'},{id:'gap',start:615,end:630,projectId:'a'}],before=structuredClone(blocks);const result=adoptSuggestion(blocks,{id:'new',start:555,end:570,projectId:'a'});assert.equal(result.blocks.length,3);assert.deepEqual([result.block.start,result.block.end],[540,585]);assert.ok(['left','right'].includes(result.block.id));assert.deepEqual(blocks,before)});

test('same project across devices uses max duration, not summed evidence',()=>{const out=infer([{...a(540,'a','document',180),deviceId:'mac',device:'Mac'},{...a(540,'a','document',180),deviceId:'win',device:'Windows'}]);assert.deepEqual(out,[]);const strong=infer([{...a(540),deviceId:'mac',device:'Mac'},{...a(540),deviceId:'win',device:'Windows'}]);assert.equal(strong.length,1);assert.equal(strong[0].observedMinutes,15);assert.deepEqual(strong[0].devices,['Mac','Windows'])});
test('cross-device contradictory projects are visible but cannot be adopted automatically',()=>{const out=infer([{...a(540),deviceId:'mac',device:'Mac'},{...a(540,'b'),deviceId:'win',device:'Windows'}]);assert.equal(out.length,1);assert.equal(out[0].confidence,'conflict');assert.equal(out[0].projectId,'');assert.deepEqual(out[0].projectIds,['a','b']);assert.equal(availableSuggestions(out,[{start:540,end:555}]).length,0)});
test('synchronized copies of the same file version cannot invent repeated saves',()=>{const duplicate=[f(541,'a',{relativePath:'报告.docx',stamp:'same',device:'Mac'}),f(550,'a',{relativePath:'报告.docx',stamp:'same',device:'Windows'})];assert.deepEqual(infer([a(540,'')],duplicate),[]);assert.equal(infer([a(540,'')],[...duplicate,f(551,'a',{relativePath:'报告.docx',stamp:'new',device:'Mac'})])[0].confidence,'low')});

test('file dedup normalizes Windows paths and retains both source devices',()=>{const out=dedupeFileChanges([{at:541,projectId:'a',relativePath:'web/app.js',stamp:'v1',device:'Mac'},{at:550,projectId:'a',relativePath:'web\\app.js',stamp:'v1',device:'Windows'}]);assert.equal(out.length,1);assert.equal(out[0].at,541);assert.deepEqual(out[0].devices,['Mac','Windows'])});

test('ordinary file evidence wins over conflicting notes and keeps same-project notes',()=>{
 const note=(at,pid,device)=>f(at,pid,{note:true,path:'总体笔记.md',device});
 const files=[f(541,'b',{device:'电脑'}),f(550,'b',{device:'电脑'}),note(543,'a','手机'),note(548,'a','手机')];
 const [winner]=infer([a(540,'')],files);
 assert.equal(winner.projectId,'b');
 assert.deepEqual(winner.devices,['本机','电脑']);
 assert.equal(infer([a(540,'')],files)[0].projectId,'b');
 assert.equal(infer([a(540,'')],files.slice(2))[0].projectId,'a');
 assert.match(infer([a(540,'')],[files[0],note(548,'b')])[0].reasons[0],/文件和手记/);
 assert.deepEqual(infer([a(540,'')],[files[0],...files.slice(2)]),[]);
 assert.deepEqual(infer([a(540,'')],[...files,f(545,'a')]),[]);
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

test('vision strength uses all active seconds in the quarter and requires five minutes',()=>{
 const visible=seconds=>infer([{...a(540,'a','vision',600),basis:{vision:seconds}}]);
 assert.deepEqual(visible(359),[]);
 assert.equal(visible(360)[0].confidence,'medium');
 assert.equal(visible(479)[0].confidence,'medium');
 assert.equal(visible(480)[0].confidence,'strong');
 assert.deepEqual(infer([a(540,'a','vision',299)]),[]);
 assert.deepEqual(infer([a(540,'a','vision',600),a(540,'b','vision',300)]),[]);
});

const hit=(project,count=2,first=20,last=count>1?200:first)=>({project,count,first,last});
const fine=(parts,extra={})=>({...a(540,''),basis:{},visionClues:parts,...extra});
const ranges=slots=>slots.map(s=>[s.start,s.end,s.projectId]);
test('five-minute evidence across apps and quarter boundaries merges without expanding into empty cells',()=>{
 const xs=[fine([{}, {},hit('a',1)],{app:'Editor',seconds:300}),fine([hit('a',1)],{app:'Viewer',start:555,end:570,seconds:300})];
 assert.deepEqual(ranges(availableSuggestions(infer(xs),[])),[[550,560,'a']]);
 const split=[fine([hit('a',1)],{id:'1',seconds:150}),fine([hit('a',1,150)],{id:'2',seconds:150})];
 assert.deepEqual(ranges(infer(split)),[[540,545,'a']]);
 assert.deepEqual(infer([split[0],split[0]]),[]);
 assert.deepEqual(infer([split[0],{...split[1],deviceId:'second'}]),[]);
 assert.deepEqual(infer(xs,[],{rules:{vision:false}}),[]);
});
test('isolated, idle, and burst matches never fill a quarter even with legacy attribution',()=>{
 for(const p of [hit('a',1),hit('a',2,1,20)]){
  assert.deepEqual(infer([fine([p],{...a(540,'a','vision')})]),[]);
 }
 assert.deepEqual(infer([fine([hit('a')],{seconds:90})]),[]);
 assert.deepEqual(infer([fine([hit('a',1,290),hit('a',1,10)])]),[]);
 assert.deepEqual(ranges(infer([fine([{},hit('a',1)])],[f(546)])),[[545,550,'a']]);
 assert.deepEqual(infer([fine([{},hit('a',1)])],[f(546)],{rules:{files:false}}),[]);
 assert.deepEqual(ranges(infer([a(540,'')],[f(546),f(549)])),[[545,550,'a']]);
});
test('a weak switch cannot borrow time from a different project',()=>{
 const xs=middle=>[fine([hit('a'),middle,hit('a')])],one=xs(hit('b',1));
 const suggested=(x,files=[],opts={})=>availableSuggestions(infer(x,files,opts),[]);
 const merged=suggested(one);
 assert.deepEqual(ranges(merged),[[540,545,'a'],[550,555,'a']]);
 const separate=[[540,545,'a'],[545,550,'b'],[550,555,'a']];
 assert.deepEqual(ranges(suggested(xs(hit('b')))),separate);
 assert.deepEqual(ranges(suggested(one,[f(547,'b')])),separate);
 const two=[[540,545,'a'],[550,555,'a']];
 assert.deepEqual(ranges(suggested(xs({}))),two);
 assert.deepEqual(ranges(suggested(one,[],{rules:{gap:false}})),two);
 assert.deepEqual(ranges(availableSuggestions(infer(one),[{start:545,end:550}])),two);
 assert.deepEqual(ranges(availableSuggestions(infer([a(540)]),[],{dismissed:[{start:545,end:550,projectId:'a'}]})),two);
 assert.deepEqual(ranges(availableSuggestions(infer(one),[{start:550,end:555,projectId:'b'}])),[[540,545,'a']]);
 assert.deepEqual(ranges(availableSuggestions(infer(one),[],{nowEnd:550})),[[540,545,'a']]);
 assert.deepEqual(ranges(availableSuggestions(infer(one),[],{nowEnd:545})),[[540,545,'a']]);
});
test('conflicts are localized and cannot be adopted, including multiple devices',()=>{
 for(const xs of [[fine([hit('a'),{conflict:true,count:2}])],[fine([hit('a'),hit('a')]),fine([{},hit('b')],{deviceId:'other'})]]){
  const out=infer(xs);
  assert.deepEqual(ranges(out),[[540,545,'a'],[545,550,'']]);
  assert.equal(out[1].confidence,'conflict');
 }
});

test('combines fine project segments around a shared anchor without allocating idle gaps',()=>{
 const segments=[
  {start:0,end:2,projectId:'a',confidence:'medium',observedMinutes:2,reasons:[]},
  {start:4,end:8,projectId:'b',confidence:'low',observedMinutes:4,reasons:[]},
  {start:10,end:15,projectId:'a',confidence:'strong',observedMinutes:5,reasons:[]}
 ];
 const [group]=availableSuggestions(segments,[],{group:true,gapMinutes:15});
 assert.equal(group.group,true);assert.equal(group.projectId,'a');assert.deepEqual(group.otherProjectIds,['b']);
 assert.deepEqual(group.segments.map(s=>[s.start,s.end,s.projectId]),[[0,2,'a'],[4,8,'b'],[10,15,'a']]);
 assert.equal(group.end-group.start,15);assert.equal(group.observedMinutes,11);
 const adopted=adoptSuggestion([],group);assert.deepEqual(adopted.blocks.map(s=>[s.start,s.end,s.projectId]),[[0,2,'a'],[4,8,'b'],[10,15,'a']]);
});
test('every quarter shows its highest project and long spans merge only across equal winners',()=>{
 const base=[{start:0,end:5,projectId:'a',reasons:[]},{start:8,end:12,projectId:'b',reasons:[]},{start:16,end:20,projectId:'c',reasons:[]}];
 const first=availableSuggestions(base,[],{group:true,gapMinutes:15});assert.deepEqual(first.map(s=>[s.start,s.end,s.projectId]),[[0,15,'a'],[15,30,'c']]);
 const repeated=[...base,{start:40,end:45,projectId:'a',reasons:[]}];
 assert.deepEqual(availableSuggestions(repeated,[],{group:true,gapMinutes:15}).map(s=>[s.start,s.end,s.projectId]),[[0,15,'a'],[15,30,'c'],[30,45,'a']]);
});
test('adjacent quarter windows with the same winner merge while retaining fine segments',()=>{
 const slots=[
  {start:0,end:5,projectId:'a',confidence:'medium',reasons:[]},
  {start:5,end:10,projectId:'b',confidence:'low',reasons:[]},
  {start:10,end:15,projectId:'a',confidence:'strong',reasons:[]},
  {start:15,end:20,projectId:'a',confidence:'strong',reasons:[]},
  {start:20,end:25,projectId:'b',confidence:'low',reasons:[]},
  {start:25,end:30,projectId:'a',confidence:'strong',reasons:[]}
 ];
 const out=availableSuggestions(slots,[],{group:true,gapMinutes:15});
 assert.equal(out.filter(s=>s.group).length,1);
 assert.deepEqual(out.filter(s=>s.group).map(s=>[s.start,s.end]),[[0,30]]);
 assert.equal(out[0].segments.length,6);
});
test('single-project fine segments use a quarter-hour display frame but adopt exact segments',()=>{
 const slots=[
  {start:0,end:2,projectId:'a',confidence:'medium',reasons:[],observedMinutes:2},
  {start:4,end:8,projectId:'a',confidence:'strong',reasons:[],observedMinutes:4},
  {start:10,end:15,projectId:'a',confidence:'strong',reasons:[],observedMinutes:5}
 ];
 const [suggestion]=availableSuggestions(slots,[],{group:true});
 assert.equal(suggestion.displayBucket,true);
 assert.deepEqual([suggestion.start,suggestion.end],[0,15]);
 assert.deepEqual([suggestion.displayStart,suggestion.displayEnd],[0,15]);
 assert.deepEqual(suggestion.segments.map(s=>[s.start,s.end]),[[0,2],[4,8],[10,15]]);
 const adopted=adoptSuggestion([],suggestion);
 assert.deepEqual(adopted.blocks.map(s=>[s.start,s.end,s.projectId]),[[0,2,'a'],[4,8,'a'],[10,15,'a']]);
 assert.equal(adopted.blocks.reduce((n,s)=>n+s.end-s.start,0),11);
});
test('strength is specific to each five-minute segment, including conflicting file clues',()=>{
 const activity=fine([hit('a'),hit('b')]);
 assert.deepEqual(infer([activity],[f(546,'a')]).map(x=>x.confidence),['medium','low']);
 assert.equal(infer([activity],[f(541,'a')])[0].confidence,'strong');
 assert.equal(infer([fine([hit('a'),hit('a')])])[0].confidence,'strong');
});

test('52 observed minutes cannot create 85 minutes of allocations or be consumed twice',()=>{
 const seconds=[600,600,600,600,420,300];
 const xs=seconds.map((seconds,i)=>fine([hit('a'),hit('a'),i===5?{}:hit('a')],{start:1140+15*i,end:1155+15*i,seconds}));
 assert.equal(xs.reduce((n,x)=>n+x.seconds,0),52*60);
 const slots=infer(xs),suggested=availableSuggestions(slots,[],{group:true});
 const minutes=items=>items.reduce((n,x)=>n+x.end-x.start,0);
 assert.equal(minutes(availableSuggestions(slots,[])),50);
 assert.equal(suggested.length,1);
 assert.deepEqual([suggested[0].start,suggested[0].end],[1140,1230]);
 assert.equal(suggested[0].observedMinutes,50);
 const {blocks}=adoptSuggestion([],suggested[0]);
 assert.equal(minutes(blocks),50);
 assert.deepEqual(availableSuggestions(slots,blocks),[]);
 const shifted={projectId:'a',start:1150,end:1155};
 assert.equal(minutes(availableSuggestions(slots,[shifted,shifted])),45);
});
test('quarter limits use project-specific seconds, never another app or a second device',()=>{
 const xs=[fine([hit('a'),hit('a'),hit('a')],{seconds:420}),a(540,'','document',480)];
 assert.deepEqual(ranges(infer(xs)),[[540,545,'a']]);
 assert.deepEqual(ranges(infer([fine([hit('a'),hit('a'),hit('a')],{seconds:899})])),[[540,545,'a'],[545,550,'a']]);
 const short=infer([fine([hit('a'),hit('b')],{seconds:540})]);
 assert.deepEqual(ranges(short),[[540,544,'a'],[545,549,'b']]);
 assert(short.every(s=>s.estimated&&s.confidence==='medium'));
 assert.deepEqual(infer([fine([hit('a')],{seconds:299})]),[]);
 assert.deepEqual(ranges(infer([{...a(540),basis:{document:599}}])),[[540,545,'a']]);
 assert.deepEqual(infer([a(540,'','document',299)],[f(541),f(550)]),[]);
 assert.deepEqual(ranges(infer([{start:550,end:555,projectId:'a'}])),[[550,555,'a']]);
 assert.deepEqual(infer([{start:550,end:554,projectId:'a'},{start:550,end:554,projectId:'a'}]),[]);
});

test('use the most frequent project per mixed cell, without counting duplicate evidence or idle minutes',()=>{
 const chat=fine([{project:'a',count:4},{project:'a',count:1},{count:4,conflict:true}],{app:'ChatGPT',id:'chat',seconds:408});
 const slides=fine([{},{project:'b',count:4},{project:'b',count:4}],{app:'Slides',id:'slides',seconds:175});
 const visionDetails=new Map();
 const slots=infer([chat,slides,chat,a(540,'','document',263)],[],{visionDetails,projectLabel:id=>'项目'+id});
 const blocks=[{projectId:'a',start:540,end:545}];
 const pending=availableSuggestions(slots,blocks);
 assert.deepEqual(ranges(pending),[[545,550,'b']]);
 assert.equal(pending[0].confidence,'medium');
 assert.match(pending[0].reasons.join(' '),/ChatGPT.*项目a 1 次.*Slides.*项目b 4 次.*次数最多/);
 const reviews=visionReviewParts(visionDetails,[...blocks,...pending],540,555);
 assert.deepEqual(ranges(reviews),[[550,555,'b']]);
 assert.equal(reviews[0].active,846);
 assert.match(visionDetails.get(550).reasons.join(' '),/4 次分属多个项目，单项最多 3 次/);
 assert.deepEqual(visionReviewParts(visionDetails,[...blocks,...pending],540,550),[]);
 assert.deepEqual(availableSuggestions(slots,[...blocks,...pending]),[]);
});
test('mixed minute counts are resolved by frequency, not minute count or input order',()=>{
 const sample=(n,m)=>fine([{count:n+m,conflict:true,minutes:[{at:0,project:'a',count:1},{at:2,project:'a',count:n-1},{at:4,project:'b',count:m}]}]);
 for(const [n,m,id] of [[2,3,'b'],[3,2,'a'],[2,2,'']]){
  const [s]=infer([sample(n,m)]);
  assert.equal(s.projectId,id);
  assert.equal(s.confidence,id?'medium':'conflict');
 }
 const old=fine([{count:4,conflict:true}]);
 assert.equal(infer([old,fine([{project:'a',count:3}])])[0].projectId,'');
 assert.equal(infer([old,fine([{project:'a',count:4}])])[0].projectId,'a');
 assert.equal(infer([fine([{project:'a',count:5}]),fine([{project:'b',count:2}],{deviceId:'other'})])[0].projectId,'');
 assert.deepEqual(infer([sample(3,2)],[],{rules:{vision:false}}),[]);
});

const quarter=(start,seconds=899,id='a',extra={})=>fine([hit(id),hit(id),hit(id)],{start,end:start+15,seconds,...extra});
const total=rows=>rows.reduce((n,row)=>n+row.end-row.start,0);

test('carry only supported seconds forward and keep five-minute positions stable on adoption',()=>{
 const activities=[quarter(540),quarter(555),quarter(570)];
 const slots=infer(activities);
 assert.deepEqual([540,555,570].map(start=>total(slots.filter(s=>s.start>=start&&s.end<=start+15))),[10,15,15]);
 assert.equal(total(slots),Math.floor(3*899/300)*5);
 assert.equal(slots.filter(s=>s.continuityBasis).length,2);
 for(const s of slots.filter(s=>s.continuityBasis)){
  assert.equal(s.confidence,'medium');
  assert.match(s.reasons.join(' '),/跨刻钟/);
 }
 const manual={projectId:'a',start:540,end:555};
 const groups=availableSuggestions(slots,[manual,manual],{group:true});
 assert.equal(total(groups.flatMap(s=>s.segments)),25);
 const {blocks}=adoptSuggestion([manual],groups[0]);
 assert.equal(total(blocks),40);
 assert.deepEqual(availableSuggestions(infer(activities,[],{blocks}),blocks),[]);
 assert.ok(blocks.every(b=>!b.run&&!b.continuityBasis&&!b.reasons));
});

test('interruptions, different devices, manual work, dismissals and the current quarter stop carry',()=>{
 const pair=[quarter(540),quarter(555)];
 for(const options of [{rules:{gap:false}},{gapMinutes:4},{nowEnd:565},
  {blocks:[{start:550,end:555,projectId:'b'}]},{dismissed:[{start:550,end:555,projectId:'a'}]}]){
  const slots=infer(pair,[],options);
  assert.equal(total(slots),20);
  assert.ok(!slots.some(s=>s.run));
  assert.ok(availableSuggestions(slots,options.blocks||[],options).every(s=>s.end<=(options.nowEnd||1440)));
 }
 for(const next of [quarter(570),quarter(555,899,'b'),quarter(555,899,'a',{deviceId:'other'}),
  quarter(555,899,'a',{visionClues:[hit('a'),{},hit('a')]}),
  quarter(555,899,'a',{visionClues:[hit('a'),{count:2,conflict:true},hit('a')]}),quarter(555,599)]){
  const slots=infer([pair[0],next]);
  assert.ok(!slots.some(s=>s.run||s.continuityBasis));
 }
 assert.equal(total(infer(pair,[f(553,'b')])),20);
});

test('repeated ordinary saves corroborate only the uniquely named app on the active device',()=>{
 const active=quarter(540,450,'a',{deviceId:'mac'}),tool={...a(540,'','document',200),app:'Editor',deviceId:'mac'};
 const chat={...tool,app:'Chat',seconds:250},projectNames={a:'editor',b:'Other'};
 const file=(at,opts={})=>f(at,'a',{deviceId:'mac',...opts}),edits=[file(541),file(547)];
 const suggest=(files=edits,opts={},xs=[active,tool,chat])=>infer(xs,files,{projectNames,...opts});
 const slots=suggest();
 assert.equal(total(slots),10);
 assert.equal(slots[1].confidence,'medium');
 assert.match(slots[1].continuityBasis.join(' '),/同名应用/);
 assert.equal(total(suggest(edits,{},[active,chat])),5);
 assert.equal(total(suggest(edits,{},[active,{...tool,seconds:450}])),10);
 for(const opts of [{projectNames:{}},{projectNames:{a:'Editor',b:'EDITOR'}},{projectNames:{a:'Edit'}},
  {rules:{files:false}},{rules:{gap:false}},{gapMinutes:5}]){
  assert.equal(total(suggest(edits,opts)),5);
 }
 for(const other of [{deviceId:'win'},{note:true},{bulk:true},{legacy:true}]){
  assert.equal(total(suggest([file(541),file(547,other)])),5);
 }
 for(const files of [[file(541)],[file(541),file(543)],[file(541),file(557)],
  [file(541,{stamp:'one'}),file(547,{stamp:'one'})],[...edits,f(548,'b')]]){
  assert.equal(total(suggest(files)),5);
 }
 assert.equal(total(suggest(edits,{},[quarter(525,900),active,tool,chat])),25);
});

test('seven quarters with a switch preserve gaps and never charge unrecognized tools',()=>{
 const activities=[],files=[];
 // Aggregated counters only. The second quarter contains an isolated switch.
 for(const [i,[screen,tool,other,minor]] of [
  [538,162,104,55],[450,152,273,0],[516,89,209,58],[388,383,96,0],
  [463,206,102,89],[517,125,225,0],[597,216,63,0]
 ].entries()){
  const t=540+i*15;
  activities.push(quarter(t,screen,'a',i===1?{visionClues:[hit('b',1),hit('a'),hit('a')]}:{}),
   {...a(t,'','document',tool),app:'Workbench'},{...a(t,'','document',other),app:'Other'});
  if(minor)activities.push(quarter(t,minor,'b',{visionClues:i===4?[hit('b',1),{},{}]:[{},{},hit('b',1)]}));
  if(i!==0&&i!==2)files.push(f(t+1));
  files.push(f(t+12));
 }
 const opts={projectNames:{a:'Workbench'},gapMinutes:60};
 const slots=infer(activities,files,opts);
 assert.equal(total(slots),73);
 assert.deepEqual(slots.filter(s=>s.estimated).map(s=>[s.start,s.end]),[[550,554],[580,584]]);
 assert.equal(total(infer(activities,files,{...opts,rules:{gap:false}}).filter(s=>s.start>=570)),33);
 assert.equal(total(slots.filter(s=>s.start>=570)),54);
 assert.ok(slots.every(s=>s.projectId==='a'&&s.start!==555));
 assert.equal(total(availableSuggestions(slots,[],{group:true}).flatMap(s=>s.segments)),73);
});

test('legacy majority assigns spare whole minutes once and never borrows unrelated activity',()=>{
 const chat=quarter(540,538,'a',{app:'ChatGPT',visionClues:[hit('a',6),hit('a',3),hit('a',3)]});
 const code=quarter(540,55,'b',{app:'Code',visionClues:[{},{},hit('b',1)]});
 const data=[chat,code,{...a(540,'','document',266),app:'Other'}];
 const blocks=[{start:540,end:545,projectId:'a'}],visionDetails=new Map();
 const slots=infer(data,[],{blocks,visionDetails});
 assert.deepEqual(ranges(slots),[[540,545,'a'],[550,554,'a']]);
 assert.deepEqual(visionDetails.get(550).observations.map(o=>[o.app,o.id,o.count]),[['ChatGPT','a',3],['Code','b',1]]);
 const [p]=availableSuggestions(slots,blocks);
 assert.deepEqual([p.estimateSeconds,p.estimated,p.confidence,p.observedMinutes],[593,true,'medium',4]);
 assert.equal(bulkEligible(p),true);
 assert.equal(bulkEligible(p,{batchMedium:false}),false);
 assert.deepEqual(availableSuggestions(slots,[...blocks,p]),[]);
 assert.deepEqual(availableSuggestions(slots,blocks,{dismissed:[p]}),[]);
 assert.deepEqual(availableSuggestions(slots,[...blocks,{...p,projectId:'b'}]),[]);
 assert.deepEqual(visionReviewParts(visionDetails,[...blocks,p],540,555),[]);
 assert.equal(infer(data,[],{rules:{majority:false}}).some(s=>s.estimated),false);
 assert.equal(infer([chat,{...code,deviceId:'other'}]).some(s=>s.estimated),false);
 const next=quarter(555,600,'a');
 assert.equal(total(infer([...data,next])),19);
});

test('a short closed legacy majority is capped at whole observed minutes',()=>{
 const sources=[fine([hit('a',3)],{seconds:201}),fine([hit('b',1)],{seconds:35})];
 assert.deepEqual(ranges(infer(sources)),[[540,543,'a']]);
 assert.deepEqual(infer(sources,[],{nowEnd:543}),[]);
 assert.deepEqual(infer(sources.map(x=>({...x,seconds:25}))),[]);
});
