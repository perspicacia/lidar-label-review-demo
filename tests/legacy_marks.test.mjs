import test from 'node:test';
import assert from 'node:assert/strict';
import {createSession,savedReviewMarks} from '../docs/web/navy/triage_core.mjs';
import {createReviewAutosaver} from '../docs/web/navy/review_autosave.mjs';
import {summarizeCategories} from '../docs/web/navy/category_summary.mjs';
const s='source', a='annotation', m='model';
const box=id=>({track_uuid:id,category:'REGULAR_VEHICLE',tx_m:0,ty_m:5,tz_m:0,length_m:4,width_m:2,height_m:1.8,qw:1,qx:0,qy:0,qz:0});
const decision=id=>({id,verdict:'hold',category:'REGULAR_VEHICLE',center:[0,5,0],size:[4,2,1.8],quaternion:[1,0,0,0],note:'이전 연습 메모'});
const f={timestamp_ns:'11',source_sha256:s},scene={...f,annotation_sha256:a,model_snapshot_sha256:m,publisher_boxes:['old-A','old-B'].map(box)};
const base={frame:'11',source_sha256:s,annotation_sha256:a,model_snapshot_sha256:m,status:'draft',human_approved:false,revision:2,decisions:['old-A','old-B'].map(decision),legacy_tab_only_ids:['old-A','old-B']};
test('a previous tab-only decision is visible but not counted as durably recorded; an explicit repeat promotes only that ID',async()=>{
 const session=createSession(f,scene,base),writes=[];let remote=structuredClone(base);
 assert.equal(savedReviewMarks('11',session.review).size,0);
 const index={annotation_sha256:a,frames:[{...f,boxes:scene.publisher_boxes.map(b=>({id:b.track_uuid,category:b.category}))}]};
 const counts=()=>summarizeCategories(index,new Map([['11',session.review]]),'11',m).recorded;
 assert.equal(counts(),0);const auto=createReviewAutosaver({get:async()=>structuredClone(remote),put:async(_,p)=>{writes.push(p.decision.id);remote={...base,revision:3,legacy_tab_only_ids:['old-B']};return structuredClone(remote);}});
 assert.equal(await auto.flush(),true);assert.deepEqual(writes,[]);
 auto.edit(session,decision('old-A'));assert.equal(await auto.flush(),true);assert.deepEqual(writes,['old-A']);assert.equal(counts(),1);assert.deepEqual([...savedReviewMarks('11',session.review).keys()],['old-A']);
});
test('a GET/PUT response still indicating tab-only is never reported as a newly saved decision',async()=>{
 const session=createSession(f,scene,base);const invalid={...base,revision:3};const phases=[];
 const auto=createReviewAutosaver({get:async()=>invalid,put:async()=>invalid},{notify:kind=>phases.push(kind)});
 auto.edit(session,decision('old-A'));assert.equal(await auto.flush(),false);assert.equal(await auto.retry(),false);assert.ok(!phases.includes('saved'));
});
