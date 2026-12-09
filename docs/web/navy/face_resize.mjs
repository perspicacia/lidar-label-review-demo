import {paintFaces} from './workstation_views.mjs?v=public24';
import {sourceOutline} from './mira_render.mjs?v=public24';

const MIN=.05, MAX=30, STEP=.1, CENTER_LIMIT=1000;
const AXIS={length:0,width:1,height:2}, NAMES=['길이','너비','높이'];
const AXIS_KEYS=Object.keys(AXIS);
const FACES=new Map(AXIS_KEYS.flatMap((key,axis)=>[-1,1].map(side=>[`${key}:${side}`,{axis,side}])));
const same=(a,b)=>a.length===b.length && a.every((n,i)=>n===b[i]);
const vector=(a,n)=>Array.isArray(a) && a.length===n && [...a].every(Number.isFinite);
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
  const valid=draft && vector(draft.center,3) && draft.center.every(n=>Math.abs(n)<=CENTER_LIMIT) && sizeOK(draft.size) && rotationOK(draft.quaternion);
  return {key,crop,original,level:source.triage?.level,locked,excluded:!!input.excluded || draft?.verdict==='exclude',
    draft:valid?{center:[...draft.center],size:[...draft.size],quaternion:[...draft.quaternion],verdict:draft.verdict}:null};
}
function basis([w,x,y,z]) {
  // Columns of the normalized, scalar-first quaternion's local-to-world rotation.
  const k=2/(w*w+x*x+y*y+z*z);
  return [[1-k*(y*y+z*z),k*(x*y+w*z),k*(x*z-w*y)],
    [k*(x*y-w*z),1-k*(x*x+z*z),k*(y*z+w*x)],
    [k*(x*z+w*y),k*(y*z-w*x),1-k*(x*x+y*y)]];
}
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function localShape(original,draft,{size,center}) {
  // R_sourceᵀ · (world point − source centre), the same frame as crop.points[3..5].
  const sensor=basis(original.quaternion), human=basis(draft.quaternion);
  const offset=center.map((n,i)=>n-original.center[i]);
  const centre=sensor.map(v=>dot(v,offset));
  const relative=sensor.map(v=>human.map(axis=>dot(v,axis)));
  const aligned=relative.every((row,i)=>row.every((n,j)=>Math.abs(n-Number(i===j))<1e-12));
  const corners=[-1,1].flatMap(z=>[-1,1].flatMap(y=>[-1,1].map(x=>{
    const local=[x*size[0]/2,y*size[1]/2,z*size[2]/2];
    return centre.map((n,i)=>n+(aligned?local[i]:dot(relative[i],local)));
  })));
  return {corners,aligned,changed:!aligned || !same(center,original.center) || !same(size,original.size)};
}
const editable=m=>!!(m?.crop && m.draft && !m.excluded && !m.locked);
const baseline=m=>[...m.original.center,...m.original.size,...m.original.quaternion,...m.draft.center,...m.draft.size,...m.draft.quaternion,m.draft.verdict];
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
function sizeBounds(from,center,axis,side) {
  // Intersect the permitted size with the center's path along the face normal.
  // Clipping XYZ separately would shear that path and displace the opposite face.
  let lo=MIN,hi=MAX;
  if(side)for(let j=0;j<3;j++){
    const rate=side*axis[j]/2;if(rate===0)continue;
    const a=(-CENTER_LIMIT-center[j])/rate,b=(CENTER_LIMIT-center[j])/rate;
    lo=Math.max(lo,from+Math.min(a,b));hi=Math.min(hi,from+Math.max(a,b));
  }
  return [lo,hi];
}
function editHint(m,editing,aligned) {
  if(m?.excluded)return '제외한 상자는 수정할 수 없어요.';
  if(!m?.crop)return '';
  if(m.locked)return '검수 잠금 중에는 크기를 수정할 수 없어요.';
  if(!m.draft)return '중심·크기·회전 값을 먼저 확인하세요.';
  if(!editing)return '';
  return aligned?'테두리나 손잡이를 끌면 잡은 면만 움직여요. 양쪽은 아래 길이·너비·높이 ± 또는 Shift+드래그로 함께 조절하세요.'
    :'회전을 바꾼 상자는 아래에서 면을 골라 +/−로 조절하세요. 양쪽은 길이·너비·높이 ±를 쓰세요.';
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
// state changes. Only explicit Apply hands back (key, size[, changedCenter]).
export function createFaceResizeEditor({root,canvases:elements,onApply,onPreviewChange}) {
  const canvases=Array.from(elements);
  const $=id=>root.querySelector('#'+id);
  const start=$('face-edit-start'), apply=$('face-edit-apply'), abort=$('face-edit-cancel');
  const controls=$('face-size-controls'), legend=$('face-size-legend'), humanRow=$('face-human-row');
  const sourceSize=$('face-source-size'), humanSize=$('face-human-size'), humanLabel=$('face-human-label');
  const hint=$('face-size-hint'), announcement=$('face-size-announcement');
  const sideSelect=$('face-step-side'), shrink=$('face-side-shrink'), grow=$('face-side-grow');
  const steps=[...root.querySelectorAll('[data-size-step]')], values=[...root.querySelectorAll('[data-size-value]')];
  let model=null, edit=null, drag=null, views=new Map(), lastPreview=null;
  const centerChanged=()=>!same(edit.center,edit.initial.center);
  const dirty=()=>!!edit && (!same(edit.size,edit.initial.size) || centerChanged());
  function setAxis(i,from,delta,[lo,hi]) {
    const n=clamp(from+delta,lo,hi), initial=edit.initial.size[i], source=model.original.size[i];
    // Round-off can come from a larger intermediate size. Remember only completed moves
    // (`from` stays fixed during a drag); an exact baseline or clamped endpoint starts fresh.
    const exact=from===initial || from===source || from===MIN || from===MAX;
    edit.peak[i]=exact?from:Math.max(edit.peak[i],from);
    const noise=Number.EPSILON*Math.max(edit.peak[i],n);
    if(n===from || n===lo || n===hi)edit.size[i]=n;
    else if(initial>=lo && initial<=hi && Math.abs(n-initial)<=noise)edit.size[i]=initial;
    else if(source>=lo && source<=hi && source-delta===from && Math.abs(n-source)<=noise)edit.size[i]=source;
    else edit.size[i]=n;
  }

  function resize(i,delta,side=0,before=edit) {
    const from=before.size[i], axis=edit.axes[i];
    setAxis(i,from,delta,sizeBounds(from,before.center,axis,side));
    if(!side){edit.anchor=null;return;}
    // Consecutive moves of the same face share a fixed reference: do not accumulate
    // rounded world coordinates. Its center can already be a tiny, valid correction.
    const prior=before.anchor;
    const anchor=prior?.axis===i && prior.side===side?prior:{axis:i,side,size:from,center:before.center};
    edit.anchor=anchor;
    const shift=side*(edit.size[i]-anchor.size)/2;
    edit.center=anchor.center.map((n,j)=>{
      const motion=axis[j]*shift;if(!motion)return n;
      // Reverse the arithmetic before recovering an exact baseline. Proximity alone
      // must never snap an unrelated saved coordinate to the publisher's value.
      const initial=edit.initial.center[j],source=model.original.center[j];
      if(initial-motion===n)return initial;
      if(edit.size[i]===model.original.size[i] && Math.abs(source)<=CENTER_LIMIT && source-motion===n)return source;
      return clamp(n+motion,-CENTER_LIMIT,CENTER_LIMIT); // final FP round-off at a limit
    });
  }

  function updateSideControls() {
    const face=FACES.get(sideSelect.value);
    sideSelect.disabled=!edit || !!drag;
    if(sideSelect.disabled || !face){grow.disabled=shrink.disabled=true;return;}
    const {axis,side}=face,n=edit.size[axis],[lo,hi]=sizeBounds(n,edit.center,edit.axes[axis],side);
    grow.disabled=n>=hi;shrink.disabled=n<=lo;
  }
  const announce=i=>text(announcement,`내 미리보기 · ${NAMES[i]} ${edit.size[i].toFixed(2)} m`);

  function publishPreview() {
    // A frame-bound drawing input, not a review write. Keep the old size-only contract
    // when the current human center hasn't moved (including after a gesture rollback).
    if(!edit){if(!lastPreview)return;lastPreview=null;}
    else {
      if(lastPreview?.key===edit.key && same(lastPreview.size,edit.size) && same(lastPreview.center??edit.initial.center,edit.center))return;
      const preview={key:edit.key,size:Object.freeze([...edit.size])};
      if(centerChanged())preview.center=Object.freeze([...edit.center]);
      lastPreview=Object.freeze(preview);
    }
    onPreviewChange?.(lastPreview);
  }

  function render() {
    const show=!!model?.crop && !model.excluded, draft=model?.draft, size=edit?.size??draft?.size;
    const shape=show && draft?localShape(model.original,draft,edit??draft):null;
    const overlay=shape && (edit || shape.changed)?shape:null;
    views=paintFaces(canvases,model?.crop,model?.excluded,model?.level,{overlay,editing:!!edit,fixedScale:drag?.scale});
    start.hidden=!!edit;start.disabled=!editable(model);start.setAttribute('aria-expanded',String(!!edit));
    abort.hidden=apply.hidden=controls.hidden=!edit;apply.disabled=!dirty() || !!drag;
    legend.hidden=!show;humanRow.hidden=!overlay;
    root.style.setProperty('--face-source-ink',sourceOutline(model?.level));
    text(sourceSize,show?format(model.original.size):'');text(humanSize,overlay?format(size):'');
    text(humanLabel,edit?'내 미리보기':'내 수정안');
    publishPreview();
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
    updateSideControls();
  }
  function release(revert=false) {
    if(!drag)return;
    const {canvas,id,before}=drag;drag=null;
    if(revert){edit.size=before.size;edit.center=before.center;edit.anchor=before.anchor;}
    if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
  }
  function finish(refocus=false) {
    release();edit=null;text(announcement,'');render();
    if(refocus && !start.disabled)start.focus({preventScroll:true});
  }
  start.addEventListener('click',()=>{
    if(edit || !editable(model))return;
    const {center,size,quaternion}=model.draft;
    edit={key:model.key,crop:model.crop,base:baseline(model),initial:model.draft,
      size:[...size],peak:[...size],center:[...center],axes:basis(quaternion),anchor:null};
    sideSelect.value='height:-1';
    render();abort.focus({preventScroll:true});
  });
  for(const el of steps)el.addEventListener('click',()=>{
    if(!edit || el.disabled)return;
    const i=AXIS[el.dataset.sizeAxis];resize(i,Number(el.dataset.sizeStep)*STEP);render();announce(i);
  });
  sideSelect.addEventListener('change',updateSideControls);
  for(const [button,delta] of [[shrink,-STEP],[grow,STEP]])button.addEventListener('click',()=>{
    const face=FACES.get(sideSelect.value);if(!edit || drag || button.disabled || !face)return;
    resize(face.axis,delta,face.side);render();announce(face.axis);
  });
  abort.addEventListener('click',()=>{if(edit)finish(true);});
  root.addEventListener('keydown',e=>{
    if(edit && e.key==='Escape' && !e.isComposing && !e.metaKey && !e.ctrlKey && !e.altKey){
      e.preventDefault();e.stopPropagation();finish(true);
    }
  });
  apply.addEventListener('click',()=>{
    if(!dirty() || drag || !editable(model))return;
    const {key,size,center}=edit, moved=centerChanged();finish(true);
    if(moved)onApply(key,[...size],[...center]);else onApply(key,[...size]);
  });
  const coordinate=(edge,e)=>edge.screen===0?e.clientX:e.clientY;
  function move(e) {
    const {edge,start,scale,before,symmetric}=drag, n=coordinate(edge,e);if(!Number.isFinite(n))return;
    const travel=edge.sign*(n-start)/scale; // CSS pixels, relative to pointer-down, not the last move.
    resize(edge.axis,symmetric?Math.round(200*travel)/100:travel,symmetric?0:edge.localSide,before);
  }
  for(const canvas of canvases) {
    const mine=e=>drag?.canvas===canvas && e.pointerId===drag.id;
    canvas.addEventListener('pointerdown',e=>{
      if(!edit || drag || e.button!==0 || e.isPrimary===false)return;
      const view=views.get(canvas),edge=hitEdge(view,canvas,e);if(!edge)return;
      try{canvas.setPointerCapture(e.pointerId);}catch{return;}
      drag={id:e.pointerId,canvas,edge,scale:view.scale,start:coordinate(edge,e),symmetric:!!e.shiftKey,
        before:{size:[...edit.size],center:[...edit.center],anchor:edit.anchor}};
      sideSelect.value=`${AXIS_KEYS[edge.axis]}:${edge.localSide}`;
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
      announce(i);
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
