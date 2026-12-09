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
  const content=inset.split('</summary>')[1]; // A size action must not itself be the native fold or the modal opener.
  const edges=[...content.matchAll(/<span\b[^>]*data-photo-edge="([a-z]+)"[^>]*>/g)].map(m=>m[1]).sort();
  assert.deepEqual(edges, ['e','n','ne','nw','s','se','sw','w'], 'grab the actual four borders and four corners, not a button in the header');
  const handle=content.match(/<button\b[^>]*\bid="camera-resize"[^>]*>/)?.[0]??'';
  assert.match(handle,/type="button"/); assert.match(handle,/aria-label="[^"]*사진[^"]*크기[^"]*"/);
  assert.match(handle,/aria-expanded="false"/);assert.match(handle,/aria-controls="camera-size-controls"/);
  const choices=content.match(/<div\b[^>]*id="camera-size-controls"[^>]*\bhidden\b[^>]*>([\s\S]*?)<\/div>/)?.[1]??'';
  for(const action of ['smaller','larger','shorter','taller','reset'])assert.match(choices,new RegExp(`<button\\b[^>]*id="camera-size-${action}"[^>]*type="button"`));
  const guide=doc.match(/<dialog\b[^>]*id="guide-dialog"[\s\S]*?<\/dialog>/)?.[0]??'';
  assert.ok(guide.includes('크게 보기')&&!guide.includes('‘겹쳐보기’'),'the guide must name the visible photo action');
  assert.ok(guide.includes('사진 창') && guide.includes('테두리') && guide.includes('모서리') && guide.includes('기본'), 'distinguish dragging the inline window and restoring its default from opening the original');
  const judge=doc.match(/<section id="inspector"[\s\S]*?<\/section>/)[0];assert.ok(!judge.includes('camera-panel'));assert.ok(judge.includes('id="decision-fields"'));
});
