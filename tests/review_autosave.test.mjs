import test from 'node:test';
import assert from 'node:assert/strict';
import {createSession, draftFor} from '../docs/web/navy/triage_core.mjs';
import {createReviewAutosaver, resumeFrameIndex} from '../docs/web/navy/review_autosave.mjs';
const frame={timestamp_ns:'101',source_sha256:'s'};
const box={track_uuid:'b',category:'REGULAR_VEHICLE',tx_m:1,ty_m:2,tz_m:3,length_m:4,width_m:2,height_m:1.5,qw:1,qx:0,qy:0,qz:0};
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};}
function fixture(delay=5000){
 const session=createSession(frame,{timestamp_ns:'101',source_sha256:'s',annotation_sha256:'a',model_snapshot_sha256:'m',publisher_boxes:[box]});
 let remote=structuredClone(session.review), n=0, behavior={}; const phases=[], commits=[];
 const transport={async put(stamp,p){assert.equal(stamp,'101');n++;if(behavior.noWrite)throw Error('storage blocked');await behavior.gate?.(p);
   if(p.revision!==remote.revision){const e=Error('stale');e.status=409;throw e;}
   remote={...remote,revision:remote.revision+1,decisions:[structuredClone(p.decision)]};return structuredClone(remote);},
  async get(stamp){assert.equal(stamp,'101');if(behavior.noRead)throw Error('read blocked');return structuredClone(remote);}};
 const auto=createReviewAutosaver(transport,{delay,notify:(phase,msg)=>phases.push([phase,msg]),committed:obj=>commits.push([obj.latest,obj.written])});
 const draft={...draftFor(session,'b'),verdict:'confirm'};
 return {auto,draft,session,phases,commits,behavior,reads:()=>structuredClone(remote),n:()=>n,
   otherWrite(d){remote={...remote,revision:remote.revision+1,decisions:[structuredClone(d)]};}};
}

test('completed verdict is recorded without Next; opening and re-selecting are not extra revisions',async()=>{
 const f=fixture(5);assert.equal(await f.auto.flush(),true);assert.equal(f.n(),0);
 f.auto.edit(f.session,f.draft,{immediate:true});await f.auto.flush();assert.equal(f.n(),1);assert.equal(f.reads().decisions[0].verdict,'confirm');
 f.auto.edit(f.session,f.draft);await f.auto.flush();assert.equal(f.n(),1);assert.deepEqual(f.phases.at(-1)[0],'saved');
});
test('pause in valid input records automatically; incomplete reason/geometry and IME composition never count as a review',async()=>{
 const f=fixture(5);f.draft.verdict='hold';f.auto.edit(f.session,f.draft);assert.equal(await f.auto.flush(),false);
 f.draft.note='입';f.auto.edit(f.session,f.draft,{composing:true});assert.equal(await f.auto.flush(),false);
 assert.equal(f.n(),0);f.draft.note='점이 적어요';f.auto.edit(f.session,f.draft);
 await new Promise(r=>setTimeout(r,35));assert.equal(f.reads().decisions[0].note,'점이 적어요');
 f.draft.verdict='correct';f.auto.edit(f.session,f.draft);assert.equal(await f.auto.flush(),false);assert.equal(f.n(),1);
});
test('a pending navigation flush waits for the newest edit, not an earlier successful write',async()=>{
 const f=fixture(),gate=deferred(), entered=deferred();f.behavior.gate=()=>{entered.resolve();return gate.promise;};
 f.auto.edit(f.session,f.draft,{immediate:true});const nav=f.auto.flush();await entered.promise;
 f.draft.note='두 번째 입력';f.auto.edit(f.session,f.draft);gate.resolve();assert.equal(await nav,true);
 assert.deepEqual(f.commits,[[false,true],[true,true]]);assert.equal(f.reads().decisions[0].note,'두 번째 입력');assert.equal(f.n(),2);
});
test('if the newest input is incomplete, an earlier commit neither clears it nor authorizes flush',async()=>{
 const f=fixture(),gate=deferred(),entered=deferred();f.behavior.gate=()=>{entered.resolve();return gate.promise;};
 f.auto.edit(f.session,f.draft,{immediate:true});const pending=f.auto.flush();await entered.promise;
 f.draft.verdict='hold';f.auto.edit(f.session,f.draft);gate.resolve();assert.equal(await pending,false);
 assert.equal(f.reads().decisions[0].verdict,'confirm');assert.deepEqual(f.commits,[[false,true]]);assert.equal(f.phases.at(-1)[0],'incomplete');
});
test('retry after failed verification recognizes an already committed exact decision without a second write',async()=>{
 const f=fixture();f.behavior.noRead=true;f.auto.edit(f.session,f.draft);assert.equal(await f.auto.flush(),false);
 assert.ok(f.session.lockReason);assert.equal(f.commits.length,0);assert.equal(f.phases.at(-1)[0],'failed');
 delete f.behavior.noRead;assert.equal(await f.auto.retry(),true);assert.equal(f.n(),1);assert.equal(f.session.review.revision,1);assert.ok(!f.session.lockReason);
});
test('retry after quota failure only writes after freshly verifying an unchanged base',async()=>{
 const f=fixture();f.behavior.noWrite=true;f.auto.edit(f.session,f.draft);assert.equal(await f.auto.flush(),false);
 assert.equal(f.reads().revision,0);assert.equal(f.auto.blocked,true);delete f.behavior.noWrite;
 assert.equal(await f.auto.retry(),true);assert.equal(f.n(),2);assert.equal(f.reads().revision,1);
});
test('another tab changing the same base cannot be overwritten through retry',async()=>{
 const f=fixture();f.otherWrite({...f.draft,note:'다른 검수'});f.auto.edit(f.session,f.draft);assert.equal(await f.auto.flush(),false);
 assert.equal(await f.auto.retry(),false);assert.ok(f.session.lockReason);assert.equal(f.n(),1);assert.equal(f.reads().decisions[0].note,'다른 검수');assert.equal(f.phases.at(-1)[0],'conflict');
});
test('even a repeated verdict may not claim a fresh save on a stale tab',async()=>{
 const f=fixture();f.auto.edit(f.session,f.draft);await f.auto.flush();
 f.otherWrite({...f.draft,verdict:'hold',note:'다른 창'});f.auto.edit(f.session,f.draft);assert.equal(await f.auto.flush(),false);
 assert.equal(f.phases.at(-1)[0],'conflict');assert.equal(f.n(),1);assert.equal(f.reads().decisions[0].verdict,'hold');
});
test('reopening a plain link resumes a partly reviewed frame, while empty or conflicted queues use the initial frame',()=>{
 const row=(n,k,status='draft')=>({reviewed_count:n,matching_box_count:k,review_status:status});
 assert.equal(resumeFrameIndex([row(0,2),row(1,3)]),1);assert.equal(resumeFrameIndex([row(0,2),row(0,1)]),0);
 assert.equal(resumeFrameIndex([row(2,2),row(0,2)]),1);assert.equal(resumeFrameIndex([row(0,2),row(1,3,'conflict')]),0);
});