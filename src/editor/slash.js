import {suggestionKeys} from './suggestion-keys.js';
import {Plugin} from '@milkdown/kit/prose/state';

// Start only on a new slash, never on loading a note, moving the caret or
// pasting an existing path. Query text stays in the document until chosen.
export function slashPlugin(input,service){
 let menu,start;
 function close(){menu?.destroy();menu=null}
 function update(view,prev){
  const {selection,doc,schema}=view.state,{$from,empty}=selection;
  if(!view.hasFocus()||!empty||!['heading','paragraph'].includes($from.parent.type.name)||
     $from.marks().some(m=>m.type.spec.code||m.type.name==='link'))return close();
  const before=$from.parent.textBetween(Math.max(0,$from.parentOffset-72),$from.parentOffset,'','\ufffc');
  const match=before.match(/(?:^|[\s，。：；、！？（]|\p{Script=Han})[\/／]([^\s\/／@＠\\\ufffc]{0,64})$/u);
  if(!match)return close();
  const query=match[1],from=$from.pos-query.length-1;
  if(menu&&start!==from)close();
  if(!menu){
   if(query||doc.eq(prev.doc))return;
   start=from;
   const parent=$from.node(-1),index=$from.index(-1);
   const canSet=type=>parent.canReplaceWith(index,index+1,schema.nodes[type]);
   menu=service.slash(input,view.dom,{
    heading:canSet('heading'),paragraph:canSet('paragraph'),
    code:canSet('code_block')&&$from.parent.childCount===1&&$from.parent.firstChild.isText&&!$from.parent.firstChild.marks.length,
    table:$from.depth===1,
   },choice=>{
    if(!menu||view.isDestroyed||view.composing)return;
    const {state}=view,end=state.selection.from;
    if(choice.reset){
     if(end!==start+1)view.dispatch(state.tr.delete(start+1,end));
     return;
    }
    close();
    const tr=state.tr;
    if(choice.link){
     const mark=schema.marks.link.create({href:choice.link});
     tr.replaceWith(start,end,schema.text(choice.label,[mark])).removeStoredMark(schema.marks.link);
    }else if(choice.id==='work')tr.insertText('@',start,end);
    else{
     tr.delete(start,end);
     if(choice.id==='heading')tr.setBlockType(start,start,schema.nodes.heading,{level:choice.level});
     if(choice.id==='paragraph'||choice.id==='code')tr.setBlockType(start,start,schema.nodes[choice.id==='code'?'code_block':'paragraph']);
    }
    view.dispatch(tr.scrollIntoView());
    view.focus();
    choice.after?.();
   });
  }
  if(!menu.update(query,()=>view.coordsAtPos(view.state.selection.from))&&!view.composing)close();
 }
 return new Plugin({
  view:()=>({update,destroy:close}),
  props:suggestionKeys(()=>menu,close)
 });
}
