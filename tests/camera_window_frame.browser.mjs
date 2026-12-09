// Physical window-border drags. Never dispatch DOM events at a resize control: that can
// pass even with an invisible/misplaced handle or a release landing on a different box.
import assert from 'node:assert/strict';
import {openSize,photoSizeState} from './camera_inset_resize.browser.mjs';
import {sceneSnapshot,assertAttached} from './scene_selection.browser.mjs';
import {faceScreen,expectFirstFaces} from './first_screen_faces.browser.mjs';

const near=(a,b,label,tol=1)=>assert.ok(Math.abs(a-b)<=tol,`${label}: expected ${b}, got ${a}`);
const sides=['left','top','right','bottom'];
const fixedReview=['selection','frame','phase','progress','overview','sourceEdges','dialog','open','scroll','cloud'];
function sameReview(a,b){
  fixedReview.forEach(k=>assert.deepEqual(b[k],a[k],k));
  assert.deepEqual(b.snapshot,{writes:[],net:[],errors:[]});
}
function within(b){const c=b.card,v=b.cloud;assert.ok(c.left>=v.left-1&&c.top>=v.top-1&&c.right<=v.right+1&&c.bottom<=v.bottom+1,'window fits actual scene');}
function rectMoved(a,b,edge,dx,dy){
  const shifts={left:edge.includes('w')?dx:0,top:edge.includes('n')?dy:0,right:edge.includes('e')?dx:0,bottom:edge.includes('s')?dy:0};
  for(const side of sides) near(b[side],a[side]+shifts[side],edge+' '+side);
}
async function watchPhotoDraw(p){
  await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:`(${function(){
    const proto=CanvasRenderingContext2D.prototype,draw=proto.drawImage;
    proto.drawImage=function(image,...args){if(this.canvas?.id==='camera-detail'&&args.length===8)window.photoDrawQA=args;return draw.call(this,image,...args);};
  }.toString()})()`});
}
async function paint(p,a,beforeCrop){
  const d=await p.evaluate(()=>window.photoDrawQA);assert.equal(d?.length,8,'actual decoded source painted');
  const [,,sw,sh,x,y,w,h]=d, t=a.imageFrame;
  assert.deepEqual(d.slice(0,4),beforeCrop??d.slice(0,4),'same region of the actual camera');
  near(w/sw,h/sh,'uniform sensor-photo scale',.0001);
  near(x,(t.width-w)/2,'horizontal fit');near(y,(t.height-h)/2,'vertical fit');
  assert.ok(Math.min(t.width-w,t.height-h)>=-1&&Math.min(t.width-w,t.height-h)<=1,'image is contained, not clipped or a stale paint');return d.slice(0,4);
}
async function start(p,url,size){
  await watchPhotoDraw(p);const a=await openSize(p,url,size);
  await p.waitForFunction(()=>document.querySelector('#camera-detail').dataset.edges==='12'&&window.photoDrawQA?.length===8);
  return {a,source:await sceneSnapshot(p),crop:await paint(p,a)};
}
// Use a physical point 2px inside the border; do not seek a button in the header.
export async function borderDrag(p,edge,dx,dy,{touch=false,end='up',check=true}={}){
  const a=await photoSizeState(p),c=a.card;
  const x=edge.includes('w')?c.left+2:edge.includes('e')?c.right-2:c.left+c.width/2;
  const y=edge.includes('n')?c.top+2:edge.includes('s')?c.bottom-2:c.top+c.height/2;
  const hit=await p.evaluate(([x,y])=>{const n=document.elementFromPoint(x,y);return [n?.dataset.photoEdge,getComputedStyle(n).cursor];},[x,y]);
  assert.equal(hit[0],edge,'the visible border really receives input');assert.match(hit[1],/resize$/);
  const touchEvent=(type,px,py)=>p.cdp('Input.dispatchTouchEvent',{type,touchPoints:px==null?[]:[{x:px,y:py,radiusX:2,radiusY:2,id:1}]});
  if(touch) await p.cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  let down=false;
  try{
    if(touch) await touchEvent('touchStart',x,y);else{await p.mouse.move(x,y);await p.mouse.down();}down=true;
    for(const moment of [.5,1]){
      if(touch) await touchEvent('touchMove',x+dx*moment,y+dy*moment);else await p.mouse.move(x+dx*moment,y+dy*moment);
      const held=await photoSizeState(p);sameReview(a,held);within(held);if(check)rectMoved(c,held.card,edge,dx*moment,dy*moment);
    }
    if(end==='escape') await p.keyboard.press('Escape');
    if(touch) await touchEvent(end==='cancel'?'touchCancel':'touchEnd');else await p.mouse.up();down=false;
    const b=await photoSizeState(p);sameReview(a,b);within(b);
    if(end!=='up')sides.forEach(k=>near(b.card[k],c[k],'cancel '+k));else if(check)rectMoved(c,b.card,edge,dx,dy);
    assert.ok(await p.evaluate(()=>document.getElementById('camera-size-controls').hidden),'a release on the frame is not a menu click');return b;
  }finally{
    if(down){if(touch)await touchEvent('touchCancel');else await p.mouse.up();}
    if(touch)await p.cdp('Emulation.setTouchEmulationEnabled',{enabled:false});
  }
}
export async function exerciseFrame(p,url,size,{touch=false,all=false}={}){
  const {a,source,crop}=await start(p,url,size),h=a.corner.endsWith('l')?'e':'w',v=a.corner.startsWith('t')?'s':'n';
  const sx=h==='e'?1:-1,sy=v==='s'?1:-1;const seq=all?['n','e','s','w','nw','ne','sw','se']:[h,v,v+h];const results=[];
  for(const edge of seq){
    // Dock-facing borders first shrink inwards; the other ones have room to grow.
    const dx=/[we]/.test(edge)?sx*16:0,dy=/[ns]/.test(edge)?sy*10:0;
    const b=await borderDrag(p,edge,dx,dy,{touch});await paint(p,b,crop);
    results.push({edge,dx,dy,width:b.card.width,height:b.card.height});
    const back=await borderDrag(p,edge,-dx,-dy,{touch});await paint(p,back,crop);
    for(const k of sides)near(back.card[k],a.card[k],edge+' round trip '+k);
  }
  const grown=await borderDrag(p,v+h,sx*22,sy*18,{touch});await paint(p,grown,crop);
  await borderDrag(p,v+h,-sx*12,-sy*14,{touch,end:touch?'cancel':'escape'});
  await p.click('#scene-photo-toggle');await p.waitForFunction(()=>!document.getElementById('scene-photo').open);
  assert.ok(await p.evaluate(()=>[...document.querySelectorAll('[data-photo-edge]')].every(e=>!e.getBoundingClientRect().width)));
  await p.press('#scene-photo-toggle','Enter');await p.waitForFunction(()=>document.getElementById('camera-detail').dataset.edges==='12');
  const reopened=await photoSizeState(p);sameReview(a,reopened);for(const k of sides)near(reopened.card[k],grown.card[k],'reopened '+k);
  await p.press('#camera-resize','Home');const back=await photoSizeState(p);sameReview(a,back);for(const k of sides)near(back.card[k],a.card[k],'reset '+k);
  const scene=await sceneSnapshot(p);assertAttached(scene);assert.deepEqual(scene.trace.source,source.trace.source);
  assert.deepEqual([scene.size,scene.sourceSize,scene.inside,scene.shell],[source.size,source.sourceSize,source.inside,source.shell]);
  expectFirstFaces(await faceScreen(p),{initial:false});
  return {size,touch,initial:[a.card.width,a.card.height],results,reopened:[reopened.card.width,reopened.card.height],reset:[back.card.width,back.card.height],writes:scene.trace.writes};
}

