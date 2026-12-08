// Actual canvas source segments, not a second copy of the marker's projection math.
import assert from 'node:assert/strict';
export async function watchScene(page,{allowLocalWrite=false}={}) {
  const hook=`(${function(allowLocalWrite) {
    window.locQA={writes:[],netWrites:[],errors:[],source:[],preview:[],neighbors:[]};const q=window.locQA;
    addEventListener('error',e=>{if(e.message)q.errors.push(e.message);});
    addEventListener('unhandledrejection',e=>q.errors.push(String(e.reason)));
    const nativeFetch=window.fetch;window.fetch=function(req,init){const method=(init?.method||req?.method||'GET').toUpperCase();if(!['GET','HEAD'].includes(method)){q.netWrites.push(method);throw Error('Unexpected network write');}return nativeFetch.apply(this,arguments);};
    const put=Storage.prototype.setItem;Storage.prototype.setItem=function(){q.writes.push(1);if(!allowLocalWrite)throw Error('Unexpected storage write');return put.apply(this,arguments);};
    const ctx=CanvasRenderingContext2D.prototype, path=new WeakMap();
    for(const key of ['fillRect','beginPath','moveTo','lineTo','stroke']){const orig=ctx[key];ctx[key]=function(...a){
      if(this.canvas?.id==='cloud'){
        if(key==='fillRect' && a[0]===0 && a[1]===0 && a[2]>40 && a[3]>40){q.source=[];q.preview=[];q.neighbors=[];}
        else if(key==='beginPath')path.set(this,[]);
        else if(key==='moveTo'||key==='lineTo')path.get(this)?.push([a[0],a[1]]);
        else if(key==='stroke'){
          const pts=path.get(this)??[];
          if(this.getLineDash().length)q.preview=pts;
          else if(this.lineWidth===1.5)q.source=pts;
          else if(pts.length && q.neighbors.length<2)q.neighbors.push(pts);
        }
      }return orig.apply(this,a);
    };}
  }.toString()})(${allowLocalWrite?'true':'false'});`;
  await page.cdp('Page.addScriptToEvaluateOnNewDocument',{source:hook});
}
export async function sceneSnapshot(page) {
  return page.evaluate(async()=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const $=s=>document.querySelector(s),r=e=>{const {x,y,width,height}=e.getBoundingClientRect();return {x,y,width,height};};
    const g=$('#scene-locator'), label=$('#canvas-target'), cloud=$('#cloud'), panel=$('#object-views'), pin=g?.querySelector('circle');
    return {frame:panel.dataset.frame,box:panel.dataset.box,inside:panel.dataset.inside,shell:panel.dataset.shell,
      editing:panel.dataset.faceEditing,marked:g?.dataset.box??null,visible:!!g&&!g.hasAttribute('hidden')&&getComputedStyle(g).display!=='none',
      anchor:pin?[Number(pin.getAttribute('cx')),Number(pin.getAttribute('cy'))]:null,leader:g?.querySelector('.locator-leader')?.getAttribute('d'),
      backed:!!g && ['brackets','leader'].every(part=>g.querySelector('.locator-'+part)?.getAttribute('d')===g.querySelector('.locator-'+part+'-under')?.getAttribute('d')),
      label:label.innerText,labelHidden:label.hidden,labelRect:r(label),cloud:r(cloud),layout:label.dataset.placement,
      nativeRange:$('#show-overview').getAttribute('aria-pressed'),progress:$('#progress').textContent,phase:$('#saved-state').dataset.phase,
      size:$('#face-human-size').textContent,sourceSize:$('#face-source-size').textContent,overflow:document.documentElement.scrollWidth>innerWidth+1,
      transparent:getComputedStyle(g??label).pointerEvents==='none'&&getComputedStyle(label).pointerEvents==='none',trace:window.locQA};
  });
}
function distance(p,a,b){const dx=b[0]-a[0],dy=b[1]-a[1], t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);}
export function assertAttached(s,{editing=false}={}){
  assert.ok(s.visible&&s.marked===s.box,'one locator must belong to the displayed source box');
  assert.equal(s.labelHidden,false);assert.match(s.label,editing?/수정 중/:/선택/);assert.ok(s.label.includes(s.box.slice(0,8)));
  assert.equal(s.layout,'anchored');assert.ok(s.leader);assert.ok(s.backed,'dense returns need a matching dark under-stroke');assert.ok(s.transparent);assert.ok(!s.overflow);
  const l=s.labelRect,c=s.cloud;assert.ok(l.width>5&&l.height>5&&l.x>=c.x-1&&l.y>=c.y-1&&l.x+l.width<=c.x+c.width+1&&l.y+l.height<=c.y+c.height+1,'name must be readable inside viewport');
  assert.ok(s.trace.source.length>=2);let gap=Infinity;
  for(let i=0;i+1<s.trace.source.length;i+=2)gap=Math.min(gap,distance(s.anchor,s.trace.source[i],s.trace.source[i+1]));
  assert.ok(gap<0.6,`leader missed the real painted source edge by ${gap}px`);
  assert.deepEqual(s.trace.errors,[]);assert.deepEqual(s.trace.netWrites,[]);return gap;
}
export async function checkLocationPreview(page){
  const initial=await sceneSnapshot(page);assertAttached(initial);assert.equal(initial.nativeRange,'true');
  await page.click('#face-edit-start');const opened=await sceneSnapshot(page);assertAttached(opened,{editing:true});
  assert.deepEqual(opened.trace.source,initial.trace.source);assert.deepEqual(opened.trace.neighbors,initial.trace.neighbors);
  await page.click('[data-size-axis=length][data-size-step="1"]');const changed=await sceneSnapshot(page);assertAttached(changed,{editing:true});
  assert.notEqual(changed.size,opened.size);assert.ok(changed.trace.preview.length>0);assert.notDeepEqual(changed.trace.preview,initial.trace.preview);
  assert.deepEqual(changed.trace.source,initial.trace.source);assert.deepEqual(changed.trace.neighbors,initial.trace.neighbors);
  assert.deepEqual([changed.inside,changed.shell,changed.phase,changed.progress],[initial.inside,initial.shell,initial.phase,initial.progress]);
  await page.click('#face-locate');const located=await sceneSnapshot(page);assertAttached(located,{editing:true});assert.equal(located.size,changed.size);
  await page.click('#return-to-size');await page.click('#face-edit-cancel');const end=await sceneSnapshot(page);assertAttached(end);
  assert.deepEqual(end.trace.preview,initial.trace.preview);assert.equal(end.progress,initial.progress);assert.deepEqual(end.trace.writes,[]);
  return {frame:end.frame,box:end.box,inside:end.inside,shell:end.shell,start:opened.size,preview:changed.size,source:end.sourceSize,progress:end.progress,wireSegments:end.trace.source.length/2,previewSegments:changed.trace.preview.length/2,writes:end.trace.writes};
}

