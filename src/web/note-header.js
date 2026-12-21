import {toolbarIcon} from './toolbar-icons.js';
export function mountNoteHeader(heading,actions,input){
 if(!heading)return null;
 heading.classList.add('markdown-heading','note-header');
 const status=heading.querySelector('.desktop-save-state,[role=status],#note-status,#record-info,#inspector-save-status,#inspector-project-save-status');
 const title=document.createElement('span');title.className='note-header-title';
 const label=heading.querySelector(':scope>strong,:scope>h2')||document.createElement('span');
 if(!label.parentNode){const nodes=[...heading.childNodes].filter(node=>node.nodeType===3);label.textContent=nodes.map(node=>node.textContent).join('').trim();nodes.forEach(node=>node.remove())}
 label.classList.add('note-header-label');heading.prepend(title);title.append(label);
 if(status){
  status.classList.remove('hint');
  title.prepend(status);
 }
 heading.append(actions);
 // Legacy controls retain their IDs/handlers for existing form integrations,
 // but all note surfaces expose the same image/source actions to the user.
 for(const button of heading.querySelectorAll('button:not(.markdown-mode button)'))button.classList.add('note-obsolete-action');
 for(const button of document.querySelectorAll(`[data-clear-note="${CSS.escape(input.id)}"]`))button.classList.add('note-obsolete-action');
 return status;
}

// Keep the real status, title and controls mounted so preview cannot reset them.
export function setNotePreview(input,text){
 const header=input.closest('.editor-label')?.querySelector('.note-header');
 if(!header)return;
 header.classList.toggle('is-previewing',!!text);
 const label=header.querySelector('.note-header-label');
 if(text){
  if(!header.querySelector('.note-preview-icon')){
   label.insertAdjacentHTML('beforebegin',`<span class="note-preview-icon" aria-hidden="true">${toolbarIcon('outline')}</span>`);
  }
  label.dataset.originalTitle=label.textContent;
  label.textContent=text;
 }else if(label.dataset.originalTitle!==undefined){
  label.textContent=label.dataset.originalTitle;
  delete label.dataset.originalTitle;
 }
}
