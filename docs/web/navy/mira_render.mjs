// All distances are in ego-frame metres. Only the lens and its screen origin use CSS pixels.
import { boxCorners, cameraBasis, moveCamera } from './core.mjs?v=2401';

// Same metre floor as wheel/pinch/key zoom (controls are owned by the workstation).
export const MIN_CAMERA_DISTANCE = 2;
export const INK = Object.freeze({navy:'#10223b',inside:'#e7eeea',context:'#4b5e6b',
  shell:'#83929d',bare:'#a8b5bc',neighbor:'#435361',corner:'#fff6e8'});
const TRIAGE_INK = Object.freeze({blue:'#8cde7a',orange:'#efab65',red:'#f37d89'});
export const sourceOutline = level => TRIAGE_INK[level] ?? '#c6d5e4';
export const EDGES = Array.from({length:8},(_,i)=>[1,2,4].filter(bit=>i<(i^bit)).map(bit=>[i,i^bit])).flat();
const FACES = [[0,1,3,2],[4,5,7,6],[0,2,6,4],[1,3,7,5],[0,1,5,4],[2,3,7,6]];

// A valid, manually entered rotation can be rounded. Draw it as a rotation,
// just as the orthographic views do, without rewriting the saved quaternion.
export function proposalWireCorners(box) {
  const {qw,qx,qy,qz}=box, norm=Math.hypot(qw,qx,qy,qz);
  return boxCorners({...box,qw:qw/norm,qx:qx/norm,qy:qy/norm,qz:qz/norm},true);
}

function sourceAxes({qw:w,qx:x,qy:y,qz:z}) {
  const k=2/(w*w+x*x+y*y+z*z);
  return [[1-k*(y*y+z*z), k*(x*y+w*z), k*(x*z-w*y)],
    [k*(x*y-w*z), 1-k*(x*x+z*z), k*(y*z+w*x)],
    [k*(x*z+w*y), k*(y*z-w*x), 1-k*(x*x+y*y)]];
}
const dot = (v,x,y,z) => v[0]*x+v[1]*y+v[2]*z;

function worldBasis(camera) {
  const base=cameraBasis(camera), axes=camera.axes;
  if (!axes) return base; // Overview uses the original ego world-up orbit.
  const lift = v => v.map((_,i)=>axes[0][i]*v[0]+axes[1][i]*v[1]+axes[2][i]*v[2]);
  const forward=lift(base.forward), {target,distance}=camera;
  return {forward,right:lift(base.right),up:lift(base.up),position:{x:target.x-forward[0]*distance,
    y:target.y-forward[1]*distance,z:target.z-forward[2]*distance}};
}

function projector(basis,focal,cx,cy) {
  const {position,right,up,forward}=basis;
  function xyz(x,y,z) {
    const dx=x-position.x,dy=y-position.y,dz=z-position.z,depth=dot(forward,dx,dy,dz);
    if(depth<.25)return null;
    return {x:cx+dot(right,dx,dy,dz)*focal/depth,y:cy-dot(up,dx,dy,dz)*focal/depth,depth};
  }
  return {basis,focal,xyz,point:p=>xyz(p.x,p.y,p.z)};
}

export function fitSourceCamera(box) {
  const axes=sourceAxes(box), {tx_m:x,ty_m:y,tz_m:z}=box;
  // Project the actual direction to the sensor into the source box's floor, then raise the eye.
  const sx=dot(axes[0],-x,-y,-z), sy=dot(axes[1],-x,-y,-z);
  const camera={target:{x,y,z},axes,yaw:Math.hypot(sx,sy)>1e-9?Math.atan2(sy,sx):Math.PI/4,
    elevation:Math.atan(.52),distance:Math.max(MIN_CAMERA_DISTANCE,2.75*Math.hypot(box.length_m,box.width_m,box.height_m))};
  const projected=boxCorners(box,true).map(projector(worldBasis(camera),1,0,0).point);
  const xs=projected.map(p=>p.x),ys=projected.map(p=>p.y);
  camera.fit={left:Math.min(...xs),right:Math.max(...xs),top:Math.min(...ys),bottom:Math.max(...ys)};
  return camera;
}

