import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const root=new URL('../docs/',import.meta.url);
const project=new URL('https://example.org/repo/');
for(const file of ['index.html','web/navy/index.html'])test(`${file} specifies the shared icon under the project directory`,async()=>{
 const html=await readFile(new URL(file,root),'utf8');
 const icon=html.match(/<link rel="icon" type="image\/svg\+xml" href="([^"\s]+)"\s*\/?\s*>/i);
 assert.ok(icon,'missing explicit project favicon');
 assert.equal(new URL(icon[1],new URL(file,project)).href,new URL('web/navy/review-icon.svg',project).href);
 assert.match(await readFile(new URL(icon[1],new URL(file,root)),'utf8'),/^<svg\b/);
});
