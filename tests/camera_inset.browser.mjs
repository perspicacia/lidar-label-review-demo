// Read-only browser checks. Pass an owned QA page, the two real entry URLs and measured pre-inset dimensions.
import assert from 'node:assert/strict';
import {watchScene,sceneSnapshot,assertAttached} from './scene_selection.browser.mjs';
const ready=async p=>p.waitForFunction(()=>document.querySelector('#object-views')?.dataset.state==='ready',undefined,{timeout:40000});
export async function openScreen(p,url,w,h){
  await watchScene(p);await p.cdp('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:w<500});
  await p.goto('about:blank');await p.goto(url);await ready(p);
}
export async function insetState(p){return p.evaluate(async()=>{
  await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const $=s=>document.querySelector(s), rect=el=>{const {left,top,right,bottom,width,height}=el.getBoundingClientRect();return {left,top,right,bottom,width,height};};
  const cloud=$('#cloud'),panel=$('#scene-photo'),image=$('#camera-preview'),detail=$('#camera-detail');
  return {inside:!!panel&&cloud.parentElement.contains(panel),open:panel?.open,corner:panel?.dataset.corner,cloud:rect(cloud),card:panel?rect(panel):null,
    buffer:[cloud.width,cloud.height],summary:panel?rect($('#scene-photo-toggle')):null,ink:panel?getComputedStyle($('#scene-photo-toggle')).color:null,paper:panel?getComputedStyle(panel).backgroundColor:null,inspector:rect($('#inspector')),heading:rect($('#selected-heading')),
    reference:!!$('#camera-reference')&&!$('#camera-reference').hidden,image:!image.hidden,natural:image.naturalWidth,
    crop:!detail.hidden,edges:Number(detail.dataset.edges||0),cropBox:detail.dataset.box,frame:$('#object-views').dataset.frame,box:$('#object-views').dataset.box,
    sync:panel?.dataset.sync,status:$('#camera-status').textContent,progress:$('#progress').textContent,
    overflow:document.documentElement.scrollWidth>innerWidth+1,writes:locQA.writes,net:locQA.netWrites,errors:locQA.errors};
});}
function sameReview(a,b){assert.deepEqual([b.frame,b.box,b.progress],[a.frame,a.box,a.progress]);assert.deepEqual([b.writes,b.net,b.errors],[[],[],[]]);}
export async function checkInset(p,url,baseline,{flow=false}={}){
  const {w,h,canvas:old}=baseline;await openScreen(p,url,w,h);let s=await insetState(p);
  assert.ok(s.inside,'use the actual in-scene camera, not an adjacent/outside thumbnail');
  await p.waitForFunction(()=>document.querySelector('#scene-photo')?.dataset.sync==='matched'&&!document.querySelector('#camera-detail').hidden,undefined,{timeout:30000});s=await insetState(p);
  assert.equal(s.open,true);assert.equal(s.edges,12);assert.equal(s.cropBox,s.box);assert.equal(s.natural,1550);
  const luminance=rgb=>rgb.match(/[\d.]+/g).slice(0,3).map(v=>v/255).reduce((sum,v,j)=>sum+[.2126,.7152,.0722][j]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4),0);
  const lum=[luminance(s.ink),luminance(s.paper)].sort((a,b)=>a-b);assert.ok((lum[1]+.05)/(lum[0]+.05)>=4.5,'camera summary needs legible contrast');
  const c=s.cloud,i=s.card;assert.ok(i.left>=c.left&&i.top>=c.top&&i.right<=c.right&&i.bottom<=c.bottom,'photo fully inside point viewport');
  assert.ok(s.summary.width>=44&&s.summary.height>=44&&!s.overflow);assert.deepEqual(s.buffer,[Math.round(c.width),Math.round(c.height)]);
  const free=c.width*c.height-i.width*i.height, prior=old[2]*old[3];assert.ok(free>prior,`unobstructed canvas must grow: ${free} vs ${prior}`);
  if(w>=900)assert.ok(c.width>old[2],'give real width to the cloud');assert.ok(c.height>old[3],'increase real height, not zoom');
  const geom=await sceneSnapshot(p);assertAttached(geom);assert.equal(geom.nativeRange,'true');
  const covers=(x,y)=>i.left<=x&&x<i.right&&i.top<=y&&y<i.bottom;
  assert.ok(!covers(c.left+geom.anchor[0],c.top+geom.anchor[1]),'selected source anchor remains outside the photo');
  const l=geom.labelRect;assert.ok(l.x+l.width<=i.left||l.x>=i.right||l.y+l.height<=i.top||l.y>=i.bottom,'photo must not cover selected name');
  if(flow){
    const action=await p.evaluate(()=>{const b=document.querySelector('#camera-expand');return [b.innerText.trim(),b.getAttribute('aria-label')];});
    assert.ok(action[0]==='크게 보기'&&action[1]?.includes(action[0]),'the spoken camera button name must include its visible label');
    await p.click('#scene-photo-toggle');await p.waitForFunction(()=>!document.querySelector('#scene-photo').open);const folded=await insetState(p);sameReview(s,folded);assert.ok(folded.card.width*folded.card.height<i.width*i.height/2);
    await p.press('#scene-photo-toggle','Enter');await p.waitForFunction(()=>document.querySelector('#scene-photo').open&&!document.querySelector('#camera-detail').hidden);sameReview(s,await insetState(p));
    await p.click('#camera-expand');await p.waitForFunction(()=>document.querySelector('#camera-dialog').open&&document.querySelector('#camera-large').naturalWidth===1550&&document.querySelectorAll('#camera-projection .projection-edge').length===12);await p.click('#camera-close');sameReview(s,await insetState(p));
  }
  return {w,h,cloud:[c.width,c.height],card:[i.width,i.height],corner:s.corner,free,prior,box:s.box,edges:s.edges,flow,writes:s.writes};
}
// Measured canvas rectangles from the last public sidebar release, on the same sedan in overview.
// A canvas made taller below the fold does not by itself give a landscape reviewer more space.
export const shortPhotoCases=[
  {w:932,h:430,canvas:[7.0546875,210.75,632.890625,265]},
  {w:1024,h:540,canvas:[7.6484375,210.75,723.703125,302.3984375]},
  {w:900,h:610,canvas:[6.84375,210.75,601.3125,341.59375]},
  {w:1050,h:625,canvas:[7.8203125,210.75,749.359375,350]},
  {w:1280,h:600,canvas:[9.3125,210.75,958.6484375,336]},
  {w:844,h:390,canvas:[6.484375,214.75,831.03125,200]},
];
export async function checkShortPhoto(p,url,{w,h,canvas:[x,y,width,height]}){
  await openScreen(p,url,w,h);await p.waitForFunction(()=>document.querySelector('#scene-photo')?.dataset.sync==='matched'&&!document.querySelector('#camera-detail').hidden);
  const s=await insetState(p),c=s.cloud,i=s.card;
  assert.ok(s.inside&&s.open&&!s.overflow&&s.edges===12&&s.cropBox===s.box);
  const visible=r=>Math.max(0,Math.min(w,r.right)-Math.max(0,r.left))*Math.max(0,Math.min(h,r.bottom)-Math.max(0,r.top));
  const original={left:x,top:y,right:x+width,bottom:y+height};
  const free=c.width*c.height-i.width*i.height,prior=width*height;
  const first=visible(c)-visible(i),oldFirst=visible(original);
  assert.ok(free>prior&&first>oldFirst,`open camera must increase usable area at ${w}×${h}: full ${free}/${prior}; first viewport ${first}/${oldFirst}`);
  assert.ok(i.left>=c.left&&i.top>=c.top&&i.right<=c.right&&i.bottom<=c.bottom);
  const snap=await sceneSnapshot(p);assertAttached(snap);assert.equal(snap.nativeRange,'true');sameReview(s,await insetState(p));
  return {w,h,free,prior,first,oldFirst};
}
export async function checkCameraYields(p,url){
  await openScreen(p,url,1280,840);await p.waitForFunction(()=>!document.querySelector('#camera-detail').hidden);
  await p.click('#mode-pan');const initial=await insetState(p),first=await sceneSnapshot(p);assert.equal(initial.corner,'tl');
  const c=initial.cloud,b=initial.card,goal=[b.left-c.left+b.width*.58,b.top-c.top+b.height*.64];let now=first;
  for(let n=0;n<5 && Math.hypot(now.anchor[0]-goal[0],now.anchor[1]-goal[1])>9;n++){
    const x=c.left+c.width*.82,y=c.top+c.height*.75;
    const dx=Math.max(-c.width*.64,Math.min(c.width*.1,goal[0]-now.anchor[0])),dy=Math.max(-c.height*.6,Math.min(c.height*.12,goal[1]-now.anchor[1]));
    await p.cdp('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,x,y});
    await p.cdp('Input.dispatchMouseEvent',{type:'mouseMoved',buttons:1,x:x+dx,y:y+dy});
    await p.cdp('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,x:x+dx,y:y+dy});now=await sceneSnapshot(p);
  }
  const x=c.left+now.anchor[0],y=c.top+now.anchor[1];assert.ok(x>b.left&&x<b.right&&y>b.top&&y<b.bottom,'the real selected outline must reach the old photo footprint');
  const s=await insetState(p);sameReview(initial,s);assertAttached(now);assert.notEqual(s.corner,'tl','a camera covering the original selection must yield');
  assert.ok(x<s.card.left||x>s.card.right||y<s.card.top||y>s.card.bottom);return {corner:s.corner,selected:s.box,writes:s.writes};
}
export async function checkReference(p,url,w=390,h=844){
  await openScreen(p,url,w,h);await p.waitForFunction(()=>document.querySelector('#scene-photo')?.dataset.sync==='reference',undefined,{timeout:30000});
  const before=await insetState(p);assert.ok(before.reference&&!before.image&&!before.crop&&before.edges===0);
  await p.click('#camera-reference');const after=await insetState(p);sameReview(before,after);assert.ok(after.image&&!after.reference&&!after.crop&&after.edges===0);assert.match(after.status,/참고/);
  await p.click('#camera-expand');await p.waitForFunction(()=>document.querySelector('#camera-dialog').open);assert.equal(await p.evaluate(()=>document.querySelectorAll('#camera-projection line').length),0);await p.click('#camera-close');
  await p.click('#frame-next');await p.waitForFunction(f=>{const v=document.querySelector('#object-views');return v.dataset.frame!==f&&v.dataset.state==='ready';},before.frame);
  await p.click('#frame-prev');await p.waitForFunction(f=>document.querySelector('#object-views').dataset.frame===f&&document.querySelector('#scene-photo').dataset.sync==='reference',before.frame);const returned=await insetState(p);assert.ok(returned.reference&&!returned.image&&!returned.crop&&returned.edges===0);sameReview(before,returned);return {frame:before.frame,inline:after.image,edges:after.edges,resetOnReturn:returned.reference,errors:returned.errors};
}
