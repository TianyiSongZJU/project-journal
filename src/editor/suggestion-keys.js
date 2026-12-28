// WebKit's composition guard in ProseMirror ignores the first key after an
// IME commits. A genuine arrow must still move the open menu. Leave Enter
// under that guard until the user has explicitly navigated the choices.
export function suggestionKeys(getMenu,close){
 let navigated;
 return {
  handleKeyDown(view,event){
   const menu=getMenu();
   if(!menu||event.isComposing||view.composing||event.keyCode===229)return false;
   if(event.key==='Escape'){close();event.stopPropagation();return true}
   return menu.key(event.key);
  },
  handleDOMEvents:{
   blur(){navigated=null;close();return false},
   compositionstart(){navigated=null;return false},
   keydown(view,event){
    const menu=getMenu();
    if(!menu||view.composing||event.isComposing||event.keyCode===229)return false;
    const arrow=event.key==='ArrowDown'||event.key==='ArrowUp';
    if(!arrow&&!(navigated===menu&&event.key==='Enter'))return false;
    if(!menu.key(event.key))return false;
    navigated=arrow?menu:null;
    event.preventDefault();
    return true;
   }
  }
 };
}