export function sceneProjection(camera,w,h,offsetY=0) {
  let cx=w/2,cy=h/2,focal=Math.min(w,h)*1.12;
  if(camera.fit) {
    const {left,right,top,bottom}=camera.fit;
    cx+=Math.min(w*.03,h*.08);cy=h*.52;
    // Re-fit the lens to the viewport, not the live pose: drag/zoom must not auto-recenter.
    focal=Math.min(.78*w/(right-left),.71*h/(bottom-top),
      (cx-.04*w)/-left,(.96*w-cx)/right,(cy-.04*h)/-top,(.96*h-cy)/bottom);
  }
  return projector(worldBasis(camera),focal,cx,cy+offsetY);
}

// An untouched whole-scene view can follow the lower editor fields only through
// empty space. Keep every measured return AND every original cuboid corner in view.
export function overviewScrollRoom(scene,camera,w,h) {
  const view=sceneProjection(camera,w,h);let bottom=-Infinity;
  const include=p=>{if(p && Number.isFinite(p.y))bottom=Math.max(bottom,p.y);};
  for(const row of scene.points??[]) {
    if(!Array.isArray(row))continue;
    const [x,y,z]=row;
    if(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))include(view.xyz(x,y,z));
  }
  for(const box of scene.publisher_boxes??[])for(const p of boxCorners(box,true))include(view.point(p));
  return bottom===-Infinity?0:Math.max(0,.95*h-bottom);
}

export function fitSceneOverview(scene,w,h) {
  if(!scene || !Number.isFinite(w) || !Number.isFinite(h) || w<=0 || h<=0)return null;
  const camera={target:{x:0,y:0,z:0},yaw:-2.25,elevation:.48,distance:0};
  const {basis:{right,up,forward},focal}=sceneProjection(camera,w,h);
  const slopeX=.45*w/focal,slopeY=.45*h/focal; // Half-viewport at unit depth, less the 5% margins.
  let loX=-Infinity,hiX=Infinity,loY=-Infinity,hiY=Infinity,near=Infinity,far=-Infinity;
  function include(x,y,z) {
    if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z))return;
    const u=dot(right,x,y,z),v=dot(up,x,y,z),d=dot(forward,x,y,z);
    loX=Math.max(loX,u-slopeX*d);hiX=Math.min(hiX,u+slopeX*d);
    loY=Math.max(loY,v-slopeY*d);hiY=Math.min(hiY,v+slopeY*d);
    near=Math.min(near,d);far=Math.max(far,d);
  }
  for(const row of scene.points ?? [])include(row?.[0],row?.[1],row?.[2]);
  for(const box of scene.publisher_boxes ?? []) {
    if(box)for(const p of boxCorners(box,true))include(p.x,p.y,p.z);
  }
  if(near===Infinity)return null;
  // Moving the eye back by b widens each allowed centre interval by b*slope on both ends.
  const back=Math.max((loX-hiX)/(2*slopeX),(loY-hiY)/(2*slopeY),1-near);
  const u=(loX+hiX)/2,v=(loY+hiY)/2,mid=(near+far)/2;
  // Pivot at the scene's middle depth so subsequent orbit/zoom keeps a useful target.
  for(const [i,key] of ['x','y','z'].entries())camera.target[key]=u*right[i]+v*up[i]+mid*forward[i];
  // Keep boundary points inside even after the world-space eye is rounded and reprojected.
  const roundoff=16*Number.EPSILON*Math.max(1,Math.abs(back),Math.abs(mid),Math.abs(u),Math.abs(v));
  camera.distance=back+mid+roundoff;
  return camera;
}

