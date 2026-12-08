import {paintFaces} from './workstation_views.mjs?v=public16';
import {sourceOutline} from './mira_render.mjs?v=public16';

const MIN=.05, MAX=30, STEP=.1;
const AXIS={length:0,width:1,height:2}, NAMES=['길이','너비','높이'];
const same=(a,b)=>a.length===b.length && a.every((n,i)=>n===b[i]);
const vector=(a,n)=>Array.isArray(a) && a.length===n && a.every(Number.isFinite);
const sizeOK=a=>vector(a,3) && a.every(n=>n>=MIN && n<=MAX);
const rotationOK=q=>vector(q,4) && q.every(n=>Math.abs(n)<=1) && Math.abs(q.reduce((s,n)=>s+n*n,0)-1)<=.01;
const format=size=>size.map(n=>n.toFixed(2)).join(' × ');
const text=(el,value)=>{if(el.textContent!==value)el.textContent=value;};

function readTarget(input) {
  const {key,source,crop=null,locked=false}=input??{}, id=source?.track_uuid;
  if(typeof id!=='string' || !id || typeof key!=='string' || key.indexOf('/')<1 || key.slice(key.indexOf('/')+1)!==id)return null;
  const original={center:[source.tx_m,source.ty_m,source.tz_m],size:[source.length_m,source.width_m,source.height_m],quaternion:[source.qw,source.qx,source.qy,source.qz]};
  if(!vector(original.center,3) || !vector(original.size,3) || original.size.some(n=>n<=0) ||
      !vector(original.quaternion,4) || Math.abs(Math.hypot(...original.quaternion)-1)>.001)return null;
  if(crop && (!vector(crop.half,3) || !crop.half.every((v,i)=>v===original.size[i]/2) ||
      !Number.isFinite(crop.margin) || crop.margin<0 || !Array.isArray(crop.points)))return null;
  const draft=input.draft?.id===id?input.draft:null;
  const valid=draft && vector(draft.center,3) && draft.center.every(n=>Math.abs(n)<=1000) && sizeOK(draft.size) && rotationOK(draft.quaternion);
  return {key,crop,original,level:source.triage?.level,locked,excluded:!!input.excluded || draft?.verdict==='exclude',
    draft:valid?{center:[...draft.center],size:[...draft.size],quaternion:[...draft.quaternion],verdict:draft.verdict}:null};
}
function basis([w,x,y,z]) {
  const k=2/(w*w+x*x+y*y+z*z);
  return [[1-k*(y*y+z*z),k*(x*y+w*z),k*(x*z-w*y)],
    [k*(x*y-w*z),1-k*(x*x+z*z),k*(y*z+w*x)],
    [k*(x*z+w*y),k*(y*z-w*x),1-k*(x*x+y*y)]];
}
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function localShape(original,draft,size) {
  // R_sourceᵀ · (world point − source centre), the same frame as crop.points[3..5].
  const sensor=basis(original.quaternion), human=basis(draft.quaternion);
  const offset=draft.center.map((n,i)=>n-original.center[i]);
  const centre=sensor.map(v=>dot(v,offset));
  const relative=sensor.map(v=>human.map(axis=>dot(v,axis)));
  const aligned=relative.every((row,i)=>row.every((n,j)=>Math.abs(n-Number(i===j))<1e-12));
  const corners=[-1,1].flatMap(z=>[-1,1].flatMap(y=>[-1,1].map(x=>{
    const local=[x*size[0]/2,y*size[1]/2,z*size[2]/2];
    return centre.map((n,i)=>n+(aligned?local[i]:dot(relative[i],local)));
  })));
  return {corners,aligned,changed:!aligned || !same(draft.center,original.center) || !same(size,original.size)};
}
const editable=m=>!!(m?.crop && m.draft && !m.excluded && !m.locked);
const baseline=m=>[...m.original.center,...m.original.size,...m.original.quaternion,...m.draft.center,...m.draft.size,...m.draft.quaternion,m.draft.verdict];
const clamp=n=>Math.max(MIN,Math.min(MAX,n));
function editHint(m,editing,aligned) {
  if(m?.excluded)return '제외한 상자는 수정할 수 없어요.';
  if(!m?.crop)return '';
  if(m.locked)return '검수 잠금 중에는 크기를 수정할 수 없어요.';
  if(!m.draft)return '중심·크기·회전 값을 먼저 확인하세요.';
  if(!editing)return '';
  const how=aligned?'테두리나 손잡이를 끌거나, +/− 버튼으로 0.1 m씩 조절하세요.':'회전을 바꾼 상자는 +/− 버튼으로 0.1 m씩 조절하세요.';
  return how+' 중심은 그대로이며, 적용 전에는 기록되지 않아요.';
}
function hitEdge(view,canvas,e) {
  if(!view)return null;
  const rect=canvas.getBoundingClientRect(), p=[e.clientX-rect.left,e.clientY-rect.top];
  let best=null,distance=e.pointerType==='touch'?22:9;
  for(const edge of view.edges){
    const across=p[1-edge.screen];
    const d=Math.hypot(p[edge.screen]-edge.at,Math.max(0,edge.lo-across,across-edge.hi));
    if(d<=distance){best=edge;distance=d;}
  }
  return best;
}

