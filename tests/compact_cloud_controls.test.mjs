import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

for (const path of ['index.html','web/navy/index.html']) test(`${path}: remove the redundant visible cloud title, not the accessible scene`,async()=>{
  const html=await readFile(new URL(`../docs/${path}`,import.meta.url),'utf8');
  assert.match(html,/<a class="skip-link" href="#cloud">점군 화면으로 이동<\/a>/);
  assert.match(html,/<section id="view-area"[^>]+aria-label="3D 점군 보기"/);
  assert.ok(!/<strong\b[^>]*>\s*점군\s*<\/strong>/.test(html),'remove the title, keep the view controls');
  assert.match(html,/<canvas id="cloud"[^>]+tabindex="0"/);
});
