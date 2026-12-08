import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../docs/',import.meta.url), text=async p=>readFile(new URL(p,root),'utf8');
for(const path of ['index.html','web/navy/index.html']){
 test(`${path}: the navy title and frame controls precede work; progress and shortcuts directly precede the worklist`,async()=>{
  const doc=await text(path),title='LiDAR 3D Label Review Assistant';
  assert.equal(doc.includes('라벨 검수 작업대'),false,'remove the redundant caption rather than hiding it');
  assert.deepEqual([...doc.matchAll(/<h1\b[^>]*>([^<]*)<\/h1>/g)].map(m=>m[1]),[title]);
  assert.ok(doc.includes(`<title>${title}</title>`));
  const mast=doc.match(/<header\b[^>]*id="masthead"[^>]*>([\s\S]*?)<\/header>/)?.[1]??'';
  for(const id of ['frame-prev','frame-picker','frame-next'])assert.ok(mast.includes(`id="${id}"`),id);
  const pos=id=>doc.indexOf(`id="${id}"`);
  assert.ok(pos('masthead')<pos('view-area')&&pos('view-area')<pos('review-caption')&&pos('object-views')<pos('review-caption')&&pos('inspector')<pos('review-caption'),'shortcuts follow the work, not the masthead');
  const nav=doc.match(/<nav\b[^>]*id="review-caption"[^>]*>([\s\S]*?)<\/nav>\s*<section id="worklist"/)?.[1]??'';
  for(const id of ['progress','open-worklist','guide-open']){assert.ok(nav.includes(`id="${id}"`),id);assert.equal(doc.split(`id="${id}"`).length,2);}
  assert.ok(!nav.includes('frame-picker'));
 });
}
test('closing the guide returns to its opener without stealing the next Tab',async()=>{
 const {wireGuideDialog}=await import('../docs/web/navy/app.mjs');
 // A pointer need not focus its button. A native modal remembers focus at open,
 // restores it at close(), then dispatches its close event in a later task.
 const opener=new EventTarget(), closer=new EventTarget(), modal=new EventTarget();
 let active='open-worklist', previous;
 opener.focus=()=>{active='guide-open';};
 modal.showModal=()=>{previous=active;active='guide-close';modal.open=true;};
 modal.close=()=>{modal.open=false;active=previous;};
 wireGuideDialog(opener,closer,modal);
 opener.dispatchEvent(new Event('click')); assert.equal(active,'guide-close');
 closer.dispatchEvent(new Event('click')); const restored=active;
 active='worklist-toggle'; modal.dispatchEvent(new Event('close'));
 assert.deepEqual([restored,active],['guide-open','worklist-toggle']);
});

test('the project URL itself opens the operable workspace without presentation links',async()=>{
 const html=await text('index.html');
 for(const id of ['cloud','frame-picker','verdict-hold','save-next','worklist-toggle','object-views'])assert.ok(html.includes(`id="${id}"`),`missing workbench control: ${id}`);
 assert.doesNotMatch(html,/<base\b/i);
 assert.match(html,/<script type="module" src="\.\/web\/navy\/pages_entry\.mjs\?v=public\d+"><\/script>/);
 for(const doc of [html,await text('web/navy/index.html')]){
  assert.doesNotMatch(doc,/href="[^"<>]*(?:\.pdf|\.pptx|presentation\/)|>발표 자료<\/a>/i);
  assert.doesNotMatch(doc,/storage-scope|class="demo-note"|저장하고 다음/);
  assert.match(doc,/<button id="save-next"[^>]*>다음(?: 상자)?<\/button>/);
  assert.match(doc,/<button id="retry-save"[^>]*>다시 시도<\/button>/);
 }
});
