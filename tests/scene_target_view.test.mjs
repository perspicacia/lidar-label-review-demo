import test from 'node:test';
import assert from 'node:assert/strict';
import {createSceneTargetView} from '../docs/web/navy/scene_target_view.mjs';

// Only the element APIs used by the view; geometry/placement run through the real renderer.
function element() {
  const children=new Map(), attrs=new Map();
  return {hidden:true, textContent:'', dataset:{}, style:{removeProperty(k){delete this[k];}},
    getAttribute:k=>attrs.get(k)??null, setAttribute:(k,v)=>attrs.set(k,String(v)), removeAttribute:k=>attrs.delete(k),
    querySelector(s){if(!children.has(s))children.set(s,element());return children.get(s);},
    getBoundingClientRect:()=>({width:84,height:22})};
}

test('clearing a frame, empty selection or excluded box drops its description and only its own IDREF',()=>{
  const layer=element(), badge=element(), cloud=element();badge.id='canvas-target';
  const key='aria-describedby', keep=['review-mark-key','canvas-target-help','other\u00a0hint'];
  cloud.setAttribute(key,[keep[0],badge.id,...keep.slice(1)].join(' ')); // A previously selected or cached shell.
  const view=createSceneTargetView(layer,badge,cloud);
  const fields=()=>['mode','name','id'].map(part=>badge.querySelector('.locator-'+part).textContent);
  const refs=()=>cloud.getAttribute(key).split(' '); // A nonbreaking space is legal within one HTML ID.
  const corners=[{x:40,y:50,depth:4},{x:60,y:55,depth:4}];
  const selected={box:{name_ko:'승용차',track_uuid:'aaaaaaaa-1'},frame:'123',editing:true,corners,width:320,height:180};
  assert.ok(view.paint(selected));assert.deepEqual(fields(),['수정 중','승용차','#aaaaaaaa']);
  for(const clear of [()=>view.clear(),()=>view.paint({...selected,box:null}),()=>view.paint({...selected,frame:null})]) {
    clear();assert.deepEqual(fields(),['','','']);assert.deepEqual(refs(),keep);assert.equal(badge.hidden,true);
    const offscreen={...selected,box:{category:'BUS',track_uuid:'bbbbbbbb-2'},editing:false,corners:[]};
    view.paint(offscreen);view.paint(offscreen);
    assert.equal(badge.hidden,false);assert.equal(badge.querySelector('.locator-outside').hidden,false);
    assert.deepEqual(fields(),['선택','BUS','#bbbbbbbb']);
    assert.deepEqual(refs().filter(ref=>ref!==badge.id),keep);assert.equal(refs().filter(ref=>ref===badge.id).length,1);
  }
});
