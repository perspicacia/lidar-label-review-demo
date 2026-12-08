import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const src = new URL('../docs/web/navy/', import.meta.url);
test('one UI boots only with the selected transport, never implicit HTTP', async () => {
  const mod = await import(new URL('app.mjs', src));
  assert.equal(typeof mod.boot, 'function', 'entry must explicitly inject its transport');
  const text = await readFile(new URL('app.mjs', src), 'utf8');
  assert.ok(!/typeof document[^\n]*\bboot\(\)/.test(text));
});
test('workbench has relative Pages assets and explains the local-only verdict',async()=>{
  const html=await readFile(new URL('index.html',src),'utf8');
  assert.match(html,/src="\.\/pages_entry\.mjs\?v=public\d+"/);
  assert.match(html,/href="\.\/style\.css\?v=public\d+"/);
  assert.doesNotMatch(html,/이 탭에만 저장|storage-scope|저장하고 다음/);
  assert.match(html,/<span id="saved-state"[^>]*role="status"/);
  assert.match(html,/이 브라우저.*다시 열/);
});
