import test from 'node:test';
import assert from 'node:assert/strict';
import * as inset from '../docs/web/navy/camera_inset_size.mjs';
import {chooseInsetCorner} from '../docs/web/navy/camera_inset_layout.mjs';
const {clampInsetWidth} = inset;

const rect = (width, height) => ({width, height});
test('the inline size fits the actual cloud width and its height after the caption and header', () => {
  const card = rect(104, 152), thumb = rect(102, 52), cloud = rect(310, 230);
  const fit = (px, viewport = cloud) => clampInsetWidth(px, viewport, card, thumb);
  assert.ok(fit(1) >= 90 && fit(1) < 104, 'even the 104px default can shrink, with two 44px header controls');
  assert.equal(fit(130), 130, 'meaningful growth on the smallest portrait');
  assert.ok(fit(1000) <= (cloud.width - 12) / 2, 'keep a clear side of the cloud');
  const short = rect(1100, 225), cap = fit(1000, short);
  assert.ok(cap > 200 && (cap - 2) / (102 / 52) + 100 <= short.height - 12, 'bound the whole card, not just the image');
  assert.equal(clampInsetWidth(200, cloud, card, rect(0, 0)), null, 'a folded or unmeasurable thumbnail does not become a zero-width preference');
});

test('a pinned size group gets a clear hit area before other badges, but never at the expense of the selected anchor', () => {
  const controls={left:6,top:6,right:36,bottom:26};
  const others=[{left:64,top:6,right:94,bottom:26},{left:6,top:54,right:36,bottom:74},{left:64,top:54,right:94,bottom:74}];
  assert.equal(chooseInsetCorner(100,80,30,20,{controls,obstacles:others}),'tr');
  assert.equal(chooseInsetCorner(100,80,30,20,{controls,obstacles:others,anchor:{x:80,y:10}}),'bl');
  assert.equal(chooseInsetCorner(100,80,30,20,{controls,preferred:'bl'}),'bl','keep the adjacent dock on an exact tie, not on collision');
  assert.equal(chooseInsetCorner(100,80,30,20,{controls,preferred:'tl'}),'tr');
});

// Only stand in for browser layout and events. Exercise the controller wired to the real control IDs.
function fixture(corner = 'tl') {
  class El extends EventTarget {
    attrs = new Map(); dataset = {}; style = {getPropertyValue:k=>this.attrs.get(k)??'',
      setProperty:(k,v)=>this.attrs.set(k,v), removeProperty:k=>this.attrs.delete(k)};
    setAttribute(k,v) { this.attrs.set(k,v); }
    focus(options) { this.focusOptions = options; }
    setPointerCapture(id) { this.captured=id; }
    hasPointerCapture(id) { return this.captured===id; }
    releasePointerCapture(id) { assert.equal(this.captured,id);this.captured=null; }
    send(type, fields = {}) {
      const event = Object.assign(new Event(type,{cancelable:true}),fields);
      this.dispatchEvent(event);return event;
    }
  }
  const nodes = Object.fromEntries(['#camera-resize','#camera-size-controls','#camera-size-smaller',
    '#camera-size-larger','#camera-size-reset','.photo-thumb'].map(s=>[s,new El()]));
  const panel = new El(), viewport = rect(800,500), canvas = {getBoundingClientRect:()=>viewport};
  const env = {defaultWidth:160}, width = () => parseFloat(panel.style.getPropertyValue('--photo-user-width')) || env.defaultWidth;
  panel.open = true; panel.dataset.corner = corner; panel.querySelector = s=>nodes[s]; panel.ownerDocument=new El();
  nodes['.photo-thumb'].getBoundingClientRect = () => rect(width()-2,(width()-2)/1.95);
  panel.getBoundingClientRect = () => rect(width(),84 + (width()-2)/1.95);
  const menu = nodes['#camera-size-controls'];menu.hidden = true;
  const handle = nodes['#camera-resize'];let draws = 0;
  const controller = inset.createCameraInsetSize(panel, canvas, () => draws++);
  return {nodes, panel, handle, menu, env, width, viewport, controller, draws:()=>draws};
}

test('arrow keys change the photo from either dock; Home returns control to CSS after a resize', () => {
  for (const corner of ['tl','tr']) {
    const {handle, panel, width, viewport, env, controller} = fixture(corner);
    assert.equal(handle.send('keydown',{key:'ArrowRight'}).defaultPrevented,true);
    const grown=width();assert.ok(grown > 160);
    viewport.width = 310;controller.fit(viewport);assert.ok(width()<grown && width()<=149);
    viewport.width = 800; controller.fit(viewport);assert.equal(width(),grown,'retain the preference when room returns');
    handle.send('keydown',{key:'ArrowLeft'});assert.equal(width(),160);
    handle.send('keydown',{key:'Home'});assert.equal(panel.style.getPropertyValue('--photo-user-width'),'');
    env.defaultWidth=114;controller.fit(viewport);assert.equal(width(),114);
    assert.equal(handle.send('keydown',{key:'ArrowRight',metaKey:true}).defaultPrevented,false);assert.equal(width(),114);
  }
});

