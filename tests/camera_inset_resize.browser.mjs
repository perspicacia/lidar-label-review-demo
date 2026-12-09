// Check the in-canvas photo frame itself: opening the full-size image is a different action.
import assert from 'node:assert/strict';
import {watchFaces,openFaces,faceScreen,expectFirstFaces} from './first_screen_faces.browser.mjs';
import {sceneSnapshot} from './scene_selection.browser.mjs';

export async function photoSizeState(p){return p.evaluate(async()=>{
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const $=s=>document.querySelector(s), box=e=>{if(!e)return null;const {left,top,right,bottom,width,height}=e.getBoundingClientRect();return {left,top,right,bottom,width,height};};
  const panel=$('#scene-photo'), handle=$('#camera-resize'), thumb=panel.querySelector('.photo-thumb'),r=box(handle);
  const detail=$('#camera-detail'), preview=$('#camera-preview'), shown=detail.hidden?(preview.hidden?null:preview):detail;
  const active=r&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
  return {frame:$('#object-views').dataset.frame,selection:$('#object-views').dataset.box,progress:$('#progress').textContent,
    phase:$('#saved-state').dataset.phase,scroll:[scrollX,scrollY],open:panel.open,corner:panel.dataset.corner,
    card:box(panel),imageFrame:box(thumb),cloud:box($('#cloud')),handle:r,handleName:handle?.getAttribute('aria-label')||handle?.textContent.trim()||'',
    hit:!!handle&&(handle===active||handle.contains(active)),dialog:$('#camera-dialog').open,
    sourceEdges:Number(detail.dataset.edges||0),ref:!$('#camera-reference').hidden,overview:$('#show-overview').getAttribute('aria-pressed'),
    photo:shown && {id:shown.id,fit:getComputedStyle(shown).objectFit,draw:shown===detail?window.insetPhotoDraw:null},
    snapshot:{writes:window.locQA.writes,net:window.locQA.netWrites,errors:window.locQA.errors}};
});}

export function expectHandle(s){
  assert.ok(s.handle,'the inline front-photo window needs its own visible size control, separate from 크게 보기');
  assert.ok(s.handle.width>=44&&s.handle.height>=44&&s.hit,'the window control must be reachable by touch');
  assert.match(s.handleName,/크기/);assert.match(s.handleName,/사진/);
}
export async function openSize(p,url,size){
  await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:`(${function(){
    if ('insetPhotoDraw' in window) return;
    window.insetPhotoDraw=null;
    const proto=CanvasRenderingContext2D.prototype, draw=proto.drawImage;
    proto.drawImage=function(image,...args){
      if(this.canvas.id==='camera-detail' && image.id==='camera-preview') window.insetPhotoDraw=args;
      return draw.call(this,image,...args);
    };
  }.toString()})()`});
  await watchFaces(p);await openFaces(p,url,size);await p.waitForFunction(()=>['matched','reference'].includes(document.querySelector('#scene-photo')?.dataset.sync));
  const s=await photoSizeState(p);expectHandle(s);return s;
}

function onlyPhoto(before,after){
  for(const field of ['frame','selection','progress','phase','scroll','open','dialog','sourceEdges','ref','overview','cloud'])assert.deepEqual(after[field],before[field],`resizing the photo must not change ${field}`);
  assert.deepEqual(after.snapshot,{writes:[],net:[],errors:[]});
  const {card:c,cloud:v}=after;assert.ok(c.left>=v.left-.6&&c.top>=v.top-.6&&c.right<=v.right+.6&&c.bottom<=v.bottom+.6,'the entire camera card remains inside the scene');
  assert.equal(after.photo?.id,before.photo?.id,'same visible photo surface');
  if(after.ref) assert.equal(after.photo,null,'a resize must not reveal an unopened reference');
  else assert.equal(after.photo?.fit,'contain','fit the photo itself without stretching the displayed surface');
  if(after.sourceEdges){
    const draw=after.photo?.draw;assert.equal(draw?.length,8,'observe the actual source and destination of the photo paint');
    assert.deepEqual(draw.slice(0,4),before.photo.draw.slice(0,4),'keep the original evidence crop');
    const [,,sw,sh,x,y,w,h]=draw, frame=after.imageFrame;
    assert.ok(sw>0 && sh>0 && Math.abs(w/sw-h/sh)<.000001,'the painted camera pixels have one scale on both axes');
    const scale=Math.min(frame.width/sw,frame.height/sh);
    for(const [got,wanted] of [[w,sw*scale],[h,sh*scale],[x,(frame.width-w)/2],[y,(frame.height-h)/2]])
      assert.ok(Math.abs(got-wanted)<.6,`fit and center the crop in the current thumbnail: ${got} vs ${wanted}`);
  }
}

