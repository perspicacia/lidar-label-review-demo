// Geometry regressions on the actual painted 2D rectangles and 3D line endpoints.
// Pass an isolated profile; storage writes are opt-in, limited to a loopback origin.
import assert from 'node:assert/strict';
import {watchScene} from './scene_selection.browser.mjs';
const faces=['top','front','side'];
const edges=Array.from({length:8},(_,i)=>[1,2,4].filter(bit=>i<(i^bit)).flatMap(bit=>[i,i^bit])).flat();
const near=(a,b,label,eps=.15)=>assert.ok(Math.abs(a-b)<=eps,`${label}: ${a} vs ${b}`);
export async function watchBoxEdit(p,{writeOrigin=null}={}){
  // Only a freshly provisioned loopback QA origin can opt in. A later redirect
  // cannot reuse the writer: the storage hook rechecks the origin on every set.
  if(writeOrigin!==null){
    assert.match(writeOrigin,/^http:\/\/127\.0\.0\.1:\d+$/);
    assert.ok(![8790,8791,8792,8794,18984,19457,19558,49190].includes(Number(new URL(writeOrigin).port)));
    await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:`{const put=Storage.prototype.setItem;Storage.prototype.setItem=function(){if(location.origin!==${JSON.stringify(writeOrigin)})throw Error('Wrong QA origin');return put.apply(this,arguments);};}`});
  }
  await watchScene(p,{allowLocalWrite:writeOrigin!==null});
  await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:`(${function(){
    const traces=window.boxEdgeQA={},ctx=CanvasRenderingContext2D.prototype;
    for(const op of ['strokeRect','fillRect']){const orig=ctx[op];ctx[op]=function(x,y,w,h){
      const f=this.canvas?.dataset.face;if(f){let t=traces[f];if(op==='fillRect'&&x===0&&y===0&&w>15&&h>15)t=traces[f]={dots:[],solid:null,human:null};
        if(t && op==='strokeRect')t[this.getLineDash().length?'human':'solid']=[x,y,x+w,y+h];
        else if(t && ['#83929d','#e7eeea'].includes(this.fillStyle))t.dots.push([x,y,this.fillStyle]);}
      return orig.apply(this,arguments);};}
  }.toString()})()`});
}
export async function boxSnapshot(p){
  return p.evaluate(async()=>{for(let n=0;n<3;n++)await new Promise(r=>requestAnimationFrame(r));
    const $=s=>document.querySelector(s),read=part=>[...document.querySelectorAll(`input[data-part=${part}]`)].map(el=>Number(el.value)),v=$('#object-views').dataset;
    return {tiles:boxEdgeQA,wire:locQA.source,human:locQA.preview,io:[locQA.writes,locQA.netWrites,locQA.errors],
      frame:v.frame,id:v.box,inside:+v.inside,shell:+v.shell,editing:v.faceEditing,progress:$('#progress').textContent,phase:$('#saved-state').dataset.phase,
      center:read('center'),size:read('size'),q:read('quaternion'),category:$('#category').value,choice:$('#face-step-side')?.value,display:$('#face-human-size').textContent,
      doc:[document.documentElement.clientWidth,document.documentElement.scrollWidth]};});
}
export async function openBoxEdit(p,url,[width,height]=[1500,900],dpr=1){
  await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:dpr,mobile:width<550});await p.goto(url);
  await p.waitForFunction(()=>document.querySelector('#object-views')?.dataset.state==='ready' && window.boxEdgeQA?.side?.solid,undefined,{timeout:30000});
  const source=await boxSnapshot(p);await p.click('#face-edit-start');await p.waitForFunction(()=>document.querySelector('#object-views').dataset.faceEditing==='true');return source;
}
export async function dragBottom(p,{touch=false,offset=-5,shift=false}={}){
  const c='canvas[data-face=front]';await p.evaluate(s=>document.querySelector(s).scrollIntoView({block:'center'}),c);
  const start=await boxSnapshot(p);const at=await p.evaluate(s=>{const c=document.querySelector(s),r=c.getBoundingClientRect(),[l,,rr,b]=boxEdgeQA.front.human;
    const pt={x:r.left+(l+rr)/2,y:r.top+b};if(document.elementFromPoint(pt.x,pt.y)!==c)throw Error('bottom handle inaccessible');return pt;},c);
  const end={x:at.x,y:at.y+offset};
  if(touch){await p.cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});for(const [type,points] of [['touchStart',[at]],['touchMove',[end]],['touchEnd',[]]])await p.cdp('Input.dispatchTouchEvent',{type,touchPoints:points});}
  else {const mods=shift?8:0;for(const [type,pos,btn] of [['mouseMoved',at,0],['mousePressed',at,1],['mouseMoved',end,1],['mouseReleased',end,0]])await p.cdp('Input.dispatchMouseEvent',{type,...pos,modifiers:mods,buttons:btn,button:btn || type==='mouseReleased'?'left':'none',clickCount:type==='mouseMoved'?0:1});}
  const after=await boxSnapshot(p);for(const f of faces){assert.deepEqual(after.tiles[f].solid,start.tiles[f].solid);assert.deepEqual(after.tiles[f].dots,start.tiles[f].dots);}
  for(const f of ['front','side']){const a=start.tiles[f].human,b=after.tiles[f].human;near(b[1]-a[1],shift?-offset:0,`${f} upper face`,shift?1:.15);near(b[3]-a[3],offset,`${f} lower face follows pointer`,1);}
  assert.deepEqual(after.tiles.top.human,start.tiles.top.human);assert.deepEqual(after.wire,start.wire);assert.equal(after.human.length,24,'actual scene preview');assert.equal(after.wire.length,24,'actual publisher wire');
  const ds=edges.map((id,i)=>[id,Math.hypot(after.human[i][0]-after.wire[i][0],after.human[i][1]-after.wire[i][1])]);
  if(!shift){for(const [id,d] of ds)if(id&4)near(d,0,'opposite face fixed in the actual 3D scene',.00002);assert.ok(ds.some(([id,d])=>!(id&4)&&d>.005));assert.equal(after.choice,'height:-1');}
  assert.deepEqual(after.center,start.center);assert.deepEqual(after.size,start.size);assert.equal(after.progress,start.progress);assert.deepEqual(after.io,[[],[],[]]);assert.deepEqual(after.doc,[start.doc[0],start.doc[0]]);
  return {start,after};
}
const dimension=['length','width','height'];
function compareWire(a,b,axis,sign){
  assert.equal(a.length,24);assert.equal(b.length,24);
  const d=edges.map((id,i)=>({opposite:((id>>axis)&1)!==+(sign>0),diff:Math.hypot(b[i][0]-a[i][0],b[i][1]-a[i][1])}));
  const fixed=Math.max(...d.filter(z=>z.opposite).map(z=>z.diff));near(fixed,0,'projected opposite face',.000002);
  assert.ok(d.filter(z=>!z.opposite).some(z=>z.diff>.001),'moving face must visibly move');return fixed;
}
async function pickStepSide(p,value){
  await p.evaluate(value=>{const sel=document.querySelector('#face-step-side');sel.value=value;sel.dispatchEvent(new Event('change',{bubbles:true}));},value);
}
export async function checkSixStepFaces(p){
  const start=await boxSnapshot(p),results=[];
  for(const [i,axis] of dimension.entries())for(const sign of [-1,1]){
    const choice=`${axis}:${sign}`;await pickStepSide(p,choice);await p.press('#face-side-shrink','Enter');
    const after=await boxSnapshot(p);const fixed=compareWire(start.wire,after.human,i,sign);
    assert.deepEqual(after.wire,start.wire);assert.deepEqual(after.center,start.center);assert.deepEqual(after.size,start.size);assert.deepEqual(after.io,[[],[],[]]);
    for(const f of faces)assert.deepEqual(after.tiles[f].dots,start.tiles[f].dots);
    const expected=start.size.map((s,j)=>(s-(i===j?.1:0)).toFixed(2)).join(' × ');assert.equal(after.display,expected);
    await p.click('#face-side-grow');assert.equal(await p.evaluate(()=>document.querySelector('#face-edit-apply').disabled),true,'reversing the same face must not create a review');
    results.push({choice,fixed,size:after.display});
  }
  return results;
}
// Start in the first edit on a fresh disposable profile. Close its writer before reading the other entry.
export async function checkPersistedFace(p,url,afterURL,{centerOnly=false}={}){
  const origin=new URL(url).origin;assert.equal(new URL(afterURL).origin,origin);
  const initial=await boxSnapshot(p);const key=await p.evaluate(async ({frame,origin})=>{
    if(origin!==location.origin)throw Error('Wrong QA origin');const seed=await(await fetch(`/demo/reviews/${frame}.json`)).json();
    if(seed.frame!==frame || seed.human_approved || seed.decisions.length)throw Error('Expected blank public seed');
    return ['navy.pages.review.v1',origin+'/',frame,seed.source_sha256,seed.annotation_sha256,seed.model_snapshot_sha256].join('|');
  },{frame:initial.frame,origin});
  const head=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  assert.equal(await head(),null);assert.equal(initial.choice,'height:-1');
  await p.press('#face-side-shrink','Enter');
  if(centerOnly){await pickStepSide(p,'height:1');await p.click('#face-side-grow');}
  const pre=await boxSnapshot(p);assert.deepEqual(pre.io,[[],[],[]]);assert.deepEqual(pre.size,initial.size);assert.deepEqual(pre.center,initial.center);
  const fixed=centerOnly?null:compareWire(initial.wire,pre.human,2,-1);
  await p.click('#face-edit-apply');await p.waitForFunction(()=>document.getElementById('saved-state').dataset.phase==='saved');
  const saved=await boxSnapshot(p),rec=await head();assert.equal(rec.revision,1);assert.equal(rec.decisions.length,1);
  const [row]=rec.decisions;assert.equal(row.id,initial.id);assert.equal(row.verdict,'correct');assert.deepEqual(row.center,saved.center);
  near(saved.size[2],initial.size[2]-(centerOnly?0:.1),'persisted size',1e-12);
  near(saved.center[2],initial.center[2]+(centerOnly?.1:.05),'persisted centre',1e-12);assert.deepEqual(saved.center.slice(0,2),initial.center.slice(0,2));
  assert.deepEqual(saved.size.slice(0,2),initial.size.slice(0,2));assert.deepEqual(saved.q,initial.q);assert.equal(row.quaternion,undefined);
  if(centerOnly){assert.deepEqual(saved.size,initial.size);assert.equal(row.size,undefined);}else assert.deepEqual(row.size,saved.size);
  assert.equal(saved.io[0].length,1);assert.deepEqual(saved.io.slice(1),[[],[]]);assert.deepEqual(saved.wire,initial.wire);assert.deepEqual(saved.human,pre.human);
  await p.replaceWithFreshTab();await watchBoxEdit(p);await p.cdp('Emulation.setDeviceMetricsOverride',{width:1500,height:900,deviceScaleFactor:1,mobile:false});await p.goto(afterURL);
  await p.waitForFunction(()=>document.querySelector('#object-views')?.dataset.state==='ready'&&document.querySelector('#verdict-correct')?.getAttribute('aria-pressed')==='true');
  const revisited=await boxSnapshot(p);assert.deepEqual(await head(),rec);for(const k of ['id','frame','size','center','q','category','progress','display','inside','shell'])assert.deepEqual(revisited[k],saved[k],k);
  assert.deepEqual(revisited.io,[[],[],[]]);return {mode:centerOnly?'translation':'bottom-only',id:row.id,original:initial.size,edited:saved.size,sourceCenter:initial.center,editedCenter:saved.center,upperDrift:fixed,progress:saved.progress,readback:rec.revision,writes:saved.io[0].length,newTabWrites:revisited.io[0].length,restored:true};
}
// Resetting a *saved* manual rotation must synchronously invalidate a one-face
// preview made in the old basis. Exercise the click, then reopen a fresh tab
// and read the writer's exact source-bound record (disposable profile only).
export async function checkRotationReset(p,url,otherEntry){
  const origin=new URL(url).origin;assert.equal(new URL(otherEntry).origin,origin);
  const initial=await boxSnapshot(p),q=[.8,.6,0,0];
  const key=await p.evaluate(async ({frame,origin})=>{
    if(location.origin!==origin)throw Error('Wrong QA origin');const seed=await(await fetch(`/demo/reviews/${frame}.json`)).json();
    if(seed.frame!==frame || seed.human_approved || seed.decisions.length)throw Error('Expected original blank seed');
    return ['navy.pages.review.v1',origin+'/',frame,seed.source_sha256,seed.annotation_sha256,seed.model_snapshot_sha256].join('|');
  },{frame:initial.frame,origin});
  const head=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);assert.equal(await head(),null);
  await p.click('#face-edit-cancel');await p.click('#verdict-correct');await p.click('#advanced > summary');await p.click('#edit-rotation');
  await p.evaluate(q=>{const inputs=[...document.querySelectorAll('input[data-part=quaternion]')];if(inputs.length!==4||!document.querySelector('#edit-rotation').checked)throw Error('rotation not available');
    inputs.forEach((el,i)=>{el.value=q[i];el.dispatchEvent(new Event('input',{bubbles:true}));});},q);
  await p.waitForFunction(()=>document.querySelector('#saved-state').dataset.phase==='saved');
  const mounted=await head();assert.equal(mounted.revision,1);assert.deepEqual(mounted.decisions,[{id:initial.id,verdict:'correct',quaternion:q}]);
  await p.click('#face-edit-start');await p.press('#face-side-shrink','Enter');assert.equal(await p.evaluate(()=>document.querySelector('#face-edit-apply').disabled),false);
  // Inspect at the end of the *same* checkbox change, before a timer, scroll,
  // photo load or a completed autosave can incidentally redraw the form.
  await p.evaluate(()=>{document.addEventListener('change',()=>{
    const $=id=>document.getElementById(id);window.resetAtChange={editing:$('object-views').dataset.faceEditing,disabled:$('face-edit-apply').disabled,
      hidden:$('face-edit-apply').hidden,checked:$('edit-rotation').checked,geom:[...document.querySelectorAll('input[data-part=center]')].map(e=>+e.value)};
  },{once:true});});
  await p.click('#edit-rotation');const immediate=await p.evaluate(()=>window.resetAtChange);
  assert.equal(immediate?.checked,false);assert.ok(immediate.hidden&&immediate.disabled&&immediate.editing==='false',`stale rotated-face Apply remained usable: ${JSON.stringify(immediate)}`);
  assert.deepEqual(immediate.geom,initial.center);await p.evaluate(()=>document.getElementById('face-edit-apply').click());
  const reset=await boxSnapshot(p);assert.deepEqual(reset.q,initial.q);assert.deepEqual(reset.center,initial.center);assert.deepEqual(reset.size,initial.size);assert.deepEqual(reset.io.slice(1),[[],[]]);
  assert.deepEqual(await head(),mounted,'reset-only incomplete review must not silently replace the last record');
  await p.click('#face-edit-start');const unedited=await boxSnapshot(p);await p.press('#face-side-shrink','Enter');const fresh=await boxSnapshot(p);
  const fixed=compareWire(unedited.wire,fresh.human,2,-1);await p.click('#face-edit-apply');
  await p.waitForFunction(()=>document.querySelector('#saved-state').dataset.phase==='saved');const saved=await boxSnapshot(p),current=await head();
  assert.equal(current.revision,2);assert.deepEqual(saved.center.slice(0,2),initial.center.slice(0,2));near(saved.center[2],initial.center[2]+.05,'reopened bottom-only centre',1e-12);
  assert.deepEqual(current.decisions,[{id:initial.id,verdict:'correct',center:saved.center,size:saved.size}]);assert.deepEqual(saved.q,initial.q);near(saved.size[2],initial.size[2]-.1,'height after fresh apply',1e-12);
  await p.replaceWithFreshTab();await watchBoxEdit(p);await p.goto(otherEntry);await p.waitForFunction(()=>document.querySelector('#object-views')?.dataset.state==='ready'&&document.querySelector('#verdict-correct')?.getAttribute('aria-pressed')==='true');
  const reopened=await boxSnapshot(p);for(const k of ['frame','id','center','size','q','inside','shell'])assert.deepEqual(reopened[k],saved[k],k);
  assert.deepEqual(await head(),current);assert.deepEqual(reopened.io,[[],[],[]]);return {immediate,afterResetWrites:reset.io[0].length-mounted.revision,oldRevision:mounted.revision,newRevision:current.revision,
    newCenter:reopened.center,originalCenter:initial.center,edited:reopened.size,upperDrift:fixed,restored:true};
}
