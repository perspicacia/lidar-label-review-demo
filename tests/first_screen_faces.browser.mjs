// Real-browser regression for the reviewer's first screen. Install the probes before navigation
// in each browser session/CLI round. No screenshots, button captions or section headings stand in for the three drawings.
import assert from 'node:assert/strict';
import {watchScene} from './scene_selection.browser.mjs';

export const screenSizes = [
  [1920,1080], [1440,900], [1366,768], [1280,840], [1024,768], [900,610], [899,820],
  [768,1024], [430,932], [390,844], [375,667], [360,550], [320,568], [320,533], [320,520], [320,480],
  [1280,600], [1050,625], [1024,540], [932,430], [844,390], [667,375], [568,375], [556,375], [555,375], [568,320],
];

export async function watchFaces(p) {
  await watchScene(p);
  await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:`(${function(){
    // Observe actual source point/outline paints, not an inferred count from the UI text.
    const traces = window.faceQA = Object.create(null), ctx = CanvasRenderingContext2D.prototype;
    for (const name of ['fillRect','strokeRect']) {
      const original=ctx[name];
      ctx[name]=function(x,y,w,h){
        const id=this.canvas?.dataset.face;
        if(id){
          if(name==='fillRect' && x===0 && y===0 && w>20 && h>20) traces[id]={inside:0,shell:0,outline:0};
          const t=traces[id];
          if(t){
            if(name==='strokeRect' && !this.getLineDash().length)t.outline++;
            else if(name==='fillRect' && this.fillStyle==='#e7eeea')t.inside++;
            else if(name==='fillRect' && this.fillStyle==='#83929d')t.shell++;
          }
        }
        return original.apply(this,arguments);
      };
    }
  }.toString()})()`});
}

export async function openFaces(p,url,[width,height], {dpr=1,mobile=Math.min(width,height)<=490}={}) {
  await p.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:dpr,mobile});
  // Discard fragment navigation / scroll restoration from the previous case, not browser storage.
  await p.goto('about:blank'); await p.goto(url);
  await p.waitForFunction(()=>document.querySelector('#object-views')?.dataset.state==='ready' &&
    document.querySelector('#show-overview')?.getAttribute('aria-pressed')==='true' &&
    window.faceQA?.side?.outline===1,undefined,{timeout:40000});
  return faceScreen(p);
}

export async function faceScreen(p){return p.evaluate(async()=>{
  await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  const $=s=>document.querySelector(s), rect=e=>{const {left,top,right,bottom,width,height}=e.getBoundingClientRect();return {left,top,right,bottom,width,height};};
  const sample=(e,r)=>[[.05,.08],[.95,.08],[.5,.5],[.05,.92],[.95,.92]].every(([x,y])=>{
    const at=document.elementFromPoint(r.left+x*r.width,r.top+y*r.height);return e===at||e.contains(at);
  });
  const v=visualViewport, panel=$('#object-views'), source=$('#scene-photo');
  return {viewport:[v?.width??innerWidth,v?.height??innerHeight],offset:[v?.offsetLeft??0,v?.offsetTop??0],scroll:[scrollX,scrollY],
    overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1,
    frame:panel.dataset.frame, box:panel.dataset.box,inside:Number(panel.dataset.inside),shell:Number(panel.dataset.shell),
    overview:$('#show-overview').getAttribute('aria-pressed'), phase:$('#saved-state').dataset.phase, progress:$('#progress').textContent,
    cloud:rect($('#cloud')), photo:rect(source),openPhoto:source.open,heading:rect($('#selected-heading')),
    controls:[...document.querySelectorAll('#scene-photo-toggle,[data-quick-filter],#zoom-in,#zoom-out,#mode-pan,#mode-orbit')].map(e=>[e.id||e.dataset.quickFilter,rect(e)]),
    faces:[...document.querySelectorAll('canvas[data-face]')].map(e=>{
      const c=e.closest('figure').querySelector('figcaption'),r=rect(e),cap=rect(c);
      return {id:e.dataset.face,r,cap,caption:c.textContent.trim(),exposed:sample(e,r)&&sample(c,cap),
        backing:e.width===Math.round(r.width*Math.min(2,devicePixelRatio)) && e.height===Math.round(r.height*Math.min(2,devicePixelRatio)),
        paints:window.faceQA[e.dataset.face]};
    }),writes:locQA.writes,net:locQA.netWrites,errors:locQA.errors};
});}

