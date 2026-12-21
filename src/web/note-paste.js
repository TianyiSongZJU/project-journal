let cancelActivePaste;

export function cancelNotePaste() {
 if (!cancelActivePaste) return false;
 cancelActivePaste();
 return true;
}

function textFromHTML(html) {
 if (!html) return '';

 // Some apps supply rich text and an image without a plain-text flavor.
 const fragment = document.createElement('template');
 fragment.innerHTML = html;
 fragment.content.querySelectorAll('style,script,head,title').forEach(node => node.remove());
 for (const node of fragment.content.querySelectorAll('br,p,div,li,tr,h1,h2,h3,h4,h5,h6')) {
  node.after(document.createTextNode('\n'));
 }
 return fragment.content.textContent.trim();
}

export function mountNotePaste(wrap, {isEditorTarget, sourceMode, richDiffers, focusEditor, pasteText, pasteHTML, upload}) {
 const menu = document.createElement('div');
 menu.className = 'note-paste-menu';
 menu.setAttribute('role', 'group');
 menu.setAttribute('aria-label', '选择粘贴格式');
 menu.hidden = true;
 wrap.append(menu);

 function dismiss() {
  menu.hidden = true;
  menu.replaceChildren();
  document.removeEventListener('pointerdown', outside, true);
  if (cancelActivePaste === cancel) cancelActivePaste = undefined;
 }

 function outside(event) {
  if (!menu.contains(event.target)) dismiss();
 }

 function cancel() {
  focusEditor();
  dismiss();
 }

 wrap.addEventListener('paste', event => {
  const clipboard = event.clipboardData;
  if (!clipboard || !isEditorTarget(event.target)) return;

  const files = Array.from(clipboard.files || []).filter(file => file.type.startsWith('image/'));
  if (!files.length) {
   for (const item of clipboard.items || []) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
     const file = item.getAsFile();
     if (file) files.push(file);
    }
   }
  }
  const html = clipboard.getData('text/html');
  const plain = clipboard.getData('text/plain');
  const text = plain || textFromHTML(html);
  dismiss();
  const choices = [];
  if (text) choices.push(['纯文本', () => pasteText(text)]);
  if (html && text && !sourceMode() && (!richDiffers || richDiffers(html,text))) choices.push(['保留格式', () => pasteHTML(html)]);
  if (files.length) choices.push(['图片', () => upload(files)]);
  if (!choices.length || choices.length === 1 && !files.length && plain) return;

  event.preventDefault();
  event.stopPropagation();
  if (choices.length === 1) {
   choices[0][1]();
   return;
  }
  cancelNotePaste();
  for (const [label, apply] of choices) {
   const button = document.createElement('button');
   button.type = 'button';
   button.textContent = label;
   button.onclick = () => { apply(); dismiss(); };
   menu.append(button);
  }
  const selection=document.getSelection();
  const range=selection?.rangeCount?selection.getRangeAt(0):null;
  const anchor=range&&wrap.contains(range.startContainer)?range.getClientRects()[0]||range.getBoundingClientRect():null;
  const caret=wrap.querySelector('.journal-note-caret:not([hidden])');
  const rect=anchor?.height?anchor:caret?.getBoundingClientRect()||event.target.getBoundingClientRect();
  menu.hidden=false;
  const outer=wrap.getBoundingClientRect(),bounds=menu.getBoundingClientRect(),viewport=window.visualViewport;
  const leftEdge=(viewport?.offsetLeft||0)+8,rightEdge=leftEdge+(viewport?.width||innerWidth)-16;
  const topEdge=(viewport?.offsetTop||0)+8,bottomEdge=topEdge+(viewport?.height||innerHeight)-16;
  const left=Math.max(leftEdge,Math.min(rightEdge-bounds.width,rect.left));
  let top=rect.bottom+6;if(top+bounds.height>bottomEdge)top=rect.top-bounds.height-6;
  menu.style.left=left-outer.left-wrap.clientLeft+wrap.scrollLeft+'px';
  menu.style.right='auto';
  menu.style.top=Math.max(topEdge,Math.min(bottomEdge-bounds.height,top))-outer.top-wrap.clientTop+wrap.scrollTop+'px';
  document.addEventListener('pointerdown', outside, true);
  cancelActivePaste = cancel;
  menu.firstElementChild.focus({preventScroll:true});
 }, true);

 return dismiss;
}
