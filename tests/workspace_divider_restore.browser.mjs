// A temporary viewport cap is not a new user preference. Use only an owned QA page.
import assert from 'node:assert/strict';
import {openFaces, watchFaces} from './first_screen_faces.browser.mjs';

async function rail(page) {
  return page.evaluate(async () => {
    // Layout, the divider's deferred clamp, and the following paint can occupy different frames.
    for (let i=0; i<3; i++) await new Promise(r=>requestAnimationFrame(r));
    const el=id=>document.getElementById(id), right=el('object-views'), r=right.getBoundingClientRect();
    return {x:r.left,y:r.top+30,width:r.width,judge:el('inspector').getBoundingClientRect().width,
      max:Number(el('workspace-divider').getAttribute('aria-valuemax')),wider:el('rail-wider').getAttribute('aria-disabled'),
      focus:document.activeElement.id, state:[right.dataset.frame,right.dataset.box,right.dataset.inside,right.dataset.shell,
        el('show-overview').getAttribute('aria-pressed'),el('saved-state').dataset.phase,el('progress').textContent,
        el('review-note').value,[...document.querySelectorAll('[data-verdict]')].map(b=>b.getAttribute('aria-pressed'))],
      guard:{storage:locQA.writes,net:locQA.netWrites,errors:locQA.errors}};
  });
}
const near=(a,b,name)=>assert.ok(Math.abs(a-b)<1,`${name}: expected ${b}, got ${a}`);
async function resize(page,width) {
  await page.cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
  await page.waitForFunction(w=>innerWidth===w,width);
  return rail(page);
}
export async function exerciseRailPreference(page,url,action='mouse') {
  assert.ok(['none','mouse','keyboard-button','arrow','narrow','reset'].includes(action));
  await watchFaces(page); await openFaces(page,url,[1440,900]);
  const before=await rail(page), target=600;
  assert.ok(before.max>target);
  assert.equal(await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.id,[before.x,before.y]),'workspace-divider');
  await page.mouse.move(before.x,before.y); await page.mouse.down();
  try {await page.mouse.move(before.x-(target-before.width),before.y);} finally {await page.mouse.up();}
  const wide=await rail(page), capped=await resize(page,900);
  near(wide.width,target,'deliberately chosen width'); near(capped.width,capped.max,'temporary cap');
  assert.ok(capped.width<wide.width-24); assert.equal(capped.wider,'true');

  const focus=id=>page.evaluate(id=>document.getElementById(id).focus({preventScroll:true}),id);
  if (action==='mouse' || action==='keyboard-button') {
    await page.mouse.click(capped.x,capped.y);
    const point=await page.evaluate(()=>{
      const b=document.getElementById('rail-wider'), r=b.getBoundingClientRect();
      const x=r.left+r.width/2,y=r.top+r.height/2; return {x,y,hit:document.elementFromPoint(x,y)?.id};
    });
    assert.equal(point.hit,'rail-wider','the disabled choice is still present for inspection');
    if (action==='mouse') await page.mouse.click(point.x,point.y);
    else {await focus('rail-wider');await page.keyboard.press('Enter');}
  } else if (action!=='none') {
    await focus('workspace-divider');
    await page.keyboard.press(action==='arrow'?'ArrowLeft':action==='narrow'?'ArrowRight':'Home');
  }
  const stopped=await rail(page), restored=await resize(page,1440);
  const expected=action==='reset'?before.width:action==='narrow'?capped.width-24:wide.width;
  near(stopped.width,action==='reset'?before.width:action==='narrow'?expected:capped.width,'visible width after input');
  if (action==='keyboard-button') assert.equal(stopped.focus,'rail-wider','disabled activation must not steal focus');
  near(restored.width,expected,'return to wide layout');
  for (const s of [before,wide,capped,stopped,restored]) {
    near(s.width,s.judge,'both panels change together'); assert.deepEqual(s.state,before.state);
    assert.deepEqual(s.guard,{storage:[],net:[],errors:[]},'no writes or ResizeObserver delivery errors');
  }
  return {action,initial:before.width,chosen:wide.width,capped:capped.width,restored:restored.width,guard:restored.guard};
}