export function expectFirstFaces(s,{initial=true}={}){
  const [w,h]=s.viewport,[x,y]=s.offset;
  const fits=r=>r.left>=x-.6&&r.top>=y-.6&&r.right<=x+w+.6&&r.bottom<=y+h+.6;
  assert.deepEqual(s.faces.map(f=>f.id),['top','front','side']);
  if(initial)assert.deepEqual(s.scroll,[0,0],'cold entry must not scroll itself to the drawings');
  assert.equal(s.overview,'true'); assert.equal(s.openPhoto,true); assert.equal(s.overflow,false);
  for(const [i,f] of s.faces.entries()){
    assert.ok(f.caption.startsWith(['위','앞','옆'][i]),'each direction must have its own visible name');
    assert.ok(fits(f.r)&&fits(f.cap)&&f.exposed,`${w}×${h} ${f.id}: drawing or caption is outside/behind the first viewport (${Math.round(f.cap.top)}–${Math.round(f.r.bottom)})`);
    assert.ok(f.r.width>=60&&f.r.height>=44&&f.backing,`${f.id}: usable, correctly sized canvas required`);
    assert.deepEqual(f.paints,{inside:s.inside,shell:s.shell,outline:1},`${f.id} must paint the source points and shape for this selection`);
  }
  for(const [name,r] of s.controls)assert.ok(r.width>=44&&r.height>=44,`${name}: preserve touch target`);
  const height=Math.min(y+h,s.cloud.bottom)-Math.max(y,s.cloud.top);
  assert.ok(height>=Math.min(120,h*.32),'the real cloud must still be visible with the three views');
  // Open-camera area actually measured on the public inset release, for this cold sedan view.
  const priorNarrow = h===375 && ({555:74452.578125,556:74629.828125})[w];
  if(initial && priorNarrow && s.frame==='315967377160082000' && s.box==='5f3dca70-6b34-4247-9808-c5eb6c3fdd2e'){
    const visible=r=>Math.max(0,Math.min(x+w,r.right)-Math.max(x,r.left))*Math.max(0,Math.min(y+h,r.bottom)-Math.max(y,r.top));
    const free=visible(s.cloud)-visible(s.photo);
    assert.ok(free>=priorNarrow-1,`keep the visible point area with the photo open: ${free} vs ${priorNarrow}`);
  }
  assert.deepEqual([s.writes,s.net,s.errors],[[],[],[]]);
}

// Start from the real worklist shortcut. The click, not the test, must bring the new selection and its drawings back into view.
export async function chooseListedFace(p,{keyboard=false}={}){
  const start=await faceScreen(p);await p.click('#open-worklist');
  await p.waitForFunction(()=>document.querySelector('#worklist-toggle').getAttribute('aria-expanded')==='true');
  const id=await p.evaluate(()=>document.querySelector('#box-list button[data-id]:not([aria-current=true])').dataset.id);
  const row=`#box-list button[data-id="${id}"]`;
  if(keyboard){await p.focus(row);await p.press(row,'Enter');}else await p.click(row);
  await p.waitForFunction(id=>{const v=document.querySelector('#object-views');return v.dataset.state==='ready'&&v.dataset.box===id;},id);
  if(keyboard)assert.equal(await p.evaluate(()=>document.activeElement?.id),'cloud','explicit keyboard activation returns focus to the evidence; mere list navigation must not');
  const end=await faceScreen(p);expectFirstFaces(end,{initial:false});
  assert.notEqual(end.box,start.box);assert.equal(end.frame,start.frame);assert.equal(end.progress,start.progress);return end;
}

// Pick an actual drawn neighbour, not a guessed screen pixel, and leave the camera and page alone.
export async function pickOtherFace(p,{touch=false}={}){
  const before=await faceScreen(p);
  const places=await p.evaluate(()=>{
    const cloud=document.querySelector('#cloud'),r=cloud.getBoundingClientRect();
    return locQA.neighbors.flatMap(points=>points.filter((_,i)=>i%2===0 && i+1<points.length).map((a,i)=>{
      const b=points[2*i+1];return {x:r.left+(a[0]+b[0])/2, y:r.top+(a[1]+b[1])/2};
    })).filter(pos=>document.elementFromPoint(pos.x,pos.y)===cloud);
  });
  assert.ok(places.length,'a real neighbouring wire must be exposed');
  if(touch)await p.cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  try {
    for(const pos of places){
      if(touch){await p.cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pos]});await p.cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
      else await p.mouse.click(pos.x,pos.y);
      const after=await faceScreen(p);
      if(after.box===before.box)continue;
      assert.deepEqual(after.scroll,before.scroll,'picking a box must not scroll the document');
      assert.equal(after.frame,before.frame);assert.equal(after.progress,before.progress);expectFirstFaces(after,{initial:false});return after;
    }
  }finally{if(touch)await p.cdp('Emulation.setTouchEmulationEnabled',{enabled:false});}
  assert.fail('no drawn neighbour changed the selection');
}
