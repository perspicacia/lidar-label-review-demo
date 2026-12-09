import { INK, sourceOutline } from './mira_render.mjs?v=public23';

// Publisher length/width/height, in metres. Front presents −Y on the right, with +Z still up.
const AXES = { top: [0,1,1], front: [1,2,-1], side: [0,2,1] };
function fitScale(face,crop,w,h,overlay) {
  const [a,b]=AXES[face],space=[.75,.65,.45];
  // Preserve the usual source fit unless a correction would be clipped. A drag
  // passes its pointer-down scale, so a moving edge never chases a moving lens.
  const span=i=>2*Math.max(crop.half[i]+Math.max(crop.margin,space[i]),
    ...(overlay?.corners??[]).map(p=>Math.abs(p[i])));
  return Math.min((w-2*Math.min(15,w*.08))/span(a),(h-2*Math.min(9,h*.1))/span(b));
}
// Four-argument callers map positive mathematical axes; a viewer can specify its handedness and shared scale.
export function projectionPlan(face,crop,width,height,scale=fitScale(face,crop,width,height),horizontal=1) {
  const [x,y] = AXES[face];
  const a=crop.half[x], b=crop.half[y], cx=width/2, cy=height/2;
  const project=(u,v)=>[cx+horizontal*u*scale,cy-v*scale];
  return {map:p=>project(p[x],p[y]),mapRow:r=>project(r[3+x],r[3+y]),
    box:[cx-a*scale,cy-b*scale,2*a*scale,2*b*scale],axes:[x,y],scale};
}
// The only cached cloud belongs to the active verified frame. Selection remains live during its fetch.
export function createFocusLayer(load,crop,changed) {
  let ctrl=null, frame=null, xyz=null, box=null, data=null, phase='idle';
  const snapshot=()=>({frameId:frame?.timestamp_ns??null,boxId:box?.track_uuid??null,phase,data});
  const emit=()=>changed(snapshot());
  function apply() {
    data=null;
    if (xyz && box) { try { data=crop(xyz,box);phase='ready'; } catch { phase='error'; } }
    emit();
  }
  return {snapshot,
    clear(){ctrl?.abort();ctrl=null;frame=null;xyz=null;box=null;data=null;phase='idle';emit();},
    async open(next,scene){
      ctrl?.abort();const mine=ctrl=new AbortController();frame=next;box=null;xyz=null;data=null;phase='loading';emit();
      try { const verified=await load(next,scene,mine.signal);if(ctrl!==mine)return;xyz=verified;phase='ready';apply(); }
      catch {if(ctrl!==mine)return;xyz=null;data=null;phase='error';emit();}
    },
    select(next){ if(box===next)return;box=next??null;apply(); }
  };
}

