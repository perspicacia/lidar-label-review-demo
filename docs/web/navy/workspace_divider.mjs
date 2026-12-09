// Presentation state belongs to this page only. The original CSS controls the untouched width.
const clip=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
export function railRange(width){
  const min=240, cloudMin=440;
  if(!Number.isFinite(width)||width<min+cloudMin)return null;
  return {min,max:Math.floor(Math.min(width/2,width-cloudMin))};
}

export function bindWorkspaceDivider(grid){
  const doc=grid.ownerDocument, win=doc.defaultView, wide=win.matchMedia('(min-width: 900px)');
  const el=id=>doc.getElementById(id), grip=el('workspace-divider'), right=el('object-views'), menu=el('rail-size-options');
  const smaller=el('rail-narrower'), larger=el('rail-wider'), reset=el('rail-default');
  const width=()=>right.getBoundingClientRect().width, bounds=(total=grid.clientWidth)=>wide.matches?railRange(total):null;
  const attr=(node,key,value)=>{if(node.getAttribute(key)!==String(value))node.setAttribute(key,String(value));};
  let preferred=null, drag=null, skipClick=false, appliedGridWidth;

  function sync(total=grid.clientWidth){
    appliedGridWidth=total;
    const range=bounds(total);
    let px=null;
    if(range && preferred!==null)px=clip(preferred,range.min,range.max);
    if(px===null)grid.style.removeProperty('--rail-width');
    else if(grid.style.getPropertyValue('--rail-width')!==`${px}px`)grid.style.setProperty('--rail-width',`${px}px`);
    if(!range)return range;
    const current=width(), now=Math.round(current);
    attr(grip,'aria-valuemin',range.min);attr(grip,'aria-valuemax',range.max);attr(grip,'aria-valuenow',now);
    attr(grip,'aria-valuetext',`${now}픽셀`);
    // Keep focus and the physical tap point stable at the limits.
    attr(smaller,'aria-disabled',current<=range.min);attr(larger,'aria-disabled',current>=range.max);
    return range;
  }
  function currentRange(){
    // Input can arrive before the resize frame. Restore this grid's split before measuring it.
    const total=grid.clientWidth;
    return total===appliedGridWidth?bounds(total):sync(total);
  }
  function set(value,r=bounds()){
    if(!r || (value!==null&&!Number.isFinite(value)))return;
    preferred=value===null?null:clip(value,r.min,r.max);sync();
  }
  function step(delta){
    const r=currentRange();if(!r)return;
    const current=width();
    // An outward step at a temporary limit must not replace the preferred width.
    if(delta<0?current>r.min:current<r.max)set(current+delta,r);
  }
  function closeMenu(returnFocus=false){
    if(menu.hidden)return;
    menu.hidden=true;
    if(returnFocus)(wide.matches?grip:el('cloud')).focus({preventScroll:true});
  }
  function toggleMenu(x,y,keyboard=false){
    if(!bounds())return;
    if(!menu.hidden){closeMenu(true);return;}
    menu.hidden=false;
    const rect=grip.getBoundingClientRect(), box=menu.getBoundingClientRect(), page=doc.documentElement;
    const left=Number.isFinite(x)?x:rect.left+rect.width/2;
    const top=Number.isFinite(y)?y:Math.max(10,rect.top)+40;
    menu.style.left=`${clip(left+10,4,page.clientWidth-box.width-4)}px`;
    menu.style.top=`${clip(top-box.height/2,4,page.clientHeight-box.height-4)}px`;
    if(keyboard)smaller.focus({preventScroll:true});
  }
  function move(e){
    if(!drag || e.pointerId!==drag.id)return;
    const r=currentRange();if(!r)return;
    const dx=e.clientX-drag.x;
    if(!drag.moved && Math.abs(dx)<3)return;
    if(!drag.moved){drag.moved=true;grip.dataset.dragging='';closeMenu();}
    const next=clip(drag.width-dx,r.min,r.max); // Left widens the right track.
    if(next!==width())set(next,r); // A blocked drag suppresses its click without choosing the cap.
  }
  function finish(cancel){
    if(!drag)return;
    const d=drag;drag=null;skipClick=cancel||d.moved;delete grip.dataset.dragging;
    if(cancel){preferred=d.before;sync();}
    if(grip.hasPointerCapture(d.id))grip.releasePointerCapture(d.id);
  }
  grip.addEventListener('pointerdown',e=>{
    if(e.button!==0 || !e.isPrimary || drag || !currentRange())return;
    e.preventDefault();skipClick=false;
    drag={id:e.pointerId,x:e.clientX,width:width(),before:preferred,moved:false};
    grip.focus({preventScroll:true});grip.setPointerCapture(e.pointerId);
  });
  grip.addEventListener('pointermove',move);
  grip.addEventListener('pointerup',e=>{if(drag?.id===e.pointerId){move(e);finish(false);}});
  for(const event of ['pointercancel','lostpointercapture'])grip.addEventListener(event,e=>{if(drag?.id===e.pointerId)finish(true);});
  grip.addEventListener('click',e=>{
    if(!skipClick || !(e.detail||e.pointerType)){
      if(e.detail||e.pointerType)toggleMenu(e.clientX,e.clientY);else toggleMenu(undefined,undefined,true);
    }
    skipClick=false;
  });
  grip.addEventListener('keydown',e=>{
    if(e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!bounds())return;
    if(e.key==='Escape'){finish(true);closeMenu(true);}
    else if(drag)return;
    else if(e.key==='ArrowLeft')step(24);
    else if(e.key==='ArrowRight')step(-24);
    else if(e.key==='Home')set(null);
    else if(e.key==='Enter'||e.key===' '){if(!e.repeat)toggleMenu(undefined,undefined,true);}
    else return;
    e.preventDefault();e.stopPropagation();
  });
  for(const [btn,delta] of [[smaller,-24],[larger,24],[reset,0]])btn.addEventListener('click',()=>delta?step(delta):set(null));
  menu.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeMenu(true);}});
  for(const event of ['pointerdown','focusin'])doc.addEventListener(event,e=>{
    if(!menu.hidden && e.target!==grip && !menu.contains(e.target))closeMenu();
  });
  const dismiss=()=>closeMenu(menu.contains(doc.activeElement));
  win.addEventListener('scroll',dismiss,{passive:true});
  win.addEventListener('resize',dismiss);
  wide.addEventListener('change',()=>{finish(true);dismiss();sync();});
  let resizePending=false;
  new win.ResizeObserver(()=>{
    if(resizePending || grid.clientWidth===appliedGridWidth)return;
    // Changing the tracks can resize other observed panels. Write after this delivery.
    resizePending=true;
    win.requestAnimationFrame(()=>{
      resizePending=false;
      currentRange();
    });
  }).observe(grid);
  sync();
}
