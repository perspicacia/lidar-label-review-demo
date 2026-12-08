// Operate only on a disposable review origin. Values are test inputs, not human labels.
import assert from 'node:assert/strict';
export const ready=page=>page.waitForFunction(()=>document.querySelector('#object-views')?.dataset.state==='ready' && !document.querySelector('#decision-fields').disabled,undefined,{timeout:45000});
export const saved=page=>page.waitForFunction(()=>document.querySelector('#saved-state')?.dataset.phase==='saved' && document.querySelector('#saved-state').textContent==='저장됨',undefined,{timeout:15000});
export const selected=page=>page.evaluate(()=>document.querySelector('#object-views').dataset.box);
export const summary=page=>page.evaluate(()=>({box:document.querySelector('#object-views').dataset.box,frame:document.querySelector('#object-views').dataset.frame,phase:document.querySelector('#saved-state').dataset.phase,verdict:document.querySelector('[data-verdict][aria-pressed=true]')?.dataset.verdict??null,note:document.querySelector('#review-note').value,progress:document.querySelector('#progress').textContent,inside:document.querySelector('#object-views').dataset.inside,dimensions:[...document.querySelectorAll('#size-fields input')].map(e=>e.valueAsNumber)}));
export async function watch(page){
 return page.cdp('Page.addScriptToEvaluateOnNewDocument',{source:`{window.qaErrors=[];window.qaWrites=[];addEventListener('error',e=>{if(e.message)qaErrors.push(e.message)});addEventListener('unhandledrejection',e=>qaErrors.push(String(e.reason)));const native=window.fetch;window.fetch=function(input,opts){const method=(opts?.method||input?.method||'GET').toUpperCase();if(!['GET','HEAD'].includes(method))qaWrites.push(method);return native.apply(this,arguments)};}`});
}
export async function assertQuiet(page){assert.deepEqual(await page.evaluate(()=>[window.qaErrors,window.qaWrites]),[[],[]]);}
export async function checkLiveBoxLink(page,plainURL,fragment,box){
 await page.goto('about:blank');await page.goto(plainURL);await ready(page);
 assert.notEqual(await selected(page),box);await page.goto(plainURL+fragment);
 await page.waitForFunction(box=>document.querySelector('#object-views').dataset.state==='ready' && document.querySelector('#object-views').dataset.box===box,box,{timeout:8000});
 assert.equal(await page.evaluate(()=>document.querySelector('#show-overview').getAttribute('aria-pressed')),'true');
}
export async function confirmHoldNext(page){
 await ready(page);const a=await summary(page);assert.equal(a.verdict,null);assert.equal(await page.evaluate(()=>!!document.querySelector('#storage-scope')),false);
 await page.click('#verdict-hold');assert.equal((await summary(page)).phase,'incomplete');assert.equal((await summary(page)).progress,a.progress);
 await page.fill('#review-note','QA 연습: 점이 적어 보류');await saved(page);const b=await summary(page);
 assert.equal(b.box,a.box);assert.equal(b.verdict,'hold');assert.equal(b.note,'QA 연습: 점이 적어 보류');assert.notEqual(b.progress,a.progress);
 await page.click('#save-next');await page.waitForFunction(box=>document.querySelector('#object-views').dataset.box!==box,a.box);const c=await summary(page);
 assert.equal(c.verdict,null);assert.equal(c.progress,b.progress);
 await page.click('#verdict-confirm');await saved(page);const d=await summary(page);assert.equal(d.verdict,'confirm');assert.equal(d.box,c.box);
 return [b,d];
}
// Both tabs must have loaded the identical frame+box baseline before the winner edits it.
export async function staleTab(writer,stale){
 const from=await summary(writer);assert.equal((await summary(stale)).box,from.box);
 await writer.click('#verdict-hold');await writer.fill('#review-note','QA 연습: 먼저 기록');await saved(writer);
 await stale.click('#verdict-exclude');await stale.fill('#review-note','QA 연습: 겹치는 입력');
 await stale.waitForFunction(()=>document.querySelector('#saved-state').dataset.phase==='conflict',undefined,{timeout:12000});
 const pending=await summary(stale);assert.equal(pending.note,'QA 연습: 겹치는 입력');
 await stale.click('#retry-save');await stale.waitForFunction(()=>!document.querySelector('#retry-save').disabled && !document.querySelector('#open-saved-review').hidden,undefined,{timeout:10000});
 assert.equal((await summary(stale)).phase,'conflict');assert.equal((await summary(stale)).note,pending.note);
 return {box:from.box,winner:(await summary(writer)).note,preservedUnwritten:pending.note};
}
export async function rejectQuotaAndRetry(page){
 await ready(page);const a=await summary(page);
 await page.evaluate(()=>{const native=Storage.prototype.setItem;window.qaFix=()=>{Storage.prototype.setItem=native;};Storage.prototype.setItem=function(k){if(/^navy\.pages\./.test(k))throw new DOMException('QA only','QuotaExceededError');return native.apply(this,arguments);};});
 await page.click('#verdict-hold');await page.fill('#review-note','QA 연습: 재시도');
 await page.waitForFunction(()=>!document.querySelector('#save-recovery').hidden,undefined,{timeout:10000});
 const b=await summary(page);assert.equal(b.phase,'failed');assert.equal(b.progress,a.progress);assert.equal(b.note,'QA 연습: 재시도');assert.equal(b.box,a.box);
 await page.evaluate(()=>window.qaFix());await page.click('#retry-save');await saved(page);assert.equal((await summary(page)).note,b.note);assert.equal(await selected(page),a.box);return b.phase;
}
