import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {loadFocusFrame} from '../docs/web/navy/focus_cloud.mjs';
const docs=new URL('../docs/', import.meta.url), frameId='315967377160082000';
const get=path=>readFile(new URL(path,docs));
const frames=JSON.parse(await get('demo/frames.json')).frames,frame=frames.find(f=>f.timestamp_ns===frameId);
const scene=JSON.parse(await get(`demo/scenes/${frameId}.json`));
const index=await get('web/focus-points/index.json'), xyz=await get(`web/focus-points/${frameId}.xyz`);
// Fetch streams decoded bytes but GitHub Pages leaves Content-Length at the compressed wire length.
const wire=(bytes,source=bytes)=>new Response(bytes,{headers:{'content-encoding':'gzip','content-length':String(gzipSync(source).byteLength)}});
const load=(meta,pts)=>loadFocusFrame(async path=>path.endsWith('index.json')?wire(meta):wire(pts),frame,scene,new AbortController().signal);
test('Pages-compressed manifest and point transfer still verify actual source XYZ',async()=>{
 const points=await load(index,xyz);assert.equal(points.length,frame.point_count*3);assert.equal(points[0],xyz.readFloatLE(0));
});
test('short decoded point data still fails its manifest size',async()=>{
 await assert.rejects(load(index,xyz.subarray(0,-12)),/실제 크기가 다릅니다/);
});
test('decoded index is capped even when compressed wire length is small',async()=>{
 await assert.rejects(load(Buffer.alloc(65537,32),xyz),/허용 크기/);
});
