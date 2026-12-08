// Real-input regression checks. Supply the specific disposable loopback origin; never use an operator tab.
import assert from 'node:assert/strict';
import {ready, saved, summary, watch, assertQuiet} from './review_autosave.browser.mjs';

async function frameKey(page,origin) {
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
  assert.ok(![8790,8791,8792,8794,18984,19457,19558].includes(Number(new URL(origin).port)));
  await ready(page);
  return page.evaluate(async origin=>{
    if(location.origin!==origin || location.pathname!=='/') throw Error('Disposable QA root required');
    const frame=document.querySelector('#object-views').dataset.frame;
    const seed=await (await fetch(`/demo/reviews/${frame}.json`)).json();
    if(seed.frame!==frame)throw Error('wrong seed');
    return ['navy.pages.review.v1',`${origin}/`,frame,seed.source_sha256,seed.annotation_sha256,seed.model_snapshot_sha256].join('|');
  },origin);
}
async function frameGate(page,origin,fault=null) {
  const key=await frameKey(page,origin);
  return page.evaluate(async ({key,fault})=>{
    const put=Storage.prototype.setItem, get=Storage.prototype.getItem;
    let release, failRead=false;
    const held=new Promise(resolve=>{void navigator.locks.request(key,()=>new Promise(done=>{release=done;resolve();}));});
    await held;
    const restore=()=>{Storage.prototype.setItem=put;Storage.prototype.getItem=get;};
    if(fault) {
      Storage.prototype.setItem=function(k,v){
        if(this!==localStorage || k!==key)return put.call(this,k,v);
        if(fault==='before-write'){restore();throw new DOMException('QA only','QuotaExceededError');}
        put.call(this,k,v);failRead=true;
      };
      Storage.prototype.getItem=function(k){
        if(failRead && this===localStorage && k===key){restore();throw Error('QA readback unavailable');}
        return get.call(this,k);
      };
    }
    window.qaEdgeGate={key,release,restore};return key;
  },{key,fault});
}
const queued=(page,key)=>page.waitForFunction(async key=>(await navigator.locks.query()).pending.some(x=>x.name===key),key,{timeout:8000});
const release=page=>page.evaluate(()=>window.qaEdgeGate.release());
const cleanup=page=>page.evaluate(()=>{window.qaEdgeGate.release();window.qaEdgeGate.restore();});
const head=(page,key)=>page.evaluate(key=>JSON.parse(localStorage.getItem(key))??{revision:0,decisions:[]},key);
const row=(record,id)=>record.decisions.find(d=>d.id===id);

export async function independentReasons(page,origin,from='hold',to='exclude') {
  const key=await frameGate(page,origin), first=`QA 연습: ${from} 사유`, second=`QA 연습: ${to} 별도 사유`;
  try {
    const a=await summary(page), before=await head(page,key);assert.equal(row(before,a.box),undefined,'use an unreviewed QA box');
    await page.click(`#verdict-${from}`);await page.fill('#review-note',first);await queued(page,key);
    await page.click(`#verdict-${to}`);const changed=await summary(page);
    assert.equal(changed.note,'','A different verdict must not inherit an in-flight reason');
    assert.equal(changed.verdict,to);assert.equal(changed.phase,'incomplete');
    await release(page);
    await page.waitForFunction(progress=>document.querySelector('#progress').textContent!==progress && document.querySelector('#saved-state').dataset.phase==='incomplete',a.progress,{timeout:10000});
    const prior=await head(page,key);assert.equal(prior.revision,before.revision+1);assert.equal(row(prior,a.box).verdict,from);assert.equal(row(prior,a.box).note,first);
    await page.fill('#review-note',second);await saved(page);
    const after=await head(page,key);assert.equal(after.revision,before.revision+2);assert.equal(row(after,a.box).verdict,to);assert.equal(row(after,a.box).note,second);
    assert.equal(after.decisions.length,prior.decisions.length);assert.equal((await summary(page)).box,a.box);await assertQuiet(page);
    return {from,to,earlier:prior.revision,later:after.revision,sameBox:true};
  } finally {await cleanup(page);}
}

export async function editableAfterRetry(page,origin,fault='before-write') {
  assert.ok(['before-write','after-write'].includes(fault));
  const key=await frameGate(page,origin,fault);
  try {
    const a=await summary(page), base=await head(page,key);assert.equal(row(base,a.box),undefined,'use an unreviewed QA box');
    await page.click('#verdict-confirm');await queued(page,key);
    await page.click('#verdict-hold');assert.equal((await summary(page)).phase,'incomplete');
    await release(page);
    await page.waitForFunction(()=>document.querySelector('#saved-state').dataset.phase==='failed',undefined,{timeout:10000});
    assert.equal(await page.evaluate(()=>document.querySelector('#review-note').matches(':disabled')),true);
    await page.click('#retry-save');
    await page.waitForFunction(()=>!document.querySelector('#retry-save').disabled && document.querySelector('#saved-state').dataset.phase==='incomplete',undefined,{timeout:10000});
    assert.equal(await page.evaluate(()=>document.querySelector('#review-note').matches(':disabled')),false,'A verified retry must unlock the newer incomplete input');
    assert.equal(await page.evaluate(()=>document.querySelector('#save-recovery').hidden),true);
    const recovered=await head(page,key), preexisting=fault==='after-write'?1:0;
    assert.equal(recovered.revision,base.revision+preexisting);assert.equal(row(recovered,a.box)?.verdict,preexisting?'confirm':undefined);
    assert.equal((await summary(page)).verdict,'hold');assert.equal((await summary(page)).note,'');
    const note='QA 연습: 복구한 뒤 입력한 보류 사유';
    await page.fill('#review-note',note);await saved(page);const end=await head(page,key);
    assert.equal(end.revision,recovered.revision+1);assert.equal(row(end,a.box)?.note,note);assert.equal(row(end,a.box)?.verdict,'hold');
    assert.equal((await summary(page)).box,a.box);assert.equal(end.decisions.length,base.decisions.length+1);await assertQuiet(page);
    return {fault,oldRevision:base.revision,recovered:recovered.revision,final:end.revision,editable:true};
  } finally {await cleanup(page);}
}