export function moveSceneCamera(camera,dx,dy,w,h,mode) {
  if(!camera.fit || mode==='orbit')return moveCamera(camera,dx,dy,w,h,mode);
  const {basis:{right,up},focal}=sceneProjection(camera,w,h),target={...camera.target};
  const metresPerPixel=camera.distance/focal;
  for(const [i,k] of ['x','y','z'].entries())target[k]+=(-right[i]*dx+up[i]*dy)*metresPerPixel;
  return {...camera,target};
}

// Physical context window in the ORIGINAL cuboid axes. Never resample or move measured rows.
export function focusNeighborhood(box) {
  const [a,b,c]=sourceAxes(box);
  const hx=box.length_m/2,hy=box.width_m/2,hz=box.height_m/2;
  return {
    nearbyBox:other=>Math.hypot(other.tx_m-box.tx_m,other.ty_m-box.ty_m)<=12,
    contains(x,y,z,sourceOnly=false){
      const dx=x-box.tx_m,dy=y-box.ty_m,dz=z-box.tz_m;
      const lx=Math.abs(dot(a,dx,dy,dz)),ly=Math.abs(dot(b,dx,dy,dz)),lz=Math.abs(dot(c,dx,dy,dz));
      return sourceOnly ? lx<=hx && ly<=hy && lz<=hz : lx<16 && ly<14 && lz<3.8;
    },
  };
}
const onCanvas=(p,w,h)=>p && p.x>=-2 && p.x<=w+2 && p.y>=-2 && p.y<=h+2;

export function sampleProjection(view,row,w,h,region,crop) {
  if(!Array.isArray(row)||row.length<3)return null;
  const [x,y,z]=row;
  const p=view.xyz(x,y,z);
  if(!onCanvas(p,w,h))return null;
  if(region) {
    // Until the verified crop takes over, only the selected source cuboid may bypass the context cutoff.
    const near=p.depth<=2;
    if((near&&crop)||!region.contains(x,y,z,near))return null;
  }
  return crop?.containsWorld(x,y,z)?null:p;
}

export function paintCropRows(ctx,view,w,h,crop,inside,excluded) {
  if(!crop)return;
  ctx.fillStyle=excluded?INK.bare:inside?INK.inside:INK.context;
  const radius=excluded ? .8 : inside ? 1.12 : .65;
  let count=0;
  ctx.beginPath();
  for(const row of crop.points) {
    if(row[6]!==inside)continue;
    const p=view.xyz(row[0],row[1],row[2]);if(!onCanvas(p,w,h))continue;
    ctx.moveTo(p.x+radius,p.y);ctx.arc(p.x,p.y,radius,0,2*Math.PI);
    if(++count===512){ctx.fill();ctx.beginPath();count=0;}
  }
  if(count)ctx.fill();
}

// Return precisely the drawn source segments/faces; corners are also the mark anchors.
export function paintSourceWire(ctx,box,corners,selected,region) {
  if(!selected && region && (!region.nearbyBox(box)||corners.some(p=>!p||p.depth<3)))return null;
  const hits=[],faces=[],id=box.track_uuid;
  ctx.strokeStyle=!selected&&region ? INK.neighbor : sourceOutline(box.triage?.level);
  ctx.globalAlpha=1;
  ctx.lineWidth=selected ? 1.5 : region ? .8 : 1.4;
  ctx.beginPath();
  for(const [i,j] of EDGES) {
    const a=corners[i],b=corners[j];if(!a||!b)continue;
    ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);hits.push({id,a,b,selected});
  }
  ctx.stroke();
  if(!hits.length)return null;
  for(const indices of FACES) {
    const polygon=indices.map(i=>corners[i]);if(polygon.some(p=>!p))continue;
    faces.push({id,polygon,depth:polygon.reduce((sum,p)=>sum+p.depth,0)/polygon.length});
  }
  if(selected&&region) {
    ctx.fillStyle=INK.corner;ctx.beginPath();
    for(const c of corners)if(c)ctx.rect(c.x-1.25,c.y-1.25,2.5,2.5);
    ctx.fill();
  }
  return {hits,faces};
}
