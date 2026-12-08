import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root = new URL('../docs/', import.meta.url);
const levels = [['red','빨강','근거 부족'], ['orange','주황','확인 필요'], ['blue','파랑','맞을 가능성 높음']];
for (const path of ['index.html','web/navy/index.html']) {
  test(`${path}: all three real filters are above the cloud without opening the list`, async () => {
    const html = await readFile(new URL(path,root),'utf8');
    const firstView = html.slice(html.indexOf('id="view-area"'),html.indexOf('<canvas id="cloud"'));
    for (const [level,name,meaning] of levels) {
      const btn = firstView.match(new RegExp(`<button[^>]*data-quick-filter="${level}"[^>]*>([\\s\\S]*?)</button>`));
      assert.ok(btn, `missing first-screen ${level} control`);
      assert.ok(btn[1].includes(name) && btn[1].includes(meaning) && btn[1].includes(`data-level-count="${level}"`));
      assert.equal((html.match(new RegExp(`data-filter="${level}"`,'g'))||[]).length,1,'keep the original worklist control');
    }
  });
}

test('both entries fetch one coherent version of the color UI, including the nested renderer',async()=>{
  const read = path => readFile(new URL(path,root),'utf8');
  const tag = (text,file) => text.match(new RegExp(`/${file.replace('.', '\\.')}\\?v=(public\\d+)`))?.[1];
  const release=tag(await read('web/navy/pages_entry.mjs'),'app.mjs');
  assert.ok(release);
  for(const path of ['index.html','web/navy/index.html']){
    const html=await read(path);
    assert.equal(tag(html,'style.css'),release);
    assert.equal(tag(html,'pages_entry.mjs'),release);
  }
  const app=await read('web/navy/app.mjs');
  assert.equal(tag(app,'workstation_views.mjs'),release);
  assert.equal(tag(app,'mira_render.mjs'),release);
  assert.equal(tag(await read('web/navy/workstation_views.mjs'),'mira_render.mjs'),release);
});
