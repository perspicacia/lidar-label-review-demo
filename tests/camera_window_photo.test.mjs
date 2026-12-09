import test from 'node:test';
import assert from 'node:assert/strict';
import {paintPhotoDetail} from '../docs/web/navy/workstation_views.mjs';

test('no camera paint is reported for a folded or unmeasurable thumbnail', () => {
  for(const [width,height] of [[0,0],[NaN,100],[195,0]]) {
    const canvas={parentElement:{getBoundingClientRect:()=>({width,height})},getContext:()=>assert.fail('empty thumbnail has no drawable surface')};
    assert.equal(paintPhotoDetail(canvas,{naturalWidth:1550,naturalHeight:900},[[10,20,30,40]]),false);
  }
});

test('a wide or tall photo window contains the same camera evidence without stretching or recropping it', () => {
  const image={naturalWidth:1550,naturalHeight:900};
  const lines=[[620,470,670,470],[670,470,670,510],[670,510,620,510],[620,510,620,470]];
  function paint(width,height) {
    let region;const edges=[];
    const ctx={setTransform(){},fillRect(){},beginPath(){},stroke(){},moveTo(x,y){edges.push([x,y]);},lineTo(x,y){edges.push([x,y]);},drawImage(src,...args){assert.equal(src,image);region=args;}};
    const canvas={parentElement:{getBoundingClientRect:()=>({width,height})},getContext:()=>ctx};
    assert.equal(paintPhotoDetail(canvas,image,lines),true);
    const [sx,sy,sw,sh,left,top,w,h]=region;
    assert.ok(Math.abs(w/sw-h/sh)<1e-7,'use the same scale on both axes');
    assert.ok(left>=-.001&&top>=-.001&&left+w<=width+.001&&top+h<=height+.001);
    assert.equal(edges.length,2*lines.length);
    lines.forEach((l,i)=>{for(const j of [0,1]) assert.deepEqual(edges[2*i+j].map(Math.round),[left+(l[2*j]-sx)*w/sw,top+(l[2*j+1]-sy)*h/sh].map(Math.round));});
    return region.slice(0,4);
  }
  const normal=paint(195,100);
  assert.deepEqual(paint(195,170),normal,'dragging only the frame height must not zoom or switch the camera evidence');
  assert.deepEqual(paint(360,100),normal,'a wider frame must not crop away the evidence');
});