// The outer window, unlike the image painted inside it, has independently adjustable axes.
export function expectWidthOnly(before,after){
  const floor=after.card.height-after.imageFrame.height+44;
  const height=Math.min(after.cloud.height-12,Math.max(before.card.height,floor));
  assert.ok(after.imageFrame.height>=43.9,'keep a 44px thumbnail below the header and above the caption');
  assert.ok(Math.abs(after.card.height-height)<.1,`width input changed the window height: ${before.card.height} → ${after.card.height} (floor ${floor})`);
}
export async function keyboardPhoto(p,url,size){
  const a=await openSize(p,url,size), source=await sceneSnapshot(p);
  await p.press('#camera-resize','ArrowRight');const b=await photoSizeState(p);onlyPhoto(a,b);expectWidthOnly(a,b);
  assert.ok(b.card.width>a.card.width+2,'enlarge the in-scene photo, not the image modal');
  await p.press('#camera-resize','ArrowLeft');const c=await photoSizeState(p);onlyPhoto(a,c);expectWidthOnly(b,c);assert.ok(c.card.width<b.card.width-2,'shrink the in-scene photo');
  await p.press('#camera-resize','Home');const restored=await photoSizeState(p);onlyPhoto(a,restored);
  for(const axis of ['width','height'])assert.ok(Math.abs(restored.card[axis]-a.card[axis])<.1,`return to responsive ${axis}`);
  let belowDefault=null;
  if(a.card.width>94){await p.press('#camera-resize','ArrowLeft');const small=await photoSizeState(p);onlyPhoto(a,small);expectWidthOnly(restored,small);
    assert.ok(small.card.width<a.card.width-2,'it must be possible to shrink an untouched normal-size window');belowDefault=small.card.width;await p.press('#camera-resize','Home');}
  const end=await sceneSnapshot(p);assert.deepEqual(end.trace.source,source.trace.source);expectFirstFaces(await faceScreen(p),{initial:false});
  return {size,default:a.card.width,larger:b.card.width,smaller:c.card.width,belowDefault,restored:restored.card.width,writes:restored.snapshot.writes};
}

async function pointerDrag(p,dx,touch){
  const a=await photoSizeState(p);expectHandle(a);const sign=a.corner?.endsWith('r')?-1:1;
  const start={x:a.handle.left+a.handle.width/2,y:a.handle.top+a.handle.height/2};
  if(touch)await p.cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  try{
    if(touch)await p.cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});
    else {await p.mouse.move(start.x,start.y);await p.mouse.down();}
    for(const t of [.35,.7,1]){
      const x=start.x+sign*dx*t;
      if(touch)await p.cdp('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:start.y}]});else await p.mouse.move(x,start.y);
    }
    const held=await photoSizeState(p);assert.equal(held.corner,a.corner,'no corner switch underneath an active drag');
  }finally{
    if(touch){await p.cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await p.cdp('Emulation.setTouchEmulationEnabled',{enabled:false});}
    else await p.mouse.up();
  }
  return photoSizeState(p);
}
export async function dragPhoto(p,url,size,{touch=false,delta=32}={}){
  const a=await openSize(p,url,size),source=await sceneSnapshot(p);const b=await pointerDrag(p,delta,touch);onlyPhoto(a,b);
  assert.ok(b.card.width>a.card.width+4,'drag toward free space to enlarge the actual frame');
  const c=await pointerDrag(p,-delta,touch);onlyPhoto(a,c);assert.ok(c.card.width<b.card.width-4,'drag back to shrink the frame');
  const end=await sceneSnapshot(p);assert.deepEqual(end.trace.source,source.trace.source,'dragging the photo must not drag the cloud');
  expectFirstFaces(await faceScreen(p),{initial:false});return {size,touch,from:a.card.width,to:b.card.width,back:c.card.width,writes:c.snapshot.writes};
}