// Start with an unreviewed public cone on the QA root. Close the writer before making the reverse edit.
export async function exactHeightRoundTrip(space,writer,origin) {
  const key=await frameKey(writer,origin), original=await summary(writer), base=await head(writer,key);
  assert.equal(row(base,original.box),undefined);assert.equal(original.dimensions[2],0.9585189819335938);
  const step=async(page,sign)=>{await page.click('#face-edit-start');await page.click(`[data-size-axis="height"][data-size-step="${sign}"]`);return page.click('#face-edit-apply');};
  await step(writer,1);await saved(writer);
  const raised=await summary(writer), first=await head(writer,key);
  assert.equal(raised.verdict,'correct');assert.deepEqual(raised.dimensions.slice(0,2),original.dimensions.slice(0,2));
  assert.equal(raised.dimensions[2],original.dimensions[2]+0.1);assert.deepEqual(row(first,original.box).size,raised.dimensions);
  await assertQuiet(writer);await writer.close();
  const page=await space.newPage();await watch(page);
  await page.goto(`${origin}/web/navy/?qa=reverse#frame=${original.frame}&box=${original.box}`);await ready(page);
  assert.deepEqual((await summary(page)).dimensions,raised.dimensions);
  for(const accept of [false,true]){
    const receipt=await step(page,-1), dialog=receipt?.dialog??(await page.info()).dialog;
    assert.ok(dialog,'returning to source needs human confirmation, not a no-op correction');
    assert.match(JSON.stringify(dialog),/원래 상자와 같은 크기/);
    if(!accept){await page.dismissDialog();assert.deepEqual(await head(page,key),first);assert.deepEqual((await summary(page)).dimensions,raised.dimensions);}
    else await page.acceptDialog();
  }
  await saved(page);const after=await summary(page), last=await head(page,key);
  assert.equal(after.box,original.box);assert.equal(after.frame,original.frame);assert.equal(after.inside,original.inside);
  assert.equal(after.verdict,'confirm');assert.deepEqual(after.dimensions,original.dimensions);
  assert.equal(last.revision,first.revision+1);assert.equal(after.progress,raised.progress);
  assert.deepEqual(row(last,original.box),{id:original.box,verdict:'confirm'});await assertQuiet(page);
  return {page:page.label,before:original.dimensions[2],raised:raised.dimensions[2],restored:after.dimensions[2],inside:after.inside,progress:after.progress};
}

// Seed only an untouched frame on the disposable origin. Preserve the synthetic bad bytes for inspection.
export async function rejectOldNoOp(page,origin,scope,healthyFrame) {
  assert.ok(['localStorage','sessionStorage'].includes(scope));const key=await frameKey(page,origin), {frame,box}=await summary(page);
  const raw=JSON.stringify({binding:key,revision:1,decisions:[{id:box,verdict:'correct',note:'QA 연습: 변경값 없는 옛 기록'}]});
  await page.evaluate(({origin,key,raw,scope})=>{
    if(location.origin!==origin || localStorage.getItem(key)!==null || sessionStorage.getItem(key)!==null)throw Error('Use an unused disposable frame');
    window[scope].setItem(key,raw);
  },{origin,key,raw,scope});
  await watch(page);await page.goto(`${origin}/?qa=restored-${scope}#frame=${frame}&box=${box}`);
  await page.waitForFunction(()=>document.querySelector('#canvas-empty')?.textContent.includes('기록 확인 필요'),undefined,{timeout:12000});
  const result=await page.evaluate(async ({key,scope,raw,frame,healthyFrame})=>{
    const entry=new URL(document.querySelector('script[type=module]').src), version=entry.searchParams.get('v');
    const {makePagesFetch}=await import(new URL(`pages_transport.mjs?v=${version}`,entry));
    const api=makePagesFetch({base:new URL('../../',entry),nativeFetch:window.fetch.bind(window),getStorage:()=>localStorage,getLegacyStorage:()=>sessionStorage,getLocks:()=>navigator.locks});
    const frames=await (await api('/api/frames')).json(), bad=frames.frames.find(f=>f.timestamp_ns===frame), good=frames.frames.find(f=>f.timestamp_ns===healthyFrame);
    const refused=await api(`/api/review/${frame}`), other=await api(`/api/review/${healthyFrame}`);
    return {read:refused.status,status:bad.review_status,count:bad.reviewed_count,unchanged:window[scope].getItem(key)===raw,
      formLocked:document.querySelector('#decision-fields').disabled,good:other.status,healthy:good.review_status,healthyCount:good.reviewed_count,healthyRows:(await other.json()).decisions.length};
  },{key,scope,raw,frame,healthyFrame});
  assert.equal(result.read,409);assert.equal(result.status,'conflict');assert.equal(result.count,0);assert.ok(result.unchanged&&result.formLocked);
  assert.equal(result.good,200);assert.equal(result.healthy,'draft');assert.ok(result.healthyCount>0);assert.equal(result.healthyCount,result.healthyRows);
  await assertQuiet(page);return {scope,...result};
}
