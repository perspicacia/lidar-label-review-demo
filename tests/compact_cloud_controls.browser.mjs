// Run after cold entry in a real browser. Compare button hit areas and the actual
// drawing surface, not just the wrapper or the absence of a title string.
import assert from 'node:assert/strict';
import {watchFaces,openFaces,faceScreen,expectFirstFaces} from './first_screen_faces.browser.mjs';

export async function cloudControls(page) {
  // The divider's layout frame and the canvas's ResizeObserver paint can be separate.
  await page.waitForFunction(()=>{const c=document.querySelector('#cloud'),r=c?.getBoundingClientRect(),d=Math.min(2,devicePixelRatio);
    return r && c.width===Math.round(r.width*d) && c.height===Math.round(r.height*d);},undefined,{timeout:3500});
  return page.evaluate(async () => {
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    const $ = q => document.querySelector(q);
    const box = e => { const {x,y,width:w,height:h} = e.getBoundingClientRect(); return {x,y,w,h}; };
    const cloud = $('#cloud');
    const controls = [...document.querySelectorAll('#view-toolbar button, .scene-color-options button')].map(e => {
      const r = box(e), hit = document.elementFromPoint(r.x+r.w/2,r.y+r.h/2);
      // A target can be 44px high and still paint its third line outside its fill in WebKit.
      const clipped=[], text=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
      for(let node; (node=text.nextNode());) {
        if(!node.textContent.trim()) continue;
        const range=new Range(); range.selectNodeContents(node);
        if([...range.getClientRects()].some(t=>t.width && (t.left<r.x-1 || t.right>r.x+r.w+1 || t.top<r.y-1 || t.bottom>r.y+r.h+1))) clipped.push(node.textContent.trim());
      }
      return {key:e.id || e.dataset.quickFilter, ...r, clipped, hit:!!hit && (e===hit || e.contains(hit))};
    });
    const v = visualViewport, photo = box($('#scene-photo')), c = box(cloud);
    const free = c.w * Math.max(0, Math.min(c.y+c.h,v.height)-c.y) - photo.w * Math.max(0, Math.min(photo.y+photo.h,v.height)-photo.y);
    return {viewport:[v.width,v.height], controls, cloud:c, photo, free, buffer:[cloud.width,cloud.height],
      dpr:Math.min(2,devicePixelRatio), scroll:[scrollX,scrollY], overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1,
      visibleTitle:[...$('#view-area').querySelectorAll('strong')].some(e=>e.textContent.trim()==='점군' && e.getBoundingClientRect().width>1),
      region:$('#view-area').getAttribute('aria-label'), skip:$('.skip-link').hash};
  });
}

export function expectCloudControls(s, {oneRow, minCloudHeight, minFree}={}) {
  assert.deepEqual(s.controls.map(r=>r.key),['zoom-in','zoom-out','mode-pan','mode-orbit','focus-selected','show-overview','red','orange','blue']);
  const middle = r => r.y+r.h/2, centres=s.controls.map(middle);
  if(oneRow!==undefined) assert.equal(Math.max(...centres)-Math.min(...centres)<2, oneRow, 'view buttons and color filters should share a row only when the scene pane has room');
  assert.equal(s.visibleTitle,false,'no standalone visual point-cloud title');
  assert.equal(s.region,'3D 점군 보기'); assert.equal(s.skip,'#cloud');
  assert.deepEqual(s.scroll,[0,0]); assert.equal(s.overflow,false);
  for(const r of s.controls) {
    assert.deepEqual(r.clipped,[],`${r.key}: every visible label line stays inside its button`);
    assert.ok(r.hit && r.w>=44 && r.h>=44 && r.x>=0 && r.x+r.w<=s.viewport[0]+1 && r.y>=0 && r.y+r.h<=s.viewport[1]+1,`${r.key} must be readable and operable in the first viewport`);
  }
  assert.deepEqual(s.buffer,[Math.round(s.cloud.w*s.dpr),Math.round(s.cloud.h*s.dpr)]);
  if(minCloudHeight!==undefined) assert.ok(s.cloud.h>=minCloudHeight,`return the freed row to the canvas (${s.cloud.h} < ${minCloudHeight})`);
  if(minFree!==undefined) assert.ok(s.free>=minFree,`visible cloud outside the open photo shrank (${s.free} < ${minFree})`);
}

// Calibrate to the actual pane; page gutters and classic scrollbars are not part
// of the filter row. At these widths WebKit can paint a third line outside a button.
export async function checkIntermediateFilterLabels(page,url) {
  await watchFaces(page);
  const initial=await openFaces(page,url,[1024,600]);
  const outside=1024-initial.cloud.width;
  for(const pane of [720,729,749]) {
    const faces=await openFaces(page,url,[Math.ceil(pane+outside),600]); expectFirstFaces(faces);
    const state=await cloudControls(page); expectCloudControls(state,{oneRow:true});
    assert.ok(state.cloud.w>=pane-.05 && state.cloud.w<pane+1.05,`exercise an actual ${pane}px pane`);
  }
}

// One unchanged window; reflow must follow the dragged rail rather than a viewport query.
export async function checkCloudBarReflow(page,url) {
  await watchFaces(page);
  const start=await openFaces(page,url,[1280,840]);
  const a=await cloudControls(page);
  // In the preceding release the real laptop buffer was 581 CSS px tall.
  expectCloudControls(a,{oneRow:true,minCloudHeight:581+44});
  const identity=s=>[s.frame,s.box,s.inside,s.shell,s.progress,s.phase];
  const seam=await page.evaluate(()=>{const r=document.querySelector('#object-views').getBoundingClientRect();return {x:r.left,y:r.top+28};});
  await page.mouse.move(seam.x,seam.y); await page.mouse.down();
  try {await page.mouse.move(seam.x-300,seam.y);} finally {await page.mouse.up();}
  const narrow=await cloudControls(page); expectCloudControls(narrow,{oneRow:false});
  assert.ok(narrow.cloud.w<a.cloud.w-250,'the physical drag must actually narrow the point view');
  const after=await faceScreen(page); expectFirstFaces(after);assert.deepEqual(identity(after),identity(start));
  await page.evaluate(()=>document.querySelector('#workspace-divider').focus({preventScroll:true}));
  await page.keyboard.press('Home'); const back=await cloudControls(page);
  expectCloudControls(back,{oneRow:true,minCloudHeight:a.cloud.h}); assert.deepEqual(back.cloud,a.cloud);
  const end=await faceScreen(page);expectFirstFaces(end);assert.deepEqual(identity(end),identity(start));
  await page.focus('#zoom-in');
  for (const {key} of a.controls.slice(1)) {
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.id||document.activeElement.dataset.quickFilter),key,'visual and keyboard order');
  }
  return {wide:a.cloud, narrow:narrow.cloud, restored:back.cloud, source:identity(end), tabOrder:a.controls.map(b=>b.key)};
}
