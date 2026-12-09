// Use an isolated browser with no reviews. Opening a disclosure is not a saved correction.
import assert from 'node:assert/strict';
import {watchFaces,openFaces} from './first_screen_faces.browser.mjs';

export async function watchEditorCloud(p) {
  await watchFaces(p);
  await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:`(${function(){
    if(window.editorInk)return;
    const ink=window.editorInk={w:0,h:0,ys:[]};
    const fills=new Set(['#586a78','#748998','#a1b2bd','#d3dce0','#e7eeea','#4b5e6b','#83929d']);
    const proto=CanvasRenderingContext2D.prototype,draw=proto.fillRect;
    proto.fillRect=function(x,y,w,h){
      if(this.canvas.id==='cloud'){
        if(x===0 && y===0 && w>40 && h>40){ink.w=w;ink.h=h;ink.ys=[];}
        else if(fills.has(this.fillStyle) && x>=0 && x<ink.w && y>=0 && y<ink.h)ink.ys.push(y);
      }
      return draw.apply(this,arguments);
    };
  }.toString()})()`});
}

export async function editorCloud(p,oldBottom=null) {
  return p.evaluate(async cut=>{
    for(let i=0;i<3;i++)await new Promise(r=>requestAnimationFrame(r));
    const $=s=>document.querySelector(s),rect=e=>{const r=e.getBoundingClientRect();return {x:r.left,y:r.top+scrollY,w:r.width,h:r.height,b:r.bottom+scrollY};};
    const c=$('#cloud'),cloud=rect(c),area=rect($('#view-area')),right=rect($('#inspector')),back=$('#return-to-size');
    const fitTo=back.hidden?area.b:rect(back).y, ink=window.editorInk, faces=$('#object-views');
    return {cloud,area,right,fitTo,open:$('#advanced').open,split:matchMedia('(min-width:900px)').matches,
      gap:fitTo-cloud.b,buffer:[c.width,c.height],dpr:Math.min(2,devicePixelRatio),paint:[ink.w,ink.h],dots:ink.ys.length,
      lowerDots:cut===null?0:ink.ys.filter(y=>y+cloud.y>cut+1).length,
      source:[faces.dataset.frame,faces.dataset.box,faces.dataset.inside,faces.dataset.shell],progress:$('#progress').textContent,
      rotation:$('#edit-rotation').checked,inputs:[...$('#advanced').querySelectorAll('input[type=number], select')].map(e=>e.value),
      ranges:[$('#show-overview'),$('#focus-selected')].map(e=>e.getAttribute('aria-pressed')),
      verdict:$('#verdict-correct').getAttribute('aria-pressed'),save:$('#saved-state').dataset.phase,
      writes:[locQA.writes,locQA.netWrites,locQA.errors],overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth};
  },oldBottom);
}
const near=(a,b,what)=>assert.ok(Math.abs(a-b)<=.6,`${what}: ${a} vs ${b}`);
export function expectEditorCloud(state,before,{lower=false}={}) {
  assert.equal(state.open,true);assert.equal(state.overflow,false);
  assert.deepEqual(state.source,before.source);assert.deepEqual(state.inputs,before.inputs);assert.equal(state.progress,before.progress);
  assert.deepEqual(state.ranges,before.ranges);assert.equal(state.verdict,before.verdict);assert.equal(state.save,before.save);assert.deepEqual(state.writes,[[],[],[]]);
  if(state.split){near(state.right.b,state.area.b,'columns share their lower edge');near(state.gap,0,'actual point canvas fills the expanded column');}
  else assert.deepEqual(state.cloud,before.cloud,'stacked editor must not stretch or displace the point view');
  assert.deepEqual(state.buffer,[Math.round(state.cloud.w*state.dpr),Math.round(state.cloud.h*state.dpr)]);
  near(state.paint[0],state.cloud.w,'painted width');near(state.paint[1],state.cloud.h,'painted height');assert.ok(state.dots>0);
  if(lower){assert.ok(state.cloud.b>before.cloud.b+30,'exercise a real height increase');assert.ok(state.lowerDots>0,'measured point draws in the formerly blank band');}
}

export async function checkExpandedEditor(p,url,size,{dpr=1,lower=false,keyboard=false}={}) {
  await openFaces(p,url,size,{dpr});await p.click('#verdict-correct');
  await p.waitForFunction(()=>!document.querySelector('#advanced').hidden && !document.querySelector('#advanced').open);
  const before=await editorCloud(p),toggle='#advanced > summary';
  if(keyboard)await p.press(toggle,'Enter');else await p.click(toggle);
  await p.waitForFunction(()=>document.querySelector('#advanced').open);
  const after=await editorCloud(p,before.cloud.b);expectEditorCloud(after,before,{lower});
  await p.click('#edit-rotation');const taller=await editorCloud(p,before.cloud.b);
  assert.equal(taller.rotation,true);expectEditorCloud(taller,before,{lower});
  await p.click('#edit-rotation');await p.click(toggle);await p.waitForFunction(()=>!document.querySelector('#advanced').open);
  const closed=await editorCloud(p);assert.deepEqual(closed.cloud,before.cloud,'fold restores the original drawing surface');
  assert.deepEqual(closed.buffer,before.buffer);assert.deepEqual(closed.source,before.source);assert.equal(closed.progress,before.progress);
  assert.deepEqual(closed.inputs,before.inputs);assert.deepEqual(closed.ranges,before.ranges);assert.deepEqual(closed.writes,[[],[],[]]);
  return {before,after,taller,closed};
}

