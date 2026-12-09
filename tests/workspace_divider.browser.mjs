// Both entry points take an owned QA page, a real entry URL, and [CSS width, height].
// No review actions, persistence, synthetic DOM pointer events or release-specific URL.
import assert from 'node:assert/strict';
import {watchFaces, openFaces, faceScreen, expectFirstFaces} from './first_screen_faces.browser.mjs';
import {photoSizeState} from './camera_inset_resize.browser.mjs';
import {sceneSnapshot} from './scene_selection.browser.mjs';

const near = (got, expected, label, tolerance = 1) =>
  assert.ok(Math.abs(got - expected) <= tolerance, `${label}: expected ${expected}, got ${got}`);
// Before the splitter, the rail was clamp(280px, 19% of the grid content box, 310px).
const defaultRail = width => Math.min(310, Math.max(280, width * .19));
const sizes = s => ({faces:s.faces.width, judge:s.judge.width, cloud:s.cloud.width, buffer:s.buffer[0]});

// A responsive thumbnail can legitimately change pixel size. Compare the painted endpoints
// in the source image, not screen coordinates or just the application's data-edges counter.
async function watchPhotoWire(page) {
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', {source:`(${function () {
    const proto = CanvasRenderingContext2D.prototype;
    let image, points;
    window.dividerPhotoWire = [];
    for (const name of ['drawImage','beginPath','moveTo','lineTo','stroke']) {
      const original = proto[name];
      proto[name] = function (...args) {
        if (this.canvas.id === 'camera-detail') {
          if (name === 'drawImage') { image = args.slice(1); window.dividerPhotoWire = []; }
          if (name === 'beginPath') points = [];
          if (image?.length === 8 && points) {
            const [sx,sy,sw,sh,x,y,w,h] = image;
            if (name === 'moveTo' || name === 'lineTo') points.push([name,
              Math.round((sx + (args[0]-x)*sw/w)*1000), Math.round((sy + (args[1]-y)*sh/h)*1000)]);
            if (name === 'stroke') window.dividerPhotoWire = points.slice();
          }
        }
        return original.apply(this, args);
      };
    }
  }.toString()})()`});
}

async function sample(page) {
  const photo = await photoSizeState(page); // waits for layout/ResizeObserver and the next paint
  const layout = await page.evaluate(() => {
    const el = id => document.getElementById(id);
    const rect = e => {const {left,right,top,bottom,width,height}=e.getBoundingClientRect();return {left,right,top,bottom,width,height};};
    const shown = e => !!e && e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0;
    const grid = el('review-workspace'), g = rect(grid), css = getComputedStyle(grid);
    const view=rect(el('view-area')), faces=rect(el('object-views')), judge=rect(el('inspector'));
    const sep=el('workspace-divider'), menu=el('rail-size-options'), cloud=el('cloud'), detail=el('camera-detail');
    const seam = pane => {
      const top=Math.max(0,view.top,pane.top), bottom=Math.min(innerHeight,view.bottom,pane.bottom);
      if (bottom-top < 4) return null;
      const x=(view.right+pane.left)/2, y=(top+bottom)/2, hit=document.elementFromPoint(x,y);
      return {x,y,hit:hit?.id||hit?.tagName,ok:!!sep && hit?.closest('#workspace-divider[role="separator"]')===sep};
    };
    const options = Object.fromEntries(['rail-narrower','rail-default','rail-wider'].map(id => {
      const e=menu?.querySelector('#'+id); if (!shown(e)) return [id,null];
      const r=rect(e), x=(r.left+r.right)/2, y=(r.top+r.bottom)/2;
      return [id,{x,y,hit:e.contains(document.elementFromPoint(x,y)),enabled:!e.disabled && e.getAttribute('aria-disabled')!=='true'}];
    }));
    return {viewport:[innerWidth,innerHeight],wide:matchMedia('(min-width: 900px)').matches,
      left:g.left+parseFloat(css.borderLeftWidth),right:g.right-parseFloat(css.borderRightWidth),
      view,faces,judge,caption:rect(el('review-caption')),list:rect(el('worklist')),tiles:rect(document.querySelector('.face-strip')),
      cloud:rect(cloud),buffer:[cloud.width,cloud.height],dpr:Math.min(2,devicePixelRatio),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1,
      sep:shown(sep),role:sep?.getAttribute('role'),orientation:sep?.getAttribute('aria-orientation'),tabIndex:sep?.tabIndex,
      seams:{faces:seam(faces),judge:seam(judge)},menu:shown(menu),options,
      evidence:{points:[el('object-views').dataset.inside,el('object-views').dataset.shell,el('point-display').textContent],
        verdicts:[...document.querySelectorAll('[data-verdict]')].map(e=>[e.dataset.verdict,e.getAttribute('aria-pressed')]),note:el('review-note').value,
        sync:el('scene-photo').dataset.sync,photoBox:detail.dataset.box,photoFrame:detail.dataset.frame,wire:window.dividerPhotoWire},
      controlsFit:[[view,'#zoom-in,#zoom-out,#focus-selected,#show-overview'],[judge,'[data-verdict],#save-next']].every(([r,sel])=>
        [...document.querySelectorAll(sel)].every(e=>{const b=rect(e);return b.width>=44 && b.height>=44 && b.left>=r.left-1 && b.right<=r.right+1;}))};
  });
  const {frame,selection,progress,phase,overview,open,dialog,sourceEdges,ref,scroll,snapshot}=photo;
  return {...layout,review:{frame,selection,progress,phase,overview,open,dialog,sourceEdges,ref,scroll,...layout.evidence},snapshot};
}

async function open(page,url,size) {
  await watchFaces(page); await watchPhotoWire(page); await openFaces(page,url,size);
  await page.waitForFunction(() => {
    const sync=document.querySelector('#scene-photo').dataset.sync, detail=document.querySelector('#camera-detail');
    return sync==='reference' || (sync==='matched' && (Number(detail.dataset.edges)>0 || document.querySelector('#camera-status').textContent.includes('사진 밖')));
  },undefined,{timeout:30000});
  expectFirstFaces(await faceScreen(page));
  const a=await sample(page), source=(await sceneSnapshot(page)).trace.source;
  assert.deepEqual(a.viewport,size); assert.deepEqual(a.review.scroll,[0,0]);
  assert.ok(a.review.frame && a.review.selection && source.length,'real selected source wire required');
  assert.equal(a.review.wire.length,2*a.review.sourceEdges,'paint the advertised source-photo segments');
  if (a.review.sourceEdges) assert.deepEqual([a.review.photoFrame,a.review.photoBox],[a.review.frame,a.review.selection]);
  return {a,source};
}

function layout(s,wide) {
  assert.equal(s.wide,wide,'wrong side of the 900px breakpoint');
  assert.equal(s.overflow,false,'horizontal document overflow');
  assert.deepEqual(s.buffer,[s.cloud.width,s.cloud.height].map(v=>Math.round(v*s.dpr)),'actual cloud backing must fit the displayed canvas');
  const full = (r,name) => {near(r.left,s.left,name+' left'); near(r.right,s.right,name+' right');};
  full(s.caption,'shortcuts'); full(s.list,'worklist'); near(s.list.top,s.caption.bottom,'worklist follows shortcuts');
  near(s.caption.top,Math.max(s.view.bottom,s.faces.bottom,s.judge.bottom),'shortcuts follow both panes');
  near(s.cloud.left,s.view.left,'cloud left'); near(s.cloud.right,s.view.right,'cloud right');
  assert.ok(s.controlsFit,'camera and verdict buttons must still fit their panes');
  if (wide) {
    near(s.view.left,s.left,'scene at grid start'); near(s.faces.right,s.right,'faces at grid end');
    near(s.faces.left,s.view.right,'face/scene join',2); near(s.judge.left,s.faces.left,'common join'); near(s.judge.right,s.faces.right,'same right edge');
    near(s.faces.top,s.view.top,'faces alongside scene'); near(s.judge.top,s.faces.bottom,'judge below faces');
    assert.ok(s.sep && s.role==='separator' && s.orientation==='vertical' && s.tabIndex>=0,'visible focusable vertical #workspace-divider required');
    // A legitimately open popover may cover part of the boundary until dismissed.
    if (!s.menu) for (const [row,point] of Object.entries(s.seams)) if (point) assert.ok(point.ok,`${row} boundary misses the separator: ${JSON.stringify(point)}`);
    assert.ok(s.seams.faces,'a physical face boundary is in view');
  } else {
    assert.ok(!s.sep && !s.menu && Object.values(s.options).every(v=>!v),'no separator or size controls on stacked screens');
    for (const name of ['view','cloud','faces','judge']) full(s[name],name);
    assert.ok(s.judge.top>=Math.max(s.faces.bottom,s.cloud.bottom)-1,'verdict below the evidence');
    const [w,h]=s.viewport;
    if ((w>=480 && w>h) || (w>=541 && h<=790)) assert.ok(s.tiles.bottom<=s.cloud.top+1,'landscape tiles stay beside tools, above the full-width cloud');
    else assert.ok(s.tiles.top>=s.cloud.bottom-1,'stacked portrait tiles follow the cloud');
  }
}
function checked(s,base,wide) {
  assert.deepEqual(s.snapshot,{writes:[],net:[],errors:[]},'storage writes, network writes and page errors');
  assert.deepEqual(s.review,base.review,'divider must not change selection, overview, verdict, points, source photo or scroll');
  layout(s,wide); return s;
}
function widthChange(a,b,delta,label) {
  near(b.faces.width-a.faces.width,delta,label+' faces'); near(b.judge.width-a.judge.width,delta,label+' judge');
  near(b.cloud.width-a.cloud.width,-delta,label+' cloud'); near(b.buffer[0]-a.buffer[0],-delta*a.dpr,label+' backing',1.1);
}
async function key(page,keyName) {
  // Do not introduce harness scroll by auto-scrolling a two-row separator into view.
  assert.ok(await page.evaluate(()=>{const e=document.getElementById('workspace-divider');e.focus({preventScroll:true});return document.activeElement===e;}));
  await page.keyboard.press(keyName);
}
async function mouseDrag(page,point,endX,whileHeld) {
  // Trusted browser input. A CDP held move with only buttons:1 (button:'none') can
  // drop Chromium's pointer capture and wrongly turn a working divider into a no-op.
  const send=(type,x,button,buttons)=>page.cdp('Input.dispatchMouseEvent',{
    type,x,y:point.y,button,buttons,clickCount:type==='mouseMoved'?0:1});
  await send('mouseMoved',point.x,'none',0); await send('mousePressed',point.x,'left',1);
  try {await send('mouseMoved',(point.x+endX)/2,'left',1); await send('mouseMoved',endX,'left',1); await whileHeld();}
  finally {await send('mouseReleased',endX,'left',0);}
}
async function roundTrip(page,source) {
  const end=(await sceneSnapshot(page)).trace.source;
  assert.equal(end.length,source.length,'restored selected cloud wire');
  source.forEach((p,i)=>p.forEach((v,j)=>near(end[i][j],v,'restored cloud projection')));
  expectFirstFaces(await faceScreen(page),{initial:false});
}

export async function exerciseDivider(page,url,size) {
  const {a,source}=await open(page,url,size), read=async()=>checked(await sample(page),a,true);
  checked(a,a,true); assert.equal(a.menu,false); near(a.faces.width,defaultRail(a.right-a.left),'original responsive rail width');
  const drag=async(before,row,endX,cancel=false)=>{
    const pt=before.seams[row]; let held;
    await mouseDrag(page,pt,endX,async()=>{held=await read(); if(cancel)await page.keyboard.press('Escape');});
    const after=await read(); assert.equal(after.menu,false,'a drag release is not a menu click');
    widthChange(cancel?before:held,after,0,cancel?'Escape cancels drag':'release preserves live size');
    return {held,after};
  };
  const first=a.seams.faces, left=(await drag(a,'faces',first.x-48)).after, gain=left.faces.width-a.faces.width;
  assert.ok(gain>1 && gain<=49,`left drag must widen the rail: ${a.faces.width} → ${left.faces.width}`); widthChange(a,left,gain,'left drag');
  const second=left.seams.judge?'judge':'faces';
  const back=(await drag(left,second,left.seams[second].x+gain)).after; widthChange(left,back,-gain,'right drag');
  const cancel=await drag(back,'faces',back.seams.faces.x-36,true); assert.ok(cancel.held.faces.width>back.faces.width+1,'Escape tested after a live movement');

  const max=(await drag(back,'faces',a.left+2)).after; await key(page,'ArrowLeft'); widthChange(max,await read(),0,'clamp at maximum');
  expectFirstFaces(await faceScreen(page),{initial:false});
  const min=(await drag(max,'faces',a.right-2)).after; await key(page,'ArrowRight'); widthChange(min,await read(),0,'clamp at minimum');
  expectFirstFaces(await faceScreen(page),{initial:false});
  assert.ok(max.faces.width-min.faces.width>=24 && min.faces.width<=a.faces.width+1 && max.faces.width>=left.faces.width-1,'bounded usable rail range');
  widthChange(a,left,Math.min(48,max.faces.width-a.faces.width),'unclamped pointer distance');
  await key(page,'ArrowLeft'); const plus=await read(); widthChange(min,plus,24,'ArrowLeft');
  await key(page,'ArrowRight'); const minus=await read(); widthChange(plus,minus,-24,'ArrowRight');
  // Get away from the default before Home, including layouts whose minimum IS the default.
  if (Math.abs(minus.faces.width-a.faces.width)<1) await key(page,'ArrowLeft');
  await key(page,'Home'); const home=await read(); widthChange(a,home,0,'Home restores the initial layout');

  const reveal=async(s,keyboard=false)=>{
    if (!s.menu) {if(keyboard) await key(page,'Enter'); else await page.mouse.click(s.seams.faces.x,s.seams.faces.y);}
    const open=await read(); assert.ok(open.menu && Object.values(open.options).every(v=>v?.hit),'all three choices must really be visible and hit-testable');
    widthChange(s,open,0,'opening options'); return open;
  };
  const choose=async(s,id)=>{const open=await reveal(s), choice=open.options[id];assert.ok(choice.enabled,id+' enabled');await page.mouse.click(choice.x,choice.y);return read();};
  const clicked=await reveal(home); await page.keyboard.press('Escape'); const closed=await read();
  assert.ok(!closed.menu && Object.values(closed.options).every(v=>!v),'Escape dismisses the size choices'); widthChange(clicked,closed,0,'menu dismissal');
  const entered=await reveal(closed,true), wider=await choose(entered,'rail-wider'), narrower=await choose(wider,'rail-narrower');
  assert.ok(wider.faces.width>entered.faces.width+1 && narrower.faces.width<wider.faces.width-1,'non-drag options widen and narrow');
  widthChange(entered,wider,wider.faces.width-entered.faces.width,'wider choice'); widthChange(wider,narrower,narrower.faces.width-wider.faces.width,'narrower choice');
  const changed=Math.abs(narrower.faces.width-a.faces.width)<1?await choose(narrower,'rail-wider'):narrower;
  let restored=await choose(changed,'rail-default'); widthChange(a,restored,0,'default choice');
  if (restored.menu) {await page.keyboard.press('Escape');restored=await read();} assert.ok(!restored.menu);
  await roundTrip(page,source);
  return {size,initial:sizes(a),dragLeft:sizes(left),dragRight:sizes(back),hitRows:['faces',second],min:sizes(min),max:sizes(max),
    keys:[min.faces.width,plus.faces.width,minus.faces.width,home.faces.width],choices:[wider.faces.width,narrower.faces.width,restored.faces.width],
    frame:a.review.frame,box:a.review.selection,points:a.review.points.slice(0,2),photoEdges:a.review.sourceEdges,...restored.snapshot};
}

// A swipe on the cloud would legitimately pan it; probe an inert part of the actual
// workspace at the former join. Check while held as well as after release.
async function inertDrag(page,s,x,touch,read) {
  const pt=await page.evaluate(x=>{
    const r=document.getElementById('view-area').getBoundingClientRect();
    for (let y=Math.ceil(Math.max(0,r.top))+2;y<Math.min(innerHeight,r.bottom)-2;y+=2) {
      const hit=document.elementFromPoint(x,y);
      if (hit?.closest('#view-area,#object-views,#inspector') && !hit.closest('canvas,button,a,input,select,textarea,summary,details,[role=button],[role=separator]')) return {x,y};
    }
    return null;
  },x);
  assert.ok(pt,'an inert on-screen pixel is required for the no-resize swipe');
  const endX=x>s.view.left+68?x-48:x+48;
  const unchanged=async()=>{const b=await read();assert.deepEqual(sizes(b),sizes(s),'stacked panes must not resize during a gesture');return b;};
  if (touch) {
    await page.cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    const send=(type,x)=>page.cdp('Input.dispatchTouchEvent',{type,touchPoints:x==null?[]:[{x,y:pt.y,id:1}]});
    let down=false;
    try {await send('touchStart',x);down=true;await send('touchMove',(x+endX)/2);await send('touchMove',endX);await unchanged();await send('touchEnd');down=false;}
    finally {try{if(down)await send('touchCancel');}finally{await page.cdp('Emulation.setTouchEmulationEnabled',{enabled:false});}}
  } else await mouseDrag(page,pt,endX,unchanged);
  await unchanged();return pt;
}
export async function exerciseStackedDivider(page,url,size) {
  const {a,source}=await open(page,url,size);checked(a,a,false);
  const read=async wide=>checked(await sample(page),a,wide);
  const resize=async([width,height])=>{await page.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:Math.min(width,height)<=490});
    const s=await read(width>=900);assert.deepEqual(s.viewport,[width,height]);return s;};
  const touch=await inertDrag(page,a,Math.max(a.left+40,a.right-defaultRail(a.right-a.left)),true,()=>read(false));
  const side=await resize([900,size[1]]);near(side.faces.width,defaultRail(side.right-side.left),'900px original rail');
  const customize=async()=>{await key(page,'Home');await key(page,'ArrowLeft');const b=await read(true);widthChange(side,b,24,'custom desktop width before stacking');return b;};
  const custom=await customize();
  // Establish the app's normal breakpoint restore/reset policy first. The same crossing
  // with a physical stacked swipe must then produce exactly the same desktop layout.
  await resize([899,size[1]]);const noSwipe=await resize([900,size[1]]);
  assert.ok([side,custom].some(s=>Math.abs(s.faces.width-noSwipe.faces.width)<=1),'return to the default or the chosen width');
  await customize();
  await key(page,'Enter');assert.ok((await read(true)).menu,'open the menu before crossing the breakpoint');
  const stack=await resize([899,size[1]]), mouse=await inertDrag(page,stack,custom.seams.faces.x,false,()=>read(false));
  const returned=await resize([900,size[1]]);assert.equal(returned.menu,false,'hidden options cannot resurrect on return');
  widthChange(noSwipe,returned,0,'a stacked drag cannot leak a width into desktop');
  await key(page,'ArrowLeft');const operated=await read(true);widthChange(returned,operated,24,'re-enabled divider at 900px');
  await key(page,'Home');widthChange(side,await read(true),0,'reset after breakpoint');
  const restored=await resize(size);assert.deepEqual(sizes(restored),sizes(a));await roundTrip(page,source);
  return {size,initial:sizes(a),touch,mouse,at900:sizes(side),custom900:sizes(custom),at899:sizes(stack),backAt900:sizes(returned),restored:sizes(restored),
    frame:a.review.frame,box:a.review.selection,points:a.review.points.slice(0,2),photoEdges:a.review.sourceEdges,...restored.snapshot};
}