export async function cameraAndTargets(page,{allowExclude=false}={}){
  const first=await sceneSnapshot(page);assertAttached(first);
  await page.click('#mode-pan');await page.press('#cloud','ArrowRight');const moved=await sceneSnapshot(page);assertAttached(moved);
  assert.ok(moved.anchor[0]>first.anchor[0]+3,'anchored marker must move with the source after a pan');
  await page.click('#mode-orbit');await page.press('#cloud','ArrowRight');const rotated=await sceneSnapshot(page);assertAttached(rotated);
  assert.notDeepEqual(rotated.trace.source,moved.trace.source);await page.click('#zoom-in');assertAttached(await sceneSnapshot(page));
  await page.click('#show-overview');assert.deepEqual((await sceneSnapshot(page)).trace.source,first.trace.source);
  const expanded=await page.evaluate(()=>document.querySelector('#worklist-toggle').getAttribute('aria-expanded'));
  if(expanded!=='true')await page.click('#worklist-toggle');
  const nextId=await page.evaluate(()=>{const row=document.querySelector('#box-list button:not([aria-current=true])');row.scrollIntoView({block:'center'});return row.dataset.id;});
  await page.click(`#box-list [data-id="${nextId}"]`);await page.waitForFunction(id=>document.querySelector('#object-views')?.dataset.box===id,nextId);
  const next=await sceneSnapshot(page);assert.equal(next.nativeRange,'true');assert.equal(next.box,nextId);assertAttached(next);assert.equal(next.progress,first.progress);
  await page.click('#focus-selected');const focus=await sceneSnapshot(page);assert.equal(focus.nativeRange,'false');assert.equal(focus.box,nextId);
  await page.click('#show-overview');assertAttached(await sceneSnapshot(page));
  if(allowExclude){
    // Incomplete, reversible decision on a disposable origin only; do not enter a reason.
    const u=new URL(await page.url());assert.ok(['127.0.0.1','localhost'].includes(u.hostname),'exclusion QA must be loopback');
    await page.click('#verdict-exclude');const hidden=await sceneSnapshot(page);
    assert.ok(!hidden.visible&&hidden.labelHidden);assert.equal(hidden.trace.source.length,0);assert.equal(hidden.trace.preview.length,0);
    assert.deepEqual([hidden.inside,hidden.shell,hidden.progress],[next.inside,next.shell,next.progress]);
    await page.click('#undo-exclude');assertAttached(await sceneSnapshot(page));
  }
  const end=await sceneSnapshot(page);assert.deepEqual(end.trace.writes,[]);
  return {first:first.box,next:next.box,pan:[first.anchor,moved.anchor],rotated:rotated.anchor,checkExclude:allowExclude,progress:end.progress,writes:end.trace.writes};
}
