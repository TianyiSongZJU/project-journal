const errorPath='m10 3 8 14H2zM10 7v4m0 3v.3';
const paths={
  saved:'<circle cx="10" cy="10" r="7"/><path d="m6.5 10 2.3 2.3 4.7-4.8"/>',
  error:`<path d="${errorPath}"/>`,
  trash:'<path d="M4 6h12M8 3h4M6 6v10a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V6"/>',
  image:'<rect x="3" y="3" width="14" height="14" rx="2"/><circle cx="7" cy="7" r="1"/><path d="m4 15 4-4 3 3 2-2 4 4"/>',
  table:'<rect x="3" y="4" width="14" height="12" rx="1.5"/><path d="M3 8h14M3 12h14M10 4v12"/>',
  code:'<path d="m6 6-4 4 4 4m8-8 4 4-4 4M12 3l-4 14"/>',
  layout:'<rect x="3" y="3" width="14" height="14" rx="2"/><path d="M6 7h8M6 10h8M6 13h5"/>',
  eye:'<path d="M2 10s3-5.5 8-5.5 8 5.5 8 5.5-3 5.5-8 5.5S2 10 2 10Z"/><circle cx="10" cy="10" r="2.5"/>',
  resize:'<path d="m5 15 10-10m-5 10 5-5"/>',
  edit:'<path d="m4 13 9-9 3 3-9 9-4 1zM11 6l3 3"/>'
};
export const desktopIcon=name=>`<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">${paths[name]||paths.saved}</svg>`;
export const saveState=text=>/失败|错误|冲突/.test(text)?'error':/尚未保存/.test(text)?'pending':/未保存/.test(text)?'error':/保存中|正在/.test(text)?'saving':'saved';

// Fold ends are tucked inside the rounded outline. Nothing is filled.
const paper='M7 3H17Q21 3 21 7V13Q21 14.2 20 15.2L15.2 20Q14.2 21 13 21H7Q3 21 3 17V7Q3 3 7 3Z';
// Inset both caps by one viewBox unit: they meet the inside of the
// border without painting over its antialiased outer pixels.
function crease(high,low,control,round){
  const x=control+(high-control)*round,y=control+(low-control)*round;
  return `M${high} ${low}L${x} ${y}Q${control} ${control} ${y} ${x}L${low} ${high}`;
}
const fold=crease(20,14.5,14.5,.45);
const written='M7 8H17M7 13H12';
const resting={saved:written,saving:'M7 8H17M7 13H9M12 13h.1',pending:'M7 11h.1M11 11h.1M15 11h.1',error:'M11 6.8V12M11 16v.1'};
const motions=new WeakMap();
function ease(value){
  const t=Math.min(1,Math.max(0,value));
  return t*t*(3-2*t);
}
function line(y,start,end){
  return end>start?`M${start} ${y}H${end}`:'';
}

// Advance by one row per cycle. The last frame joins the first at rest.
function writing(t,edge=Infinity){
  const advance=ease((t-.42)/.33);
  const stroke=(y,length)=>line(y,7,Math.min(7+length,edge-y-2));
  return stroke(8-advance*2,10*(1-advance))+
    stroke(13-advance*5,5+5*ease(t/.42))+
    stroke(13,5*ease((t-.75)/.25));
}

// Follow the same diagonal from the curled corner to the opposite corner.
// The departing sheet and the revealed sheet meet at the moving crease.
function turn(t,phase){
  const u=ease(t),sum=34.5-25.5*u;
  // Round the path around the upper right corner so neither endpoint
  // switches axes at full speed. This is a smooth minimum over 4 SVG units.
  const cornerDistance=Math.max(0,4-Math.abs(sum-24.5));
  const high=Math.min(20,sum-4.5)-cornerDistance**2/16,low=sum-high;
  const bend=Math.min((high-low)/2,2.75+Math.sin(u*Math.PI));
  const control=sum/2-bend;
  const moving=crease(high,low,control,.45+.55*ease(t/.35));
  const corner=crease(20,14.5,17.25-2.75*ease(t/.45),.45);
  const edge=sum-1.5*bend*ease(t/.25);
  return moving+corner+writing(phase,edge)+line(8,Math.max(7,edge-6),17)+line(13,Math.max(7,edge-11),12);
}

function updateNoteMotion(element,ink,state){
  const running=motions.get(element);
  const still=()=>ink.setAttribute('d',fold+resting[element.dataset.state]);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  if(reduced.matches||!element.getClientRects().length||state==='pending'||state==='error'){
    if(running)cancelAnimationFrame(running.frame);
    motions.delete(element);
    still();return;
  }
  // Repeated edits never restart a stroke. If typing resumes mid-turn, finish
  // that leaf before writing on the next one.
  if(running){
    if(state==='saved'&&running.turnStart===null)running.turnStart=performance.now();
    return;
  }
  if(state!=='saving'){still();return}
  const motion={start:performance.now(),turnStart:null,frame:0};
  motions.set(element,motion);
  function paint(now){
    if(!element.isConnected||reduced.matches||document.hidden){
      still();motions.delete(element);return;
    }
    const elapsed=Math.max(0,now-motion.start);
    const phase=elapsed%1000/1000;
    if(motion.turnStart===null)ink.setAttribute('d',fold+writing(phase));
    else{
      const t=Math.max(0,now-motion.turnStart)/440;
      if(t<1){
        // Coast from the live pen speed to zero while the page turns.
        const penTime=motion.turnStart-motion.start+440*(t-t*t+t*t*t/3);
        ink.setAttribute('d',turn(t,penTime%1000/1000));
      }
      else{
        ink.setAttribute('d',fold+written);
        if(element.dataset.state!=='saving'){motions.delete(element);return}
        motion.start=now;motion.turnStart=null;
      }
    }
    motion.frame=requestAnimationFrame(paint);
  }
  motion.frame=requestAnimationFrame(paint);
}

export function renderDesktopSaveStatus(element,text){
  if(!element)return;
  const next=saveState(text),previous=element.dataset.state;
  element.classList.add('desktop-save-state','checklist-symbol');
  element.setAttribute('role','status');
  element.setAttribute('aria-label',text);
  element.title=text;
  let ink=element.querySelector('[data-note-ink]');
  if(!ink){
    element.innerHTML=`<svg data-note-save-icon viewBox="0 0 24 24" aria-hidden="true"><path d="${paper}"/><path data-note-ink d="${fold+written}"/></svg><span class="sr-only"></span>`;
    ink=element.querySelector('[data-note-ink]');
  }
  const message=element.querySelector('.sr-only');
  if(message.textContent!==text)message.textContent=text;
  if(next===previous)return;
  element.dataset.state=next;
  updateNoteMotion(element,ink,next);
}
