import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as app from '../docs/web/navy/app.mjs';

test('one-face previews and Apply use the proposed centre and size together, without mutating the draft',()=>{
  const draft={id:'synthetic-box',center:[3,1,.5],size:[5,2,1.5],quaternion:[1,0,0,0],category:'REGULAR_VEHICLE',note:'',verdict:null};
  const baseline=structuredClone(draft),size=[5,2,1.4],center=[3,1,.55];
  assert.equal(typeof app.withFaceGeometry,'function','the edit handoff needs both geometry fields');
  const g=app.withFaceGeometry(draft,size,center);
  assert.deepEqual(g,{...draft,size,center});assert.deepEqual(draft,baseline);
  assert.notEqual(g.size,size);assert.notEqual(g.center,center);
  assert.deepEqual(app.withFaceGeometry(draft,draft.size,center),{...draft,center},'equal dimensions can mean a real translation');
  assert.deepEqual(app.withFaceGeometry(draft,size),{...draft,size},'symmetric resizing keeps the current human centre');
  for(const bad of [null,[0,1],[0,0,Infinity],[0,0,1000.01],['0',0,0]])assert.equal(app.withFaceGeometry(draft,size,bad),null);
  for(const bad of [[0,1,2],[4,1,30.01],[4,NaN,1]])assert.equal(app.withFaceGeometry(draft,bad,center),null);
});

test('both entries give all six faces an accessible non-drag alternative without removing symmetric controls',async()=>{
  for(const route of ['index.html','web/navy/index.html']){
    const html=await readFile(new URL('../docs/'+route,import.meta.url),'utf8');
    const control=html.match(/<select\b[^>]*id="face-step-side"[^>]*>([\s\S]*?)<\/select>/);
    assert.ok(control,route+' needs a one-face selector');
    assert.match(html,/<label[^>]*for="face-step-side"/);
    assert.deepEqual(new Set([...control[1].matchAll(/value="([^"]+)"/g)].map(m=>m[1])),new Set(['length:1','length:-1','width:1','width:-1','height:1','height:-1']));
    assert.match(control[1],/value="height:-1"[^>]*selected[^>]*>아랫면</);
    for(const id of ['face-side-shrink','face-side-grow'])assert.match(html,new RegExp('<button[^>]*id="'+id+'"[^>]*aria-label="[^"]+"'));
    for(const axis of ['length','width','height'])for(const sign of ['-1','1'])assert.ok(html.includes(`data-size-axis="${axis}" data-size-step="${sign}"`));
  }
});

test('permitted rounded rotation does not let the opposite world face creep in the main scene',async()=>{
  const {proposalWireCorners:corners}=await import('../docs/web/navy/mira_render.mjs');
  const pose={tx_m:1,ty_m:-3,tz_m:.62,length_m:4,width_m:2,height_m:1.4,qw:.7976,qx:.5982,qy:0,qz:0};
  const adjusted={...pose,width_m:1.9,ty_m:pose.ty_m-.05*.28,tz_m:pose.tz_m-.05*.96};
  const a=corners(pose),b=corners(adjusted);for(let i=0;i<8;i++){
    const shift=Math.hypot(...['x','y','z'].map(k=>b[i][k]-a[i][k]));
    assert.ok(Math.abs(shift-(i&2?.1:0))<1e-12,`corner ${i} travelled ${shift} m`);
  }
  assert.equal(pose.qw,.7976);assert.equal(adjusted.qx,.5982);
});
