import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const site=new URL('../docs/',import.meta.url);
const read=async(p)=>JSON.parse(await readFile(new URL(p,site),'utf8'));
const digest=b=>createHash('sha256').update(b).digest('hex');
test('every published scene starts without operator notes and uses the verified source files',async()=>{
 const all=await read('demo/frames.json'), points=await read('web/focus-points/index.json'), photos=await read('web/cameras/selected.json');
 assert.equal(all.frames.length,14);assert.equal(points.frames.length,14);assert.equal(photos.frames.length,14);assert.equal(all.license_id,'CC-BY-NC-SA-4.0');
 const ids=new Set();let boxes=0, rows=0;
 for(const f of all.frames){
   const t=f.timestamp_ns;assert.match(t,/^\d{18}$/);assert.ok(!ids.has(t));ids.add(t);
   const scene=await read(`demo/scenes/${t}.json`), rv=await read(`demo/reviews/${t}.json`);
   assert.equal(scene.timestamp_ns,t);assert.equal(rv.frame,t);assert.equal(scene.source_sha256,f.source_sha256);
   for (const k of ['source_sha256','annotation_sha256','model_snapshot_sha256'])assert.equal(scene[k],rv[k]);
   assert.deepEqual(rv.decisions,[]);assert.equal(rv.revision,0);assert.equal(rv.human_approved,false);assert.equal(f.reviewed_count,0);assert.equal(f.review_status,'draft');
   assert.equal(scene.publisher_boxes.length,f.matching_box_count);assert.equal(new Set(scene.publisher_boxes.map(b=>b.track_uuid)).size,f.matching_box_count);
   const detail=points.frames.find(x=>x.timestamp_ns===t), camera=photos.frames.find(x=>x.lidar_timestamp_ns===t);
   const xyz=await readFile(new URL(`web/focus-points/${t}.xyz`,site));
   assert.equal(xyz.length,f.point_count*12);assert.equal(digest(xyz),detail.sha256);
   const jpg=await readFile(new URL(`web/cameras/${camera.camera_timestamp_ns}.jpg`,site));
   assert.equal(jpg.length,camera.byte_count);assert.equal(digest(jpg),camera.sha256);
   boxes+=scene.publisher_boxes.length;rows+=f.point_count;
 }
 assert.equal(boxes,1271);assert.equal(rows,1376906);
});
