import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../docs/',import.meta.url), text=async p=>readFile(new URL(p,root),'utf8');
test('the project URL itself opens the operable workspace without presentation links',async()=>{
 const html=await text('index.html');
 for(const id of ['cloud','frame-picker','verdict-hold','save-next','worklist-toggle','object-views'])assert.ok(html.includes(`id="${id}"`),`missing workbench control: ${id}`);
 assert.doesNotMatch(html,/<base\b/i);
 assert.match(html,/<script type="module" src="\.\/web\/navy\/pages_entry\.mjs\?v=public\d+"><\/script>/);
 for(const doc of [html,await text('web/navy/index.html')]){
  assert.doesNotMatch(doc,/href="[^"<>]*(?:\.pdf|\.pptx|presentation\/)|>발표 자료<\/a>/i);
  assert.match(doc,/이 탭에만 저장 · 서버 전송 없음/);
 }
});
