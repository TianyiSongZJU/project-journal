// Shared toolbar language: one optical size, rounded strokes and accessible labels.
const stackedDocuments='<path transform="rotate(-12 10 13)" d="M8 5H5.5A1.5 1.5 0 0 0 4 6.5v12A1.5 1.5 0 0 0 5.5 20H14a1.5 1.5 0 0 0 1.5-1.5"/><g transform="rotate(9 15 10)"><path d="M10 2h7l4 4v10a1.5 1.5 0 0 1-1.5 1.5H10A1.5 1.5 0 0 1 8.5 16V3.5A1.5 1.5 0 0 1 10 2Z"/><path d="M17 2v4h4m-9 4h5m-5 3h3"/></g>';
const paths={
 vision:'<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8M12 18v3"/><circle cx="12" cy="11" r="3"/>',
 plug:'<path d="M9 3v5m6-5v5M5 8h14M7 8v4a5 5 0 0 0 10 0V8m-5 9v4"/>',
 work:'<rect x="8" y="8" width="13" height="12" rx="2.5"/><path d="M16 5V4H5a2 2 0 0 0-2 2v9h2m7-1h5m-2-2 2 2-2 2"/>',
 workCopy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2"/>',
 workTrash:'<path d="M4 6h16M9 6V3h6v3M6 6l1 14h10l1-14m-8 4v6m4-6v6"/>',
 workBack:'<path d="m15 5-7 7 7 7"/>',
 workUp:'<path d="M12 20V4m-6 6 6-6 6 6"/>',
 workDown:'<path d="M12 4v16m-6-6 6 6 6-6"/>',
 workPin:'<path d="m15 3 6 6-3 1-4 5v4l-9-9h4l5-4zM9.5 14.5 4 20"/>',
 workWeb:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
 workChat:'<path d="M8 19 4 21l1-5a8 8 0 0 1-1-4C4 7 7 4 12 4s9 3 9 8-4 8-9 8zM8 10h9m-9 4h6"/>',
 workCode:stackedDocuments,
 workFile:'<path d="M5 5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM14 3v6h5M9 13h6m-6 4h4"/>',
 link:'<path d="M9 15 7.5 16.5a3.5 3.5 0 0 1-5-5L5 9m10 0 1.5-1.5a3.5 3.5 0 0 1 5 5L19 15M8 12h8"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/>',
 palette:'<path d="M12 3a9 9 0 1 0 0 18c2 0 3-1.5 2-3s0-3 2-3h2c5 0 3-12-6-12Z"/><path d="M7 11h.5M10 7.5h.5m4.5 1h.5"/>',

 cloud:'<path d="M6.5 18.5a4.5 4.5 0 0 1-.7-8.94A6.5 6.5 0 0 1 18.5 11a3.75 3.75 0 1 1-.25 7.5z"/>',
 chart:'<path d="M4 19V5m0 14h16M9 15v-4m5 4V5m5 10V8"/>',
 power:'<path d="M12 3v9m-5-6a8 8 0 1 0 10 0"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',
 upload:'<path d="M12 17V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',
 download:'<path d="M12 3v13m-5-5 5 5 5-5M4 16v4h16v-4"/>',
 outline:'<path d="M3 5h2m4 0h12M4 10v9h4m-4-7h4m4 0h9m-9 7h7"/>',
 checklist:'<path d="m3 7 2 2 4-5m-6 12 2 2 4-5M12 7h9M12 16h9"/>',
 milestone:'<path d="M12 3v3m0 8v7M4 6h13l4 4-4 4H4z"/>',
 target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
 flag:'<path d="M3.5 21V4c6-3 11.5 3 17.5 0v10c-6 3-11.5-3-17.5 0"/>',
 more:'<circle cx="6.5" cy="12" r="1.05" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.05" fill="currentColor" stroke="none"/><circle cx="17.5" cy="12" r="1.05" fill="currentColor" stroke="none"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
 groups:'<path d="m12 3-9 5 9 5 9-5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
 folder:'<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3z"/>',
 edit:'<path d="m5 15 11-11 4 4L9 19l-5 1zM14 6l4 4"/>',
 done:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
 restore:'<path d="M4 10a8 8 0 1 1 1 8M4 4v6h6"/>',
 refresh:'<path d="M20 10a8 8 0 0 0-13-4L4 9M4 4v5h5M4 14a8 8 0 0 0 13 4l3-3M15 15h5v5"/>',
 settings:'<path d="M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M10 15v6"/>',
 sort:'<path d="M7 4v16m-3-3 3 3 3-3M14 6h6M14 12h4M14 18h2"/>',
 suggestions:'<path d="M4 3v18M8 5h11v6H8zM8 17h4M18 14v6M15 17h6"/>',
 fullDay:'<text x="12" y="12.5" text-anchor="middle" dominant-baseline="middle" font-family="system-ui" font-size="12" font-weight="400" fill="currentColor" stroke="none">24h</text>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
};
export const toolbarIcon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name]||''}</svg>`;
export function setupToolbarActions(root=document){
 for(const [selector,icon] of [['#date-filter summary','calendar'],['#review-stat-details h3','chart'],['#review-more .usage-help h3','info']]){
  root.querySelector(selector)?.insertAdjacentHTML('afterbegin',toolbarIcon(icon));
 }
 const nav=root.querySelector('.settings-nav');
 if(nav){
  const items=[...nav.querySelectorAll('[data-section]')];
  const icons={'appearance-panel':'palette','estimate-panel':'clock','alias-panel':'groups','cloud-panel':'cloud','mcp-panel':'plug','vision-panel':'vision','backup-panel':'folder','about-panel':'info'};
  const sections=nav.parentElement.querySelector('.settings-sections');
  const contentTop=()=>sections.getBoundingClientRect().top+parseFloat(getComputedStyle(sections).paddingTop);
  const highlight=active=>items.forEach(b=>b.setAttribute('aria-current',b===active?'location':'false'));
  items.forEach(b=>{
   b.insertAdjacentHTML('afterbegin',toolbarIcon(icons[b.dataset.section]));
   b.onclick=()=>{
    const target=document.getElementById(b.dataset.section);
    sections.scrollTop=b===items[0]?0:sections.scrollTop+target.getBoundingClientRect().top-contentTop();
    highlight(b);
   };
  });
  highlight(items[0]);
  sections.addEventListener('scroll',()=>{
   if(!nav.offsetWidth)return;
   const top=contentTop()+30;
   const active=items.filter(b=>document.getElementById(b.dataset.section).getBoundingClientRect().top<=top).pop();
   const current=nav.querySelector('[aria-current=location]');
   if(sections.scrollHeight-sections.clientHeight-sections.scrollTop<2){
    if(current&&document.getElementById(current.dataset.section).getBoundingClientRect().top>=top-32)return;
    highlight(items.at(-1));
    return;
   }
   highlight(active||items[0]);
  },{passive:true});
 }

 for(const [selector,name,label]of [
  ['#review-more>summary','more','更多回顾选项'],['#manage-groups','groups','管理分组'],['#new-project','plus','新建项目'],['#project-sort-menu>summary','sort','项目排序'],['#auto-refresh','refresh','刷新记录'],['#auto-open-settings','settings','记录设置']
 ]){const el=root.querySelector(selector);if(!el)continue;el.classList.add('ui-action');el.classList.toggle('ui-quiet',!el.classList.contains('primary'));el.innerHTML=toolbarIcon(name);el.title=label;el.setAttribute('aria-label',label)}
 const sorter=root.querySelector('#project-sort-menu');if(sorter){root.addEventListener('pointerdown',e=>{if(!sorter.contains(e.target))sorter.open=false});sorter.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();sorter.open=false;sorter.querySelector('summary').focus()}});root.querySelector('#sort-projects')?.addEventListener('click',()=>sorter.open=false)}
}