const tile=(canvas,face)=>({canvas,face,rect:canvas.getBoundingClientRect()});
// The orthographic silhouette of a cuboid is the convex hull of its projected
// vertices. Its axis-aligned envelope is not a truthful outline after a rotation.
function silhouette(points) {
  const ordered=[...points].sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
  function chain(vertices) {
    const out=[];
    for(const p of vertices){
      while(out.length>1){
        const a=out.at(-2),b=out.at(-1);
        if((b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])>0)break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();return out;
  }
  return [...chain(ordered),...chain(ordered.reverse())];
}
function paintTile({canvas,face,rect:{width:w,height:h}},crop,excluded,level,commonScale,overlay,editing) {
  const ctx=canvas.getContext('2d');if(!ctx||w<16||h<16)return;
  const dpr=Math.min(globalThis.devicePixelRatio||1,2);
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  }
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle=INK.navy;ctx.fillRect(0,0,w,h);
  if(!crop)return;
  const {mapRow,map,box,axes,scale}=projectionPlan(face,crop,w,h,commonScale,AXES[face][2]);
  // Darker context first; each measured row appears once, never filled into a surface.
  for(const inside of [false,true]) {
    ctx.fillStyle=excluded?INK.bare:inside?INK.inside:INK.shell;
    const size=excluded?1.45:inside?1.8:1.3;
    for(const p of crop.points)if(p[6]===inside) {
      const [x,y]=mapRow(p);ctx.fillRect(x-size/2,y-size/2,size,size);
    }
  }
  if(excluded)return;
  ctx.strokeStyle=sourceOutline(level);ctx.lineWidth=1;ctx.strokeRect(...box);
  if(!overlay)return;
  const points=overlay.corners.map(map), xs=points.map(p=>p[0]), ys=points.map(p=>p[1]);
  const l=Math.min(...xs),t=Math.min(...ys),r=Math.max(...xs),b=Math.max(...ys);
  ctx.strokeStyle='#75edcf';ctx.lineWidth=2;ctx.setLineDash([6,4]);
  if(overlay.aligned)ctx.strokeRect(l,t,r-l,b-t);
  else {
    const [first,...rest]=silhouette(points);ctx.beginPath();ctx.moveTo(...first);
    for(const p of rest)ctx.lineTo(...p);
    ctx.closePath();ctx.stroke();
  }
  ctx.setLineDash([]);
  if(!editing || !overlay.aligned)return;
  // sign is outward in CSS pixels; localSide identifies the physical face.
  // Screen right is −Y in front view, and the top of every drawing is +v.
  const edges=[{screen:0,at:l,lo:t,hi:b,sign:-1},{screen:0,at:r,lo:t,hi:b,sign:1},
    {screen:1,at:t,lo:l,hi:r,sign:-1},{screen:1,at:b,lo:l,hi:r,sign:1}];
  for(const edge of edges){
    edge.axis=axes[edge.screen];edge.localSide=edge.sign*(edge.screen===0?AXES[face][2]:-1);
    const mid=(edge.lo+edge.hi)/2;
    const x=edge.screen?mid:edge.at,y=edge.screen?edge.at:mid;
    ctx.fillStyle='#183648';ctx.fillRect(x-4,y-4,8,8);
    ctx.fillStyle='#9bffe3';ctx.fillRect(x-2.75,y-2.75,5.5,5.5);
  }
  return {edges,scale};
}
export function paintFace(canvas,face,crop,excluded=false,level) {
  paintTile(tile(canvas,face),crop,excluded,level);
}
export function paintFaces(canvases,crop,excluded,level,{overlay,editing=false,fixedScale}={}) {
  const tiles=canvases.map(c=>tile(c,c.dataset.face)).filter(t=>t.rect.width>=16&&t.rect.height>=16);
  const scale=fixedScale??(crop?Math.min(...tiles.map(t=>fitScale(t.face,crop,t.rect.width,t.rect.height,excluded?null:overlay))):undefined);
  const hits=new Map();
  for(const t of tiles){
    const view=paintTile(t,crop,excluded,level,scale,overlay,editing);
    if(view)hits.set(t.canvas,view);
  }
  return hits;
}
// Keep the projected target plus some context. Crop bounds never extend beyond the verified image.
// When the target fills an entire image axis, paint with letterboxing rather than stretching.
export function photoWindow(lines, iw, ih, w, h) {
  if(!Array.isArray(lines)||!lines.length||lines.length>12||![iw,ih,w,h].every(n=>Number.isFinite(n)&&n>0))return null;
  if(lines.some(s=>!Array.isArray(s)||s.length!==4||s.some((n,i)=>!Number.isFinite(n)||n<0||n>(i%2?ih:iw))))return null;
  const xs=lines.flatMap(s=>[s[0],s[2]]),ys=lines.flatMap(s=>[s[1],s[3]]);
  const x1=Math.min(...xs),x2=Math.max(...xs),y1=Math.min(...ys),y2=Math.max(...ys);
  // Preserve horizontal street context while keeping all calibrated edges in short/narrow thumbnails.
  const ratio=w/h, ch=Math.max(100,(y2-y1)*1.4,(x2-x1)*1.77/ratio);
  const sw=Math.min(iw,ch*ratio), sh=Math.min(ih,ch);
  return [Math.max(0,Math.min(iw-sw,(x1+x2-sw)/2)),Math.max(0,Math.min(ih-sh,(y1+y2-sh)/2)),sw,sh];
}
export function paintPhotoDetail(canvas, image, lines) {
  const r=canvas.parentElement.getBoundingClientRect(), w=r.width,h=r.height;
  if(![w,h].every(n=>Number.isFinite(n)&&n>0))return false;
  // The normal 1.95:1 thumbnail defines the evidence crop. A hand-resized window
  // fits that same image and its lines, rather than zooming when just one edge moves.
  const crop=photoWindow(lines,image.naturalWidth,image.naturalHeight,1.95,1);if(!crop)return false;
  const d=Math.min(globalThis.devicePixelRatio||1,2);canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
  const ctx=canvas.getContext('2d');if(!ctx)return false;
  const [sx,sy,sw,sh]=crop, scale=Math.min(w/sw,h/sh), left=(w-sw*scale)/2,top=(h-sh*scale)/2;
  ctx.setTransform(d,0,0,d,0,0);ctx.fillStyle=INK.navy;ctx.fillRect(0,0,w,h);
  ctx.drawImage(image,sx,sy,sw,sh,left,top,sw*scale,sh*scale);
  ctx.strokeStyle='#f4fbfb';ctx.lineWidth=Math.max(.9,Math.min(2,3*scale));ctx.beginPath();
  for(const [x1,y1,x2,y2] of lines){ctx.moveTo(left+(x1-sx)*scale,top+(y1-sy)*scale);ctx.lineTo(left+(x2-sx)*scale,top+(y2-sy)*scale);}
  ctx.stroke();
  return true;
}