// sync({key: 'frame/track_uuid', source: publisherBox, draft: triageDraft,
//       crop: verified currentCrop(), excluded, locked}) or sync(null).
// This component paints all three canvases. The parent re-syncs on resize and
// state changes; only an explicit Apply hands back (key, [length,width,height]).
export function createFaceResizeEditor({root,canvases:elements,onApply,onPreviewChange}) {
  const canvases=Array.from(elements);
  const $=id=>root.querySelector('#'+id);
  const start=$('face-edit-start'), apply=$('face-edit-apply'), abort=$('face-edit-cancel');
  const controls=$('face-size-controls'), legend=$('face-size-legend'), humanRow=$('face-human-row');
  const sourceSize=$('face-source-size'), humanSize=$('face-human-size'), humanLabel=$('face-human-label');
  const hint=$('face-size-hint'), announcement=$('face-size-announcement');
  const steps=[...root.querySelectorAll('[data-size-step]')], values=[...root.querySelectorAll('[data-size-value]')];
  let model=null, edit=null, drag=null, views=new Map(), lastPreview=null;
  const dirty=()=>!!edit && !same(edit.size,edit.initial);
  function setAxis(i,from,delta) {
    const n=clamp(from+delta), initial=edit.initial[i], source=model.original.size[i];
    // Round-off can come from a larger intermediate size. Remember only completed moves
    // (`from` stays fixed during a drag); an exact baseline or clamped endpoint starts fresh.
    const exact=from===initial || from===source || from===MIN || from===MAX;
    edit.peak[i]=exact?from:Math.max(edit.peak[i],from);
    const noise=Number.EPSILON*Math.max(edit.peak[i],n);
    if(n===MIN || n===MAX)edit.size[i]=n;
    else if(Math.abs(n-initial)<=noise)edit.size[i]=initial;
    else if(source>=MIN && source<=MAX && Math.abs(n-source)<=noise)edit.size[i]=source;
    else edit.size[i]=n;
  }

  function render() {
    const show=!!model?.crop && !model.excluded, draft=model?.draft, size=edit?.size??draft?.size;
    const shape=show && draft?localShape(model.original,draft,size):null;
    const overlay=shape && (edit || shape.changed)?shape:null;
    views=paintFaces(canvases,model?.crop,model?.excluded,model?.level,{overlay,editing:!!edit,fixedScale:drag?.scale});
    start.hidden=!!edit;start.disabled=!editable(model);start.setAttribute('aria-expanded',String(!!edit));
    abort.hidden=apply.hidden=controls.hidden=!edit;apply.disabled=!dirty() || !!drag;
    legend.hidden=!show;humanRow.hidden=!overlay;
    root.style.setProperty('--face-source-ink',sourceOutline(model?.level));
    text(sourceSize,show?format(model.original.size):'');text(humanSize,overlay?format(size):'');
    text(humanLabel,edit?'내 미리보기':'내 수정안');
    // A frame-bound, read-only drawing input. It never enters draft storage or Apply.
    if(edit ? !lastPreview || edit.key!==lastPreview.key || !same(edit.size,lastPreview.size) : lastPreview!==null) {
      lastPreview=edit?Object.freeze({key:edit.key,size:Object.freeze([...size])}):null;
      onPreviewChange?.(lastPreview);
    }
    root.dataset.faceEditing=String(!!edit);
    root.dataset.faceDraggable=String(!!edit && !!shape?.aligned);
    if(!edit)for(const canvas of canvases)canvas.style.cursor='';
    const message=editHint(model,edit,shape?.aligned);
    text(hint,message);hint.hidden=!message;
    for(const el of values)text(el,edit?size[AXIS[el.dataset.sizeValue]].toFixed(2):'—');
    for(const el of steps) {
      const n=size?.[AXIS[el.dataset.sizeAxis]];
      el.disabled=!edit || !!drag || (el.dataset.sizeStep==='1'?n>=MAX:n<=MIN);
    }
  }
  function release(revert=false) {
    if(!drag)return;
    const {canvas,id,before}=drag;drag=null;
    if(revert)edit.size=before;
    if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
  }
  function finish(refocus=false) {
    release();edit=null;text(announcement,'');render();
    if(refocus && !start.disabled)start.focus({preventScroll:true});
  }
  start.addEventListener('click',()=>{
    if(edit || !editable(model))return;
    edit={key:model.key,crop:model.crop,base:baseline(model),initial:[...model.draft.size],size:[...model.draft.size],peak:[...model.draft.size]};
    render();abort.focus({preventScroll:true});
  });
  for(const el of steps)el.addEventListener('click',()=>{
    if(!edit || el.disabled)return;
    const i=AXIS[el.dataset.sizeAxis];setAxis(i,edit.size[i],Number(el.dataset.sizeStep)*STEP);
    render();text(announcement,`내 미리보기 · ${NAMES[i]} ${edit.size[i].toFixed(2)} m`);
  });
  abort.addEventListener('click',()=>{if(edit)finish(true);});
  root.addEventListener('keydown',e=>{
    if(edit && e.key==='Escape' && !e.isComposing && !e.metaKey && !e.ctrlKey && !e.altKey){
      e.preventDefault();e.stopPropagation();finish(true);
    }
  });
  apply.addEventListener('click',()=>{
    if(!dirty() || drag || !editable(model))return;
    const key=edit.key, size=[...edit.size];finish(true);onApply(key,size);
  });
  const coordinate=(edge,e)=>edge.screen===0?e.clientX:e.clientY;
  function move(e) {
    const {edge,start,scale,before}=drag, n=coordinate(edge,e);if(!Number.isFinite(n))return;
    // CSS pixels (not backing pixels); both opposite faces move equally. Quantize the
    // DELTA, preserving every original decimal when a gesture returns to its origin.
    const delta=Math.round(100*2*edge.sign*(n-start)/scale)/100;
    setAxis(edge.axis,before[edge.axis],delta);
  }
  for(const canvas of canvases) {
    const mine=e=>drag?.canvas===canvas && e.pointerId===drag.id;
    canvas.addEventListener('pointerdown',e=>{
      if(!edit || drag || e.button!==0 || e.isPrimary===false)return;
      const view=views.get(canvas),edge=hitEdge(view,canvas,e);if(!edge)return;
      try{canvas.setPointerCapture(e.pointerId);}catch{return;}
      drag={id:e.pointerId,canvas,edge,scale:view.scale,start:coordinate(edge,e),before:[...edit.size]};
      e.preventDefault();canvas.focus({preventScroll:true});render();
    });
    canvas.addEventListener('pointermove',e=>{
      if(mine(e)){move(e);render();return;}
      if(drag || !edit)return;
      const edge=hitEdge(views.get(canvas),canvas,e);
      canvas.style.cursor=!edge?'':edge.screen===0?'ew-resize':'ns-resize';
    });
    canvas.addEventListener('pointerup',e=>{
      if(!mine(e))return;
      const i=drag.edge.axis;move(e);release();render();
      text(announcement,`내 미리보기 · ${NAMES[i]} ${edit.size[i].toFixed(2)} m`);
    });
    for(const type of ['pointercancel','lostpointercapture'])canvas.addEventListener(type,e=>{
      if(mine(e)){release(true);render();}
    });
  }
  return {
    sync(input){
      model=readTarget(input);
      if(edit && (!editable(model) || edit.key!==model.key || edit.crop!==model.crop || !same(edit.base,baseline(model)))){
        release();edit=null;text(announcement,'');
      }
      render();
    },
    cancel(){if(edit)finish();},
    get dirty(){return dirty();},
  };
}