export async function exerciseWindowLimits(p,url,size){
  const {a,source,crop}=await start(p,url,size),h=a.corner.endsWith('l')?'e':'w',v=a.corner.startsWith('t')?'s':'n';
  const sx=h==='e'?1:-1,sy=v==='s'?1:-1;
  const max=await borderDrag(p,v+h,sx*a.cloud.width,sy*a.cloud.height,{check:false});within(max);
  assert.ok(max.card.width>a.card.width+3 && max.card.height>a.card.height+3);
  assert.ok(max.card.width<=(a.cloud.width-12)/2+1,'leave half the point scene clear');await paint(p,max,crop);
  const g=await sceneSnapshot(p),c=max.card,l=g.labelRect;
  assertAttached(g);assert.deepEqual(g.trace.source,source.trace.source);
  const px=g.cloud.x+g.anchor[0],py=g.cloud.y+g.anchor[1];
  assert.ok(px<c.left||px>c.right||py<c.top||py>c.bottom,'selected source anchor exposed');
  assert.ok(l.x+l.width<=c.left||l.x>=c.right||l.y+l.height<=c.top||l.y>=c.bottom,'selected name exposed');
  const min=await borderDrag(p,v+h,-sx*a.cloud.width,-sy*a.cloud.height,{check:false});within(min);await paint(p,min,crop);
  assert.ok(min.card.width>=92 && min.card.width<max.card.width-3 && min.imageFrame.height>=43.9,'fold, original and photo stay usable at minimum');
  const fits=await p.evaluate(()=>{const g=document.getElementById('scene-photo').getBoundingClientRect();return ['scene-photo-toggle','camera-expand','photo-evidence'].every(id=>{const r=document.getElementById(id).getBoundingClientRect();return r.width>0&&r.height>0&&r.top>=g.top-1&&r.bottom<=g.bottom+1});});assert.ok(fits,'minimum window still contains its controls and caption');
  await p.press('#camera-resize','Home');const back=await photoSizeState(p);sameReview(a,back);
  return {size,min:[min.card.width,min.card.height],max:[max.card.width,max.card.height],thumb:min.imageFrame.height,writes:back.snapshot.writes};
}