test('activate the handle for real smaller/larger/default actions; Escape or folding dismisses them', () => {
  const {handle, menu, nodes, panel, width, env} = fixture();
  assert.ok(menu.hidden);handle.send('click',{detail:0});
  assert.equal(menu.hidden,false);assert.equal(handle.attrs.get('aria-expanded'),'true');assert.equal(width(),160);
  nodes['#camera-size-smaller'].send('click');assert.ok(width()<160);
  nodes['#camera-size-larger'].send('click');assert.equal(width(),160);
  nodes['#camera-size-reset'].send('click');env.defaultWidth=114;assert.equal(width(),114);
  assert.equal(menu.send('keydown',{key:'Escape'}).defaultPrevented,true);
  assert.ok(menu.hidden);assert.equal(handle.attrs.get('aria-expanded'),'false');assert.deepEqual(handle.focusOptions,{preventScroll:true});
  handle.send('keydown',{key:'ArrowRight'});const grown=width();handle.send('click',{detail:1});
  panel.open=false;panel.send('toggle');assert.ok(menu.hidden);
  panel.open=true;panel.send('toggle');assert.equal(width(),grown);assert.ok(menu.hidden);
});

function pointer(handle, type, x, extra={}) {
  return handle.send(type, {pointerId:7, pointerType:'mouse', isPrimary:true, button:0, clientX:x, clientY:20, ...extra});
}
test('a captured pointer pulls the free edge out on either side, without a click or premature redocking', () => {
  for (const [corner, sign, pointerType] of [['tl',1,'mouse'],['br',-1,'touch']]) {
    const {controller, handle, width, menu, draws} = fixture(corner);
    pointer(handle,'pointerdown',110,{pointerType});assert.ok(handle.hasPointerCapture(7));
    assert.equal(controller.pinnedCorner,corner);
    pointer(handle,'pointermove',200,{pointerId:8,pointerType,isPrimary:false});assert.equal(width(),160);
    pointer(handle,'pointermove',110+sign*40,{pointerType});assert.equal(width(),200);
    assert.equal(controller.pinnedCorner,corner);const held=draws();
    pointer(handle,'pointerup',110+sign*50,{pointerType});assert.equal(width(),210,'also apply the final release coordinate');
    assert.equal(controller.pinnedCorner,null);assert.ok(!handle.hasPointerCapture(7));assert.ok(draws()>held,'rescore even at pointer release');
    handle.send('click',{detail:1,pointerType});assert.ok(menu.hidden,'the synthesized click after a drag is not a tap');
    pointer(handle,'pointerdown',110,{pointerType});pointer(handle,'pointerup',111,{pointerType});handle.send('click',{detail:1,pointerType});
    assert.equal(menu.hidden,false,'a normal tap after dragging still works');assert.equal(width(),210);
  }
});
test('cancellation or lost capture restores the prior preference, releases the dock and ignores a stray click', () => {
  for (const end of ['pointercancel','lostpointercapture']) {
    const {controller, handle, width, menu, env} = fixture();
    pointer(handle,'pointerdown',100,{button:2});assert.ok(!handle.hasPointerCapture(7));
    pointer(handle,'pointerdown',100);pointer(handle,'pointermove',140);assert.equal(width(),200);
    pointer(handle,end,140);assert.equal(controller.pinnedCorner,null);assert.ok(!handle.hasPointerCapture(7));
    handle.send('click',{detail:1});assert.ok(menu.hidden);
    env.defaultWidth=114;assert.equal(width(),114,'cancel from the default must restore CSS, not saved pixels');
  }
});

test('dock scoring includes the reachable size choices, but reserves no space when they are closed', () => {
  const {controller, panel, menu, handle} = fixture('br');
  const bounds=(left,top,right,bottom)=>({left,top,right,bottom,width:right-left,height:bottom-top});
  panel.getBoundingClientRect=()=>bounds(300,150,395,275);
  menu.getBoundingClientRect=()=>bounds(246,133,296,275);
  assert.deepEqual(controller.footprint(),panel.getBoundingClientRect());
  handle.send('click',{detail:0});assert.deepEqual(controller.footprint(),bounds(246,133,395,275));
  menu.send('keydown',{key:'Escape'});assert.deepEqual(controller.footprint(),panel.getBoundingClientRect());
});
