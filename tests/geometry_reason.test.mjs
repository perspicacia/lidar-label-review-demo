import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {displayTriageReason} from '../docs/web/navy/triage_core.mjs';

const scenes = new URL('../docs/demo/scenes/', import.meta.url);
const load = async frame => JSON.parse(await readFile(new URL(`${frame}.json`, scenes),'utf8'));
const sample = ['315967377160082000','3a5e5260-8b80-4402-a522-77be5415b946'];

test('the actual orange pedestrian names only length and asks the human to check measured points', async () => {
  const scene=await load(sample[0]), box=scene.publisher_boxes.find(b=>b.track_uuid===sample[1]);
  assert.equal(box.triage.model_id,'M003'); assert.equal(box.triage.level,'orange');
  assert.equal(displayTriageReason(box,scene), '기존 상자의 길이가 AI가 예상한 길이와 달라요. 실제 점을 보고 길이를 확인해 주세요.');
});

test('missing or mismatched comparison identity must not borrow a specific field', async () => {
  const scene=await load(sample[0]), box=scene.publisher_boxes.find(b=>b.track_uuid===sample[1]);
  const fallback='기존 상자와 AI의 예상이 달라요. 실제 점을 보고 기존 상자를 확인해 주세요.';
  for (const wrong of [undefined, {...scene,timestamp_ns:Number(scene.timestamp_ns)},
    {...scene,timestamp_ns:'315967376859506000'}, {...scene,source_sha256:'other'},
    {...scene,annotation_sha256:'other'}, {...scene,model_snapshot_sha256:'other'}]) {
    assert.equal(displayTriageReason(box,wrong),fallback);
  }
  assert.equal(displayTriageReason({...box,track_uuid:'unknown'},scene),fallback);
  assert.equal(displayTriageReason({...box,triage:{...box.triage,model_id:'M004'}},scene),fallback);
});

test('geometry hints require the selected scene’s own box when track and model IDs recur', async () => {
  const [a,b]=await Promise.all(['315967377160082000','315967388459554000'].map(load));
  const track='b4a9b541-9aab-4b73-8291-635dac02a740';
  const [boxA,boxB]=[a,b].map(scene=>scene.publisher_boxes.find(box=>box.track_uuid===track));
  assert.equal(boxA?.triage.model_id,'M033');
  assert.equal(boxB?.triage.model_id,'M033');
  assert.equal(displayTriageReason(boxA,a),'기존 상자의 길이가 AI가 예상한 길이와 달라요. 실제 점을 보고 길이를 확인해 주세요.');
  assert.equal(displayTriageReason(boxB,b),'AI가 예상한 길이와 너비가 기존 상자와 달라요. 실제 점을 보고 확인해 주세요.');

  const fallback='기존 상자와 AI의 예상이 달라요. 실제 점을 보고 기존 상자를 확인해 주세요.';
  assert.deepEqual({boxA_sceneB:displayTriageReason(boxA,b), boxB_sceneA:displayTriageReason(boxB,a)},
    {boxA_sceneB:fallback, boxB_sceneA:fallback});
  assert.equal(displayTriageReason({...boxA},a),fallback);
  for (const publisher_boxes of [undefined,null,{},[]]) {
    assert.equal(displayTriageReason(boxA,{...a,publisher_boxes}),fallback);
  }
});

test('other genuine differences are not called length differences', async () => {
  for (const [stamp,id,words] of [
    ['315967376859506000','5d730249-0e21-4789-acc1-6f89c9a656f1',['너비']],
    ['315967376859506000','465963cc-3956-4297-92b9-b58f90c3409c',['길이','너비']],
    ['315967386459636000','9c0920c5-534d-4783-93e7-46050264b7f5',['높이']],
    ['315967392460052000','f889b5bd-d466-48b8-98e4-48fbc83fe835',['위치','너비']]]) {
    const scene=await load(stamp), b=scene.publisher_boxes.find(b=>b.track_uuid===id);
    const text=displayTriageReason(b,scene);
    for (const word of ['위치','길이','너비','높이']) assert.equal(text.includes(word),words.includes(word),`${id}: ${word}`);
    assert.match(text,/실제 점/); assert.doesNotMatch(text,/두 상자|줄이|늘리/);
  }
});

test('each geometry flag in the public worklist resolves without changing the color or the data', async () => {
  const manifest=JSON.parse(await readFile(new URL('../frames.json',scenes),'utf8')); let specific=0;
  for (const {timestamp_ns} of manifest.frames) {
    const scene=await load(timestamp_ns), original=JSON.stringify(scene.publisher_boxes);
    for (const box of scene.publisher_boxes) {
      const text=displayTriageReason(box,scene);
      if (box.triage.level==='orange' && box.triage.reason.includes('중심(>1m)')) {
        assert.match(text,/길이|너비|높이|위치/);assert.match(text,/기존 상자/); specific++;
      } else assert.equal(text,displayTriageReason(box));
    }
    assert.equal(JSON.stringify(scene.publisher_boxes),original);
  }
  assert.equal(specific,118);
});
