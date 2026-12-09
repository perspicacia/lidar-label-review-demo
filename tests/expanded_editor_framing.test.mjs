import test from 'node:test';
import assert from 'node:assert/strict';
import * as render from '../docs/web/navy/mira_render.mjs';
import {boxCorners} from '../docs/web/navy/core.mjs';

// One near ground return, two distant returns and one tall rotated source box.
const points=[[3,2,0],[-35,28,3],[49,10,3]],box={tx_m:-3,ty_m:-4,tz_m:6,length_m:9,width_m:4,height_m:12,qw:Math.cos(.4),qz:Math.sin(.4),qx:0,qy:0};
const scene={points,publisher_boxes:[box]},w=1356,h=1115;
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} vs ${b}`);

test('the open editor may translate the untouched overview only through genuinely unused lower space',()=>{
  const camera=render.fitSceneOverview(scene,w,h),before=structuredClone(camera),view=render.sceneProjection(camera,w,h);
  const all=[...points.map(([x,y,z])=>({x,y,z})),...boxCorners(box,true)],ys=all.map(p=>view.point(p).y);
  const room=render.overviewScrollRoom(scene,camera,w,h);close(room,Math.max(0,.95*h-Math.max(...ys)));
  assert.ok(room>0);const shifted=render.sceneProjection(camera,w,h,room);
  for(const p of all){const a=view.point(p),b=shifted.point(p);close(a.x,b.x);close(a.y+room,b.y);close(a.depth,b.depth);assert.ok(b.y<=.95*h+1e-7);}
  assert.deepEqual(camera,before);assert.equal(render.overviewScrollRoom({points:[],publisher_boxes:[]},camera,w,h),0);
});

test('invalid point rows leave the measured returns and original box scroll bounds intact',()=>{
  const camera=render.fitSceneOverview(scene,w,h);
  const room=(rows,boxes)=>render.overviewScrollRoom({points:rows,publisher_boxes:boxes},camera,w,h);
  const invalid=[null,{},[1,2],[NaN,0,3],[0,0,null]];
  assert.equal(room([points[0],...invalid,...points.slice(1)],[box]),room(points,[box]));
  const view=render.sceneProjection(camera,w,h);
  assert.equal(room([points[2],...invalid,points[0]],[]),.95*h-view.xyz(...points[0]).y);
  assert.equal(room(invalid,[box]),room([],[box]));
  assert.equal(room(invalid,[]),0);
});
