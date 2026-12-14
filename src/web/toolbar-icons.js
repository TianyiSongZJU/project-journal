// Shared toolbar language: one optical size, rounded strokes and accessible labels.
const paths={
 flag:'<path d="M5 21V4c5-3 9 3 14 0v10c-5 3-9-3-14 0"/>',
 more:'<circle cx="6.5" cy="12" r="1.05" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.05" fill="currentColor" stroke="none"/><circle cx="17.5" cy="12" r="1.05" fill="currentColor" stroke="none"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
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
 for(const [selector,name,label]of [
  ['#review-more>summary','more','更多回顾选项'],['#manage-groups','groups','管理分组'],['#new-project','plus','新建项目'],['#project-sort-menu>summary','sort','项目排序'],['#auto-refresh','refresh','刷新记录'],['#auto-open-settings','settings','记录设置']
 ]){const el=root.querySelector(selector);if(!el)continue;el.classList.add('ui-action');el.classList.toggle('ui-quiet',!el.classList.contains('primary'));el.innerHTML=toolbarIcon(name);el.title=label;el.setAttribute('aria-label',label)}
 const sorter=root.querySelector('#project-sort-menu');if(sorter){root.addEventListener('pointerdown',e=>{if(!sorter.contains(e.target))sorter.open=false});sorter.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();sorter.open=false;sorter.querySelector('summary').focus()}});root.querySelector('#sort-projects')?.addEventListener('click',()=>sorter.open=false)}
}
