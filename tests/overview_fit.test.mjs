import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as render from '../docs/web/navy/mira_render.mjs';
import {boxCorners} from '../docs/web/navy/core.mjs';
const root = new URL('../docs/demo/',import.meta.url);
const json = async path => JSON.parse(await readFile(new URL(path,root),'utf8'));

test('overview fits every delivered scene point and all 8 corners of every original box',async()=>{
  assert.equal(typeof render.fitSceneOverview,'function','fit the real extent, not a fixed multiple of its metre span');
  const {frames} = await json('frames.json');
  for (const frame of frames) {
    const scene = await json(`scenes/${frame.timestamp_ns}.json`);
    const corners = scene.publisher_boxes.flatMap(box=>boxCorners(box,true));
    for (const [w,h] of [[874,301],[357,168],[360,480]]) {
      const camera=render.fitSceneOverview(scene,w,h), view=render.sceneProjection(camera,w,h);
      const contained=p=>p && p.x>=w*.049 && p.x<=w*.951 && p.y>=h*.049 && p.y<=h*.951;
      assert.ok(scene.points.every(p=>contained(view.xyz(p[0],p[1],p[2]))),`scene points: ${frame.timestamp_ns}, ${w}×${h}`);
      const drawn=corners.map(view.point);
      assert.ok(drawn.every(contained),`source boxes: ${frame.timestamp_ns}, ${w}×${h}`);
      if(frame===frames[0] && w>h){const xs=drawn.map(c=>c.x);
        assert.ok(Math.max(...xs)-Math.min(...xs) > Math.min(w,h)*.7,'first-frame boxes must not be a tiny cluster');}
    }
  }
});

test('empty scenes do not produce an invalid camera; a single point still projects',()=>{
  assert.equal(typeof render.fitSceneOverview,'function');
  assert.equal(render.fitSceneOverview({points:[],publisher_boxes:[]},360,180),null);
  assert.equal(render.fitSceneOverview({points:[[1,2,3]],publisher_boxes:[]},0,180),null);
  const camera=render.fitSceneOverview({points:[[1,2,3]],publisher_boxes:[]},360,180);
  const p=render.sceneProjection(camera,360,180).xyz(1,2,3);
  assert.ok(p && Math.abs(p.x-180)<.01 && Math.abs(p.y-90)<.01);
});

test('all three overview outlines stay legible without changing source picks or focused ink',()=>{
  const original={track_uuid:'fixture',tx_m:1,ty_m:0,tz_m:0,length_m:4,width_m:2,height_m:1.5,qw:1,qx:0,qy:0,qz:0};
  const corners=boxCorners(original,true).map(render.sceneProjection(render.fitSourceCamera(original),357,168).point);
  const focus=render.focusNeighborhood(original),neighbor=render.focusNeighborhood({...original,tx_m:3});
  function stroke(level,selected,region) {
    const box={...original,triage:{level}};
    let ink,edges=0,anchors=0;
    const ctx={beginPath(){},moveTo(){},lineTo(){edges++;},rect(){anchors++;},fill(){},
      stroke(){ink=[this.strokeStyle,this.globalAlpha,this.lineWidth];}};
    const {hits,faces}=render.paintSourceWire(ctx,box,corners,selected,region);
    assert.equal(edges,12);assert.equal(hits.length,12);assert.equal(faces.length,6);
    assert.equal(anchors,selected&&region ? 8 : 0);
    return ink;
  }
  for(const [level,color] of Object.entries({blue:'#79bdfa',orange:'#efab65',red:'#f37d89'})) {
    assert.deepEqual(stroke(level,true,focus),[color,1,1.5]);
    assert.deepEqual(stroke(level,true,null),[color,1,1.5]);
    assert.deepEqual(stroke(level,false,neighbor),['#435361',1,.8]);
    const [ink,alpha,width]=stroke(level,false,null);
    assert.equal(ink,color);assert.equal(alpha,1,`${level} overview outline should not be faded`);
    assert.ok(width>=1.35 && width<1.5,'regular outlines should be clear but thinner than the selection');
  }
});
