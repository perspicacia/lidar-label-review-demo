// Run against an isolated, ready loopback page: use native coordinates rather than locator.click()/tap(),
// which retarget a moving button. `page.mouse.click` must send trusted input (including on macOS WebKit).
import assert from 'node:assert/strict';

const actions = ['smaller', 'larger', 'reset'];
async function state(page) {
  return page.evaluate(async () => {
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    const $ = id => document.getElementById(id);
    const rect = el => { const {x,y,width,height} = el.getBoundingClientRect(); return {x,y,width,height}; };
    const panel = $('scene-photo'), view = $('object-views');
    const buttons = Object.fromEntries(['camera-resize', ...[...$('camera-size-controls').children].map(b => b.id)]
      .map(id => [id,rect($(id))]));
    const cloud = rect($('cloud')), pin = $('scene-locator').querySelector('circle');
    const hits = Object.fromEntries(Object.entries(buttons).map(([id,r]) => [id,
      document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')?.id === id]));
    return {cloud, card:rect(panel), tools:rect($('camera-size-controls')), label:rect($('canvas-target')),
      anchor:[cloud.x+Number(pin.getAttribute('cx')),cloud.y+Number(pin.getAttribute('cy'))], hits,
      width:rect(panel).width, corner:panel.dataset.corner, buttons, menu:!$('camera-size-controls').hidden,
      focus:document.activeElement?.id, frame:view.dataset.frame, box:view.dataset.box, phase:$('saved-state').dataset.phase,
      note:$('review-note').value, verdict:[...document.querySelectorAll('[data-verdict][aria-pressed=true]')].map(b=>b.dataset.verdict),
      photoSource:[panel.dataset.sync,!$('camera-reference').hidden,$('camera-detail').dataset.edges||'0'],
      progress:$('progress').textContent, dialog:$('camera-dialog').open, scroll:[scrollX,scrollY]};
  });
}
function center(r) { return [r.x+r.width/2, r.y+r.height/2]; }
function sameReview(a,b) {
  for (const k of ['frame','box','phase','progress','verdict','note','photoSource','dialog','scroll']) assert.deepEqual(b[k],a[k],k);
}
export async function clickMacPhotoChoice(page) {
  const before = await state(page);
  await page.mouse.click(...center(before.buttons['camera-resize']));
  const opened = await state(page);
  assert.ok(opened.menu); assert.equal(opened.focus,'camera-resize');
  const point = center(opened.buttons['camera-size-larger']);
  await page.mouse.click(...point);
  const grown = await state(page);
  assert.ok(grown.menu && grown.width > before.width,
    `trusted WebKit click at ${point}: ${before.width}→${grown.width}, menu=${grown.menu}, focus=${grown.focus}`);
  sameReview(before,grown);
  return {point, widths:[before.width,grown.width], focus:grown.focus};
}

export async function repeatNarrowPhotoTap(page) {
  const before = await state(page);
  await page.touchscreen.tap(...center(before.buttons['camera-resize']));
  const opened = await state(page), r = opened.buttons['camera-size-smaller'];
  assert.ok(opened.menu && r.width >= 44 && r.height >= 44);
  // The historical 320×533 point (158,287) is inside the button, not necessarily its centre.
  const point = [Math.round(r.x + r.width - 7), Math.round(r.y + 7)];
  await page.touchscreen.tap(...point);
  const smaller = await state(page);
  await page.touchscreen.tap(...point); // Never reacquire the button by ID between taps.
  const limit = await state(page);
  assert.ok(smaller.width < before.width && limit.width === smaller.width);
  assert.ok(limit.menu && limit.box === before.box,
    `repeat at ${point}: ${before.width}→${smaller.width}→${limit.width}, menu=${limit.menu}, box=${before.box}→${limit.box}`);
  for (const key of actions) assert.deepEqual(limit.buttons[`camera-size-${key}`],opened.buttons[`camera-size-${key}`],key);
  sameReview(before,limit);
  return {point, widths:[before.width,smaller.width,limit.width], box:limit.box};
}

function checkExposed(s) {
  const {cloud:v, label:l, anchor:[x,y]} = s;
  const overlaps = (a,b) => a.x < b.x+b.width && b.x < a.x+a.width && a.y < b.y+b.height && b.y < a.y+a.height;
  for (const r of [s.card,s.tools]) {
    assert.ok(r.x >= v.x-.02 && r.y >= v.y-.02 && r.x+r.width <= v.x+v.width+.02 && r.y+r.height <= v.y+v.height+.02,'in canvas');
    assert.ok(x < r.x || x > r.x+r.width || y < r.y || y > r.y+r.height,'uncovered source anchor');
    assert.ok(!overlaps(l,r),`uncovered selected name ${JSON.stringify({name:l,rect:r,width:s.width,corner:s.corner})}`);
  }
  for (const [id,r] of Object.entries(s.buttons)) assert.ok(r.width >= 44 && r.height >= 44 && s.hits[id],`unreachable ${id}: ${JSON.stringify(r)}`);
}
// Reach both stops and reset using the points published on OPEN, not new locators after each resize.
export async function stationaryChoices(page, input='mouse') {
  const press = async (x,y) => {
    if(input==='touch') return page.touchscreen.tap(x,y);
    if(input!=='pen') return page.mouse.click(x,y);
    for(const [type,buttons] of [['mousePressed',1],['mouseReleased',0]])
      await page.cdp('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons,pointerType:'pen',clickCount:1});
  };
  const before = await state(page);
  await press(...center(before.buttons['camera-resize']));
  const opened = await state(page); assert.ok(opened.menu);checkExposed(opened);
  const widths=[before.width];
  const push = async action => {
    await press(...center(opened.buttons[`camera-size-${action}`]));
    const s = await state(page);assert.ok(s.menu);sameReview(before,s);checkExposed(s);
    for (const key of actions) assert.deepEqual(s.buttons[`camera-size-${key}`],opened.buttons[`camera-size-${key}`],`stationary ${key} after ${action} at ${s.width}`);
    widths.push(s.width);return s.width;
  };
  for (const action of ['smaller','larger']) {
    let stopped=false;for(let i=0;i<64;i++){const last=widths.at(-1),w=await push(action);if(w===last){stopped=true;break;}assert.ok(action==='smaller'?w<last:w>last);}
    assert.ok(stopped,`bounded ${action}`);
  }
  assert.equal(await push('reset'),before.width);
  assert.deepEqual((await state(page)).card,opened.card,'reset returns to the original adjacent berth when it still fits');
  return {input, points:actions.map(a=>center(opened.buttons[`camera-size-${a}`])), widths};
}

export async function outsideSizeClick(page) {
  // Assistive activation has no preceding pointer or keyboard event. A real click outside
  // must dismiss without swallowing the destination's action or editing a box.
  const before = await state(page);
  await page.evaluate(() => document.getElementById('camera-resize').click());
  const opened = await state(page);assert.ok(opened.menu);
  const point = await page.evaluate(() => {const r=document.querySelector('h1').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];});
  await page.mouse.click(...point);
  const end=await state(page);
  assert.ok(!end.menu,'a real outside click without a menu focusout dismisses the choices');
  assert.notEqual(end.focus,'camera-resize');sameReview(before,end);
  // Even an outside action that preserves focus must dismiss on click, not only on blur.
  await page.evaluate(()=>{
    document.getElementById('camera-resize').click();
    document.querySelector('h1').addEventListener('mousedown',e=>e.preventDefault(),{once:true});
  });
  await page.mouse.click(...point);assert.ok(!(await state(page)).menu,'outside click without a focus transition');
  // Assistive click also leaves a working Escape path.
  await page.evaluate(()=>document.getElementById('camera-resize').click());
  await page.keyboard.press('Escape');assert.ok(!(await state(page)).menu,'Escape after focusless activation');
  return {outside:point,focus:end.focus};
}

export async function keyboardSizeChoices(page) {
  const before = await state(page), key=k=>page.keyboard.press(k);
  const focus=id=>page.evaluate(id=>document.getElementById(id).focus({preventScroll:true}),id);
  await focus('camera-resize'); await key('Enter'); assert.ok((await state(page)).menu);
  for(const [action,press] of [['smaller','Enter'],['larger','Space'],['reset','Enter']]) {
    await key('Tab');const s=await state(page);assert.equal(s.focus,`camera-size-${action}`);
    await key(press); const t=await state(page); sameReview(before,t);checkExposed(t);
    if(action==='smaller')assert.ok(t.width<s.width);if(action==='larger')assert.ok(t.width>s.width);
  }
  await key('Tab');let s=await state(page);assert.equal(s.focus,'camera-expand');assert.ok(!s.menu,'Tab leaves without a trap');
  await focus('camera-resize');await key('Space');await key('Tab');await key('Escape');
  s=await state(page);assert.equal(s.focus,'camera-resize');assert.ok(!s.menu);
  await key('Enter');await key('Shift+Tab');s=await state(page);assert.equal(s.focus,'scene-photo-toggle');assert.ok(!s.menu);
  await focus('camera-resize');await key('Enter');await page.evaluate(()=>document.activeElement.blur());
  assert.ok(!(await state(page)).menu,'a genuine null-relatedTarget blur still dismisses');
  await focus('camera-resize');await key('Enter');await focus('cloud');s=await state(page);assert.ok(!s.menu);assert.equal(s.focus,'cloud');
  await focus('camera-resize');await key('ArrowRight');const larger=await state(page);assert.ok(larger.width>before.width);
  await key('ArrowLeft');await key('Home');s=await state(page);assert.equal(s.width,before.width);sameReview(before,s);
  return {tabExit:'camera-expand',reverseExit:'scene-photo-toggle',escapeFocus:'camera-resize',widths:[before.width,larger.width,s.width]};
}

export async function foldSizeChoices(page) {
  const a=await state(page);await page.mouse.click(...center(a.buttons['camera-resize']));
  let s=await state(page);await page.mouse.click(...center(s.buttons['camera-size-larger']));const grown=await state(page);
  const summary=()=>page.evaluate(()=>{const r=document.getElementById('scene-photo-toggle').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]});
  await page.mouse.click(...await summary());s=await state(page);assert.ok(!s.menu);assert.ok(!await page.evaluate(()=>document.getElementById('scene-photo').open));
  await page.mouse.click(...await summary());s=await state(page);assert.ok(await page.evaluate(()=>document.getElementById('scene-photo').open));
  assert.equal(s.width,grown.width);assert.ok(!s.menu);sameReview(a,s);return {reopened:s.width};
}

export async function rotateSizeChoices(page) {
  const a=await state(page), initial=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));
  await page.touchscreen.tap(...center(a.buttons['camera-resize']));let s=await state(page);
  await page.touchscreen.tap(...center(s.buttons['camera-size-larger']));const chosen=await state(page);checkExposed(chosen);
  const sizes=[];
  for(const viewport of [{width:initial.height,height:initial.width},initial]) {
    await page.setViewportSize(viewport);s=await state(page);assert.ok(s.menu);checkExposed(s);
    assert.equal(s.width,chosen.width);assert.equal(s.box,a.box);assert.equal(s.phase,a.phase);assert.equal(s.progress,a.progress);
    const at=center(s.buttons['camera-size-smaller']);await page.touchscreen.tap(...at);
    const small=await state(page);assert.ok(small.width<s.width);checkExposed(small);
    assert.deepEqual(small.buttons['camera-size-smaller'],s.buttons['camera-size-smaller']);
    await page.touchscreen.tap(...center(s.buttons['camera-size-larger']));assert.equal((await state(page)).width,chosen.width);
    sizes.push({viewport,width:s.width,at});
  }
  return sizes;
}

