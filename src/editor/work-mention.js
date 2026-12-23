import {$node,$remark} from '@milkdown/kit/utils';
import {Plugin} from '@milkdown/kit/prose/state';

// A local fragment keeps the Markdown portable without embedding private paths.
const reference=/^#journal-work\/([\w-]+)\/([\w-]+)$/;
export const mentionMarkdown=$remark('journal-work-links',()=>()=>tree=>{
 function visit(node){
  if(node.type==='link'&&node.children?.length===1&&node.children[0].value==='@'){
   const match=reference.exec(node.url);
   if(match){node.type='work_mention';node.pid=match[1];node.id=match[2];return}
  }
  node.children?.forEach(visit);
 }
 visit(tree);
});
export const mentionNode=$node('work_mention',()=>({
 inline:true,group:'inline',atom:true,selectable:true,
 attrs:{pid:{},id:{}},
 parseDOM:[{tag:'span[data-work-ref]',getAttrs:el=>{
  const match=reference.exec(el.dataset.workRef);
  return match?{pid:match[1],id:match[2]}:false;
 }}],
 toDOM:({attrs})=>['span',{'data-work-ref':fragment(attrs)},'@'],
 parseMarkdown:{match:n=>n.type==='work_mention',runner:(state,n,type)=>state.addNode(type,{pid:n.pid,id:n.id})},
 toMarkdown:{match:n=>n.type.name==='work_mention',runner:(state,n)=>state.addNode('link',[{type:'text',value:'@'}],undefined,{url:fragment(n.attrs)})}
}));
export function fragment({pid,id}){return '#journal-work/'+pid+'/'+id}

export function mentionPlugin(input,service){
 let picker,start;
 function close(){picker?.destroy();picker=null}
 function update(view,prev){
  const {selection,doc}=view.state,{$from,empty}=selection;
  if(!view.hasFocus()||!empty||$from.parent.type.spec.code||$from.marks().some(m=>m.type.spec.code||m.type.name==='link'))return close();
  const before=$from.parent.textBetween(Math.max(0,$from.parentOffset-66),$from.parentOffset,'','\ufffc');
  const match=before.match(/(?:^|[^a-zA-Z0-9_.@])[@＠]([^@＠\s\ufffc]{0,64})$/u);
  if(!match)return close();
  const from=$from.pos-match[1].length-1;
  if(picker&&start!==from)close();
  if(!picker){
   if(doc.eq(prev.doc)||match[1])return;
   start=from;
   picker=service.picker(input,view.dom,attrs=>{
    const {state}=view;
    if(!picker||view.isDestroyed)return;
    close();
    view.dispatch(state.tr.replaceWith(start,state.selection.from,state.schema.nodes.work_mention.create(attrs)).scrollIntoView());
    view.focus();
   });
  }
  picker.update(match[1],()=>view.coordsAtPos(view.state.selection.from));
 }
 return new Plugin({
  view:()=>({update,destroy:close}),
  props:{
   handleKeyDown(view,event){
    if(!picker||event.isComposing||view.composing)return false;
    if(event.key==='Escape'){close();event.stopPropagation();return true}
    return picker.key(event.key);
   },
   handleDOMEvents:{blur(){close();return false}}
  }
 });
}
