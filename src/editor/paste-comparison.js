import {DOMParser,DOMSerializer} from '@milkdown/kit/prose/model';

// Compare the actual document changes, not clipboard HTML wrappers or app styles.
// Build transactions without dispatching: the note, selection and undo stay untouched.
export function pasteHasDifference(view,html,text){
 if(!view||view.isDestroyed)return true;
 const {state}=view,context=state.selection.$from;
 if(context.parent.type.spec.code)return false;
 const doc=view.dom.ownerDocument;
 const rich=doc.createElement('div');
 view.someProp('transformPastedHTML',transform=>{html=transform(html,view)});
 rich.innerHTML=html;
 rich.querySelectorAll('meta,style,script,head,title').forEach(node=>node.remove());
 const plain=doc.createElement('div'),serializer=DOMSerializer.fromSchema(state.schema);
 view.someProp('transformPastedText',transform=>{text=transform(text,true,view)});
 for(const line of text.split(/(?:\r\n?|\n)+/)){
  const paragraph=plain.appendChild(doc.createElement('p'));
  if(line)paragraph.appendChild(serializer.serializeNode(state.schema.text(line,context.marks()),{document:doc}));
 }
 const parser=view.someProp('clipboardParser')||view.someProp('domParser')||DOMParser.fromSchema(state.schema);
 function result(root,isPlain){
  let slice=parser.parseSlice(root,{preserveWhitespace:isPlain,context});
  view.someProp('transformPasted',transform=>{slice=transform(slice,view,isPlain)});
  return state.tr.replaceSelection(slice).doc;
 }
 try{return !result(rich,false).eq(result(plain,true))}catch{return true}
}
