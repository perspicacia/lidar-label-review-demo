import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../docs/',import.meta.url);
test('both entries expose one scene-bound name, a non-picking pointer and a route back to the same size edit',async()=>{
  for(const name of ['index.html','web/navy/index.html']){
    const doc=await readFile(new URL(name,root),'utf8');
    assert.equal((doc.match(/id="scene-locator"/g)||[]).length,1);
    assert.match(doc,/<g id="scene-locator"[^>]*hidden/);
    assert.equal(doc.match(/<canvas id="cloud"[^>]*aria-describedby="([^"]+)"/)?.[1],'review-mark-key',`${name}: no selected box at cold start`);
    assert.match(doc,/<button id="face-locate"[^>]*type="button"[^>]*hidden[^>]*>장면에서 위치 보기<\/button>/);
    assert.match(doc,/<button id="return-to-size"[^>]*type="button"[^>]*hidden[^>]*>크기 수정으로 돌아가기<\/button>/);
  }
});

// A cold shell with everything except one named part. Binding an editor control is already too late.
function shellWithout(missing) {
  const node={querySelector, addEventListener(){assert.fail('bound an editor control on an incompatible entry');}};
  const message={textContent:''};
  function querySelector(s){return (s.match(/[\w-]+/g)??[]).includes(missing)?null:node;}
  return {querySelector,getElementById:id=>id==='canvas-empty'?message:querySelector(id),message};
}
const target='#frame=90071992547409931&box=00000000-0000-0000-0000-000000000001';
function locationAt(path='/work/') {
  return {href:`https://example.invalid${path}?v=edit8&v=%2f%20~&bare&scene_release=earlier${target}`,
    moves:[],replace(url){this.moves.push(url);this.href=url;}};
}
function expectOneRecovery(run,doc,loc,release) {
  const original=loc.href;run();assert.equal(loc.moves.length,1,'recover once');
  assert.equal(loc.href,original.replace(target,`&scene_release=${release}${target}`),'retain the exact query bytes, duplicate keys and fragment');
  assert.equal(doc.message.textContent,'');run();assert.equal(loc.moves.length,1);assert.match(doc.message.textContent,/새로고침/);
}

test('cached public4 direct boot rejects its tab-only adapter on both old and current HTML before binding',async()=>{
  const {boot}=await import('../docs/web/navy/app.mjs?v=public4');
  const {makePagesFetch}=await import('../docs/web/navy/pages_transport.mjs?v=public1');
  const html=await readFile(new URL('index.html',root),'utf8'), release=html.match(/pages_entry\.mjs\?v=(public\d+)"/)[1];
  try {
    for(const missing of ['scene-locator',null]){
      const doc=globalThis.document=shellWithout(missing),loc=globalThis.location=locationAt();
      // The original entry calls boot(makePagesFetch(...)) directly, with only tab storage.
      const tabOnly=makePagesFetch({base:'https://example.invalid/work/',nativeFetch:()=>assert.fail('fetched'),
        getStorage:()=>assert.fail('opened tab storage')});
      expectOneRecovery(()=>boot(tabOnly),doc,loc,release);
    }
  } finally {delete globalThis.document;delete globalThis.location;}
});

test('a partial shell, including either missing halo path, recovers once instead of entering the editor',async()=>{
  const entry=new URL('../docs/web/navy/pages_entry.mjs',import.meta.url);
  const {currentShell}=await import(entry);
  try {
    for(const missing of ['scene-locator','locator-halo','locator-brackets-under','locator-leader-under','locator-brackets',
      'locator-leader','locator-pin','canvas-target','locator-mode','locator-name','locator-id','locator-outside',
      'face-locate','return-to-size','face-edit-apply','face-step-side','face-side-shrink','face-side-grow','retry-save','scene-photo','scene-photo-toggle',
      'scene-photo-content','photo-thumb','camera-reference','camera-preview','camera-detail','camera-expand','photo-placeholder','camera-status','photo-evidence',
      'camera-resize','camera-size-controls','camera-size-smaller','camera-size-larger','camera-size-reset','data-photo-edge','camera-size-shorter','camera-size-taller','face-display','face-details',
      'review-workspace','workspace-divider','rail-size-options','rail-narrower','rail-default','rail-wider',
      'review-caption','progress','open-worklist','guide-open']){
      const doc=globalThis.document=shellWithout(missing),loc=globalThis.location=locationAt('/work/web/navy/');
      await import(`${entry}?missing=${missing}`); // Real opted-in entry; even constructing its file: transport would throw.
      assert.equal(loc.moves.length,1,`missing ${missing}`);
      assert.equal(currentShell(doc,loc),false);assert.equal(loc.moves.length,1);assert.match(doc.message.textContent,/새로고침/);
    }
  } finally {delete globalThis.document;delete globalThis.location;}
  const doc=shellWithout(null),loc=locationAt();assert.equal(currentShell(doc,loc),true);assert.deepEqual(loc.moves,[]);
});
test('a cached blue-labelled worklist cannot boot beside a green scene renderer',async()=>{
  const {currentShell}=await import('../docs/web/navy/app.mjs');
  const html=await readFile(new URL('index.html',root),'utf8'), release=html.match(/pages_entry\.mjs\?v=(public\d+)"/)[1];
  const doc=shellWithout(null),original=doc.getElementById,loc=locationAt();
  doc.getElementById=id=>id==='worklist'?{querySelector:q=>q.includes('초록')?null:original(id)}:original(id);
  expectOneRecovery(()=>currentShell(doc,loc),doc,loc,release);
});
test('the white locator has the same geometry backed by dark ink on dense pale returns',async()=>{
  const css=await readFile(new URL('web/navy/style.css',root),'utf8');
  for(const page of ['index.html','web/navy/index.html']){
    const html=await readFile(new URL(page,root),'utf8');
    assert.match(html,/<g class="locator-halo"[^>]*><path class="locator-brackets-under"\/><path class="locator-leader-under"\/><\/g>/);
  }
  assert.match(css,/\.locator-halo\s*\{[^}]*stroke:\s*#0a1b31;[^}]*stroke-width:\s*5/);
});
