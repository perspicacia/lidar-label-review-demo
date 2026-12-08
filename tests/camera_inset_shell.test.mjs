import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const site=new URL('../docs/',import.meta.url);
for (const path of ['index.html','web/navy/index.html']) test(`${path}: a single collapsible front camera lives inside the point view`,async()=>{
  const doc=await readFile(new URL(path,site),'utf8');
  const view=doc.match(/<div class="canvas-wrap">([\s\S]*?)<\/section>/)?.[1]??'';
  const inset=view.match(/<details\b(?=[^>]*id="scene-photo")(?=[^>]*\bopen\b)[^>]*>([\s\S]*?)<\/details>/)?.[1];
  assert.ok(inset,'open the real photo inside the cloud viewport, not a sidebar or a modal only');
  assert.match(inset,/<summary\b[^>]*id="scene-photo-toggle"[^>]*aria-controls="scene-photo-content"/);
  for(const id of ['scene-photo-content','camera-preview','camera-detail','camera-reference','camera-expand','photo-evidence','camera-status']){
    assert.ok(inset.includes(`id="${id}"`),id); assert.equal(doc.split(`id="${id}"`).length,2,`${id} must not be duplicated`);
  }
  assert.match(inset,/<button\b[^>]*id="camera-reference"[^>]*hidden[^>]*>참고 사진 보기<\/button>/);
  const guide=doc.match(/<dialog\b[^>]*id="guide-dialog"[\s\S]*?<\/dialog>/)?.[0]??'';
  assert.ok(guide.includes('크게 보기')&&!guide.includes('‘겹쳐보기’'),'the guide must name the visible photo action');
  const judge=doc.match(/<section id="inspector"[\s\S]*?<\/section>/)[0];assert.ok(!judge.includes('camera-panel'));assert.ok(judge.includes('id="decision-fields"'));
});