// A full-height backing can still paint a large empty strip beside the lowest fields.
// Compare the real last returns and wire, at the same scale, at both ends of a desktop edit.
export async function checkEditorAtLowerFields(p,url,size=[1666,840]) {
  await openFaces(p,url,size);await p.click('#verdict-correct');await p.click('#advanced > summary');
  const sample=async bottom=>{
    await p.evaluate(bottom=>{const c=document.querySelector('#cloud').getBoundingClientRect();
      window.scrollTo(0,bottom ? scrollY+c.bottom-innerHeight+85 : 0);},bottom);
    const state=await editorCloud(p);
    const ink=await p.evaluate(()=>{const rect=document.querySelector('#cloud').getBoundingClientRect();
      const ys=window.editorInk.ys,edge=Math.min(innerHeight,rect.bottom),visible=edge-Math.max(0,rect.top);
      const max=ys.reduce((a,b)=>Math.max(a,b),-Infinity);
      return {top:rect.top,visible,blank:edge-(rect.top+max),lowest:max,
        low:ys.filter(y=>y+rect.top>edge-.15*visible&&y+rect.top<edge).length,
        wire:locQA.source.map(v=>v.slice()),wires:locQA.neighbors.map(a=>a.map(v=>v.slice()))};});
    return {state,ink};
  };
  const top=await sample(false),bottom=await sample(true);
  assert.ok(bottom.ink.top < -100 && bottom.ink.visible>size[1]*.65,'exercise the real lower input viewport');
  assert.ok(bottom.ink.low>0 && bottom.ink.blank<=bottom.ink.visible*.15,
    `no large unpainted strip beside the lower fields: ${bottom.ink.blank.toFixed(1)} of ${bottom.ink.visible.toFixed(1)}px`);
  const dy=bottom.ink.lowest-top.ink.lowest;
  assert.ok(dy>20);assert.equal(top.state.dots,bottom.state.dots,'do not add, crop or duplicate source points');
  const lines=[...top.ink.wire,...top.ink.wires.flat()], moved=[...bottom.ink.wire,...bottom.ink.wires.flat()];
  assert.equal(moved.length,lines.length);assert.ok(lines.length>=24);
  for(const [i,[x,y]] of lines.entries()){near(moved[i][0],x,'no horizontal shift');near(moved[i][1],y+dy,'one vertical translation, no zoom or distortion');}
  const again=await sample(false);assert.deepEqual(again.ink.wire,top.ink.wire,'scrolling back restores the original projection');
  for(const s of [bottom.state,again.state]){assert.deepEqual(s.source,top.state.source);assert.deepEqual(s.inputs,top.state.inputs);assert.deepEqual(s.buffer,top.state.buffer);assert.equal(s.progress,top.state.progress);assert.deepEqual(s.writes,[[],[],[]]);}
  return {height:top.state.cloud.h,dots:top.state.dots,blank:bottom.ink.blank,visible:bottom.ink.visible,lowerDots:bottom.ink.low,shift:dy};
}

export async function checkManualEditorHeightRoundTrip(p,url,{short=840,tall=1400}={}) {
  const width=1666;
  await openFaces(p,url,[width,short]);await p.click('#verdict-correct');await p.click('#advanced > summary');
  const sample=async()=>{
    const state=await editorCloud(p);
    assert.ok(state.open && state.split);assert.deepEqual(state.ranges,['true','false']);assert.deepEqual(state.writes,[[],[],[]]);
    const {wire,viewport}=await p.evaluate(()=>({wire:locQA.source,viewport:[innerWidth,innerHeight]}));
    assert.equal(wire.length,24,'observe all twelve painted selected edges');
    return {wire,viewport,cloud:state.cloud,source:state.source};
  };
  const resize=height=>p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await p.evaluate(()=>window.scrollTo(0,0));const top=await sample();
  await p.evaluate(()=>{const r=document.querySelector('#cloud').getBoundingClientRect();window.scrollBy(0,r.bottom-innerHeight+85);});
  const lower=await sample(),shift=lower.wire[0][1]-top.wire[0][1];
  assert.ok(shift>20,'start with a real scroll-follow offset');
  await p.press('#cloud','ArrowRight');const manual=await sample();
  assert.ok(manual.wire[0][0]>lower.wire[0][0]+3,'the camera must actually pan');
  // From here until the comparison, resize only: no scrolling, refitting or further camera input.
  await resize(tall);const full=await sample();
  assert.ok(manual.cloud.h>short && full.cloud.h<=tall,'cross the height where the whole canvas fits');
  const scale=Math.min(full.cloud.w,full.cloud.h)/Math.min(manual.cloud.w,manual.cloud.h);
  near(full.wire[0][1],full.cloud.h/2+(manual.wire[0][1]-shift-manual.cloud.h/2)*scale,'no editor shift when the canvas fits');
  await resize(short);const back=await sample();
  assert.deepEqual(back.cloud,manual.cloud);assert.deepEqual(full.source,manual.source);assert.deepEqual(back.source,manual.source);
  const samples=[manual,full,back],viewport=samples.map(s=>s.viewport),first=samples.map(s=>s.wire[0]);
  assert.deepEqual(viewport,[[width,short],[width,tall],[width,short]]);
  assert.deepEqual(back.wire,manual.wire,`height round trip must restore all selected edges; first endpoint: ${JSON.stringify(first)}`);
  return {viewport,canvasHeights:samples.map(s=>s.cloud.h),source:back.source.slice(0,2),endpoints:back.wire.length,first};
}