async function visibleControl(p,sel){return p.evaluate(s=>{const e=document.querySelector(s),r=e?.getBoundingClientRect();return !!e&&r.width>0&&r.height>0&&getComputedStyle(e).visibility!=='hidden';},sel);}
async function pressVisible(p,sel,touch){
  const point=await p.evaluate(s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,hit=document.elementFromPoint(x,y);return {x,y,w:r.width,h:r.height,ok:e===hit||e.contains(hit),enabled:!e.disabled};},sel);
  assert.ok(point?.ok&&point.enabled&&point.w>=44&&point.h>=44,`${sel} must be a reachable, enabled 44px target`);
  if(touch){await p.cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});try{await p.cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y}]});await p.cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}finally{await p.cdp('Emulation.setTouchEmulationEnabled',{enabled:false});}}
  else await p.mouse.click(point.x,point.y);
}
async function chooseSize(p,sel,touch){
  if(!await visibleControl(p,sel))await pressVisible(p,'#camera-resize',touch);
  await p.waitForFunction(s=>{const e=document.querySelector(s);return e?.getBoundingClientRect().height>0;},sel);
  await pressVisible(p,sel,touch);
}
// A real double tap can land on a cloud box if the menu is revealed in one corner
// and its first deferred layout moves it to another. Check the published hit target,
// not just a later rectangle after a layout-frame wait.
export async function stablePhotoMenu(p,url,size){
  const a=await openSize(p,url,size);
  await p.evaluate(()=>document.querySelector('#camera-resize').addEventListener('click',()=>{
    const b=document.querySelector('#camera-size-larger').getBoundingClientRect();
    window.locQA.photoMenuPoint=[b.left+b.width/2,b.top+b.height/2];
  },{once:true}));
  await pressVisible(p,'#camera-resize',true);
  await photoSizeState(p);
  const hit=await p.evaluate(()=>{const [x,y]=window.locQA.photoMenuPoint;return document.elementFromPoint(x,y)?.closest('button')?.id||'';});
  assert.equal(hit,'camera-size-larger','the first exposed size choice must remain under the next tap');
  await pressVisible(p,'#camera-size-larger',true);const b=await photoSizeState(p);onlyPhoto(a,b);expectWidthOnly(a,b);assert.ok(b.card.width>a.card.width+2);
  return {size,default:a.card.width,larger:b.card.width,writes:b.snapshot.writes};
}
// Repeat the same physical press; a locator that follows a moving button hides stray cloud picks.
export async function repeatPhotoTap(p,url,size){
  const a=await openSize(p,url,size);await pressVisible(p,'#camera-resize',true);
  const id='camera-size-smaller';const point=await p.evaluate(id=>{const b=document.getElementById(id).getBoundingClientRect(),right=document.querySelector('#scene-photo').dataset.corner.endsWith('r');return {x:right?b.left+7:b.right-7,y:b.top+7};},id);
  const widths=[];let previous=a;await p.cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  try{
    for(let n=0;n<2;n++){
      await p.cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});await p.cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      const s=await photoSizeState(p);onlyPhoto(a,s);expectWidthOnly(previous,s);previous=s;widths.push(s.card.width);
      const hit=await p.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('button')?.id||'',point);
      assert.equal(hit,id,'shrinking the photo must leave the same screen point on the same button');
    }
    assert.ok(widths[0]<a.card.width&&widths[1]<=widths[0]);return {size,from:a.card.width,widths,point,writes:(await photoSizeState(p)).snapshot.writes};
  }finally{await p.cdp('Emulation.setTouchEmulationEnabled',{enabled:false});}
}
export async function choosePhotoSize(p,url,size,{touch=false}={}){
  const a=await openSize(p,url,size);await chooseSize(p,'#camera-size-larger',touch);const b=await photoSizeState(p);onlyPhoto(a,b);expectWidthOnly(a,b);assert.ok(b.card.width>a.card.width+2);
  if(await visibleControl(p,'#camera-size-smaller'))await p.keyboard.press('Escape');
  await p.click('#scene-photo-toggle');await p.waitForFunction(()=>!document.querySelector('#scene-photo').open);
  assert.equal(await visibleControl(p,'#camera-resize'),false,'the folded photo has no live resize control');
  await p.press('#scene-photo-toggle','Enter');const reopened=await photoSizeState(p);onlyPhoto(a,reopened);assert.ok(['width','height'].every(k=>Math.abs(reopened.card[k]-b.card[k])<.1),'folding retains both chosen dimensions');
  await chooseSize(p,'#camera-size-smaller',touch);const c=await photoSizeState(p);onlyPhoto(a,c);expectWidthOnly(reopened,c);assert.ok(c.card.width<b.card.width-2);
  await chooseSize(p,'#camera-size-larger',touch);await chooseSize(p,'#camera-size-reset',touch);const d=await photoSizeState(p);onlyPhoto(a,d);assert.ok(Math.abs(d.card.width-a.card.width)<1);
  return {size,touch,from:a.card.width,to:b.card.width,reopened:reopened.card.width,back:d.card.width,writes:d.snapshot.writes};
}

export async function boundedPhoto(p,url,size){
  const a=await openSize(p,url,size),start=await sceneSnapshot(p);let previous=a.card.width,max=null;
  for(let i=0;i<64;i++){
    await p.press('#camera-resize','ArrowRight');const s=await photoSizeState(p);onlyPhoto(a,s);
    if(Math.abs(previous-s.card.width)<.5){max=s;break;}previous=s.card.width;
  }
  assert.ok(max&&max.card.width>a.card.width+2,'enlargement must stop at a safe maximum');
  const scene=await sceneSnapshot(p),c=max.card,l=scene.labelRect;
  assert.ok(l.x+l.width<=c.left||l.x>=c.right||l.y+l.height<=c.top||l.y>=c.bottom,'do not hide the selected label behind the enlarged camera');
  const x=scene.cloud.x+scene.anchor[0],y=scene.cloud.y+scene.anchor[1];assert.ok(x<c.left||x>c.right||y<c.top||y>c.bottom,'the selected real anchor stays exposed');
  assert.deepEqual(scene.trace.source,start.trace.source);
  await p.press('#camera-resize','Home');const restored=await photoSizeState(p);onlyPhoto(a,restored);assert.ok(Math.abs(restored.card.width-a.card.width)<1);
  return {size,from:a.card.width,max:max.card.width,back:restored.card.width,writes:restored.snapshot.writes};
}
