import {blockquoteSchema} from '@milkdown/kit/preset/commonmark';
import {$inputRule,$remark} from '@milkdown/kit/utils';
import {wrappingInputRule} from '@milkdown/kit/prose/inputrules';

// Keep the portable, typed quote marker in Markdown, with an independent visual role.
export const quotationInput=$inputRule(ctx=>wrappingInputRule(/^\s*"[ \t]$/,blockquoteSchema.type(ctx),{quotation:true}));
export const quotationMarkdown=$remark('journal-quotation',()=>function(){
 const parse=this.parser;
 this.parser=(source,file)=>{
  const original=parse(source,file),protectedLines=new Set();
  const protect=node=>{if(['code','html'].includes(node.type)&&node.position)for(let i=node.position.start.line;i<=node.position.end.line;i++)protectedLines.add(i);else node.children?.forEach(protect)};
  protect(original);
  const lines=source.split('\n'),rewritten=lines.map((line,i)=>protectedLines.has(i+1)?line:line.replace(/^( {0,3})"(?=[ \t]|$)/,'$1>')).join('\n');
  const tree=rewritten===source?original:parse(rewritten,file);
  const mark=node=>{if(node.type==='blockquote'&&/^ {0,3}"(?:[ \t]|$)/.test(lines[node.position?.start.line-1]||''))node.data={...node.data,journalQuotation:true};node.children?.forEach(mark)};
  mark(tree);return tree;
 };
 const data=this.data();
 (data.toMarkdownExtensions??=[]).push({handlers:{blockquote(node,parent,state,info){
  const marker=node.data?.journalQuotation?'"':'>';
  const exit=state.enter('blockquote'),tracker=state.createTracker(info);tracker.move(marker+' ');tracker.shift(2);
  const value=state.indentLines(state.containerFlow(node,tracker.current()),(line,index,blank)=>marker+(blank?'':' ')+line);
  exit();return value;
 }}});
});
export function configureQuotation(ctx){
 ctx.update(blockquoteSchema.key,previous=>context=>{
  const base=previous(context);
  return {...base,attrs:{...base.attrs,quotation:{default:false}},
   parseDOM:[{tag:'blockquote',getAttrs:dom=>({quotation:dom.dataset.journalQuotation==='true'})}],
   toDOM:node=>['blockquote',{...(base.toDOM(node)[1]||{}),...(node.attrs.quotation?{'data-journal-quotation':'true'}:{})},0],
   parseMarkdown:{...base.parseMarkdown,runner:(state,node,type)=>state.openNode(type,{quotation:!!node.data?.journalQuotation}).next(node.children).closeNode()},
   toMarkdown:{...base.toMarkdown,runner:(state,node)=>state.openNode('blockquote',undefined,{data:{journalQuotation:node.attrs.quotation}}).next(node.content).closeNode()}
  };
 });
}
