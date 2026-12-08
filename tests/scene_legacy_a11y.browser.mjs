// Run only on a disposable origin which can replay the original published entry byte-for-byte.
import assert from 'node:assert/strict';
import {watchScene,sceneSnapshot,assertAttached} from './scene_selection.browser.mjs';
const paint=page=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
async function cloudDescription(page){
  const ax=await page.cdp('Accessibility.getFullAXTree');
  const node=ax.nodes.find(n=>n.role?.value?.toLowerCase()==='canvas'&&n.name?.value?.includes('실측 점군'));
  assert.ok(node,'the actual cloud must remain in the accessibility tree');return node.description?.value??'';
}
export async function checkExcludedDescription(page,url){
  const origin=new URL(url);assert.ok(['localhost','127.0.0.1'].includes(origin.hostname));
  await watchScene(page);await page.goto('about:blank');await page.goto(url);
  await page.waitForFunction(()=>document.querySelector('#object-views')?.dataset.state==='ready',undefined,{timeout:30000});
  const start=await sceneSnapshot(page);assertAttached(start);const id=start.box.slice(0,8);
  assert.ok((await cloudDescription(page)).includes(id));await page.click('#verdict-exclude');await paint(page);
  const after=await cloudDescription(page);
  assert.ok(!after.includes(id),'excluded object still announced by canvas: '+id);assert.ok(after.includes('사람이 저장한 표시'));
  const stale=await page.evaluate(()=>({label:document.querySelector('#canvas-target').textContent,refs:document.querySelector('#cloud').getAttribute('aria-describedby'),writes:locQA.writes}));
  assert.ok(!stale.label.includes(id));assert.ok(!stale.refs.split(/\s+/).includes('canvas-target'));assert.deepEqual(stale.writes,[]);
  await page.click('#undo-exclude');await paint(page);assert.ok((await cloudDescription(page)).includes(id));return {box:start.box,hiddenRefs:stale.refs,restored:true,writes:stale.writes};
}
export async function checkMixedEntry(page,url,release){
  const expected=new URL(url);assert.ok(['localhost','127.0.0.1'].includes(expected.hostname));
  await watchScene(page);await page.goto('about:blank');await page.goto(url);
  await page.waitForFunction(tag=>new URL(location.href).searchParams.getAll('scene_release').includes(tag) || (window.locQA?.errors.length??0)>0,release,{timeout:10000});
  const landed=await page.url();const errors=await page.evaluate(()=>window.locQA?.errors??[]);assert.deepEqual(errors,[],'incompatible shells should recover before any control binding');
  // SearchParams.delete would re-encode the original URL in the test itself (%20, ~, or a bare key).
  const beforeHash=expected.href.split('#')[0];assert.equal(landed,beforeHash+(expected.search?'&':'?')+'scene_release='+release+expected.hash);
  if(expected.searchParams.get('qa_mix')==='persistent'){
    await page.waitForFunction(()=>document.querySelector('#canvas-empty')?.textContent.includes('새로고침'),undefined,{timeout:8000});
    return {mode:'persistent',boundedRetry:true};
  }
  await page.waitForFunction(()=>document.querySelector('#object-views')?.dataset.state==='ready',undefined,{timeout:40000});
  const result=await sceneSnapshot(page);assertAttached(result);assert.deepEqual(result.trace.writes,[]);
  return {mode:expected.searchParams.get('qa_mix'),box:result.box,release,writes:result.trace.writes};
}

export async function checkLoadingDescription(page,url){
  const origin=new URL(url);assert.ok(['localhost','127.0.0.1'].includes(origin.hostname));
  await watchScene(page);
  await page.cdp('Page.addScriptToEvaluateOnNewDocument',{source:`{const base=window.fetch;window.fetch=async function(u,init){const path=new URL(u?.url||u,location.href).pathname;if(window.locHold && path.includes('/demo/scenes/'))await new Promise(res=>window.locResume=res);return base.apply(this,arguments);};}`});
  await page.goto('about:blank');await page.goto(url);
  await page.waitForFunction(()=>document.querySelector('#object-views')?.dataset.state==='ready',undefined,{timeout:35000});
  const old=await sceneSnapshot(page);await page.evaluate(()=>window.locHold=true);await page.click('#frame-next');
  await page.waitForFunction(()=>typeof window.locResume==='function',undefined,{timeout:10000});
  let empty;try {empty=await cloudDescription(page);assert.ok(!empty.includes(old.box.slice(0,8)),'prior box still announced while a different frame loads');assert.ok(empty.includes('사람이 저장한 표시'));}
  finally{await page.evaluate(()=>{window.locHold=false;window.locResume();});}
  await page.waitForFunction(()=>document.querySelector('#object-views')?.dataset.state==='ready',undefined,{timeout:35000});
  const next=await sceneSnapshot(page);assert.notEqual(next.frame,old.frame);assertAttached(next);assert.ok((await cloudDescription(page)).includes(next.box.slice(0,8)));assert.deepEqual(next.trace.writes,[]);
  return {old:old.box,next:next.box,clearedDuringLoad:true,writes:next.trace.writes};
}
