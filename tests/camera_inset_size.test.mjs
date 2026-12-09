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
function fixture(corner = 'tl') {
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

const edgeNames = ['n','s','e','w','ne','nw','se','sw'];
const box = (left,top,width,height) => ({left,top,width,height,right:left+width,bottom:top+height});
// Model only browser measurements and the CSS contract, including a nonzero canvas origin.
function windowFixture(corner='tl') {
  const panel = new El(), state = {view:box(34,53,800,500), defaultWidth:184, chrome:w=>w<150?96:70};
  const canvas = {getBoundingClientRect:()=>state.view};
  const nodes = Object.fromEntries(['#camera-resize','#camera-size-controls','#camera-size-smaller',
    '#camera-size-larger','#camera-size-shorter','#camera-size-taller','#camera-size-reset','.photo-thumb'].map(s=>[s,new El()]));
  const edges = Object.fromEntries(edgeNames.map(name=>{const el=new El();el.dataset.photoEdge=name;return [name,el];}));
  panel.querySelector = s=>nodes[s];
  panel.querySelectorAll = s=>s==='#scene-photo-content > [data-photo-edge]' ? Object.values(edges) : [];
  panel.open=true;panel.dataset.corner=corner;panel.ownerDocument=new El();
  panel.ownerDocument.defaultView={innerHeight:800};panel.clientTop=panel.clientLeft=1;
  const px = (k, fallback) => parseFloat(panel.style.getPropertyValue(`--photo-${k}`)) || fallback;
  const card = () => {
    const {left,top,width:w,height:h}=state.view, c=panel.dataset.corner;
    const width=panel.open?px('user-width',state.defaultWidth):44;
    const height=!panel.open?44:'windowHeight' in panel.dataset?px('user-height',0):state.chrome(width)+width/2;
    const manual=panel.open && 'windowRect' in panel.dataset;
    return box(left+(manual?px('left',0):c.endsWith('r')?w-width-6:6),
      top+(manual?px('top',0):c.startsWith('b')?h-height-6:6),width,height);
  };
  panel.getBoundingClientRect=card;
  nodes['.photo-thumb'].getBoundingClientRect=()=>{
    const {width,height}=card();return rect(width-2,panel.open?Math.max(44,height-state.chrome(width)):0);
  };
  const handle=nodes['#camera-resize'], menu=nodes['#camera-size-controls'];menu.hidden=true;
  const controller=inset.createCameraInsetSize(panel,canvas,()=>state.onLayout?.());
  return {panel,state,nodes,edges,handle,menu,card,controller};
}

test('all eight direct edges capture and follow fractional CSS pixels with the opposite side fixed', () => {
  for (const edge of edgeNames) {
    const {panel,handle,edges,card}=windowFixture();const target=edges[edge], before=card();
    const dx=edge.includes('w')?1.25:2.5, dy=edge.includes('n')?2.25:1.5;
    const expected=box(before.left+(edge.includes('w')?dx:0),before.top+(edge.includes('n')?dy:0),
      before.width+(edge.includes('w')?-dx:edge.includes('e')?dx:0),before.height+(edge.includes('n')?-dy:edge.includes('s')?dy:0));
    assert.ok(pointer(target,'pointerdown',100,{clientY:90,pointerType:'touch'}).defaultPrevented,edge);
    assert.ok(target.hasPointerCapture(7),edge);assert.deepEqual(handle.focusOptions,{preventScroll:true});
    pointer(target,'pointermove',100+dx,{clientY:90+dy,pointerType:'touch'});
    assert.deepEqual(card(),expected,edge);assert.equal(panel.dataset.windowRect,'');assert.equal(panel.dataset.windowHeight,'');
    pointer(target,'pointerup',100+dx,{clientY:90+dy,pointerType:'touch'});
    assert.ok(!target.hasPointerCapture(7));assert.deepEqual(card(),expected,`${edge} release`);
  }
});

test('a far corner pull bounds the entire border box and measures its wrapped chrome at the new width', () => {
  const {edges,card,state,nodes}=windowFixture('br'), {view}=state, initial=card();
  pointer(edges.nw,'pointerdown',400,{clientY:300});
  pointer(edges.nw,'pointermove',1400,{clientY:1300});
  const small=card();
  assert.equal(small.width,92);assert.equal(small.height,state.chrome(92)+44);
  assert.equal(small.right,initial.right);assert.equal(small.bottom,initial.bottom);
  assert.equal(nodes['.photo-thumb'].getBoundingClientRect().height,44);
  pointer(edges.nw,'pointerup',-1400,{clientY:-1300});
  const large=card();assert.equal(large.width,(view.width-12)/2);assert.equal(large.height,view.height-12);
  assert.equal(large.right,initial.right);assert.equal(large.bottom,initial.bottom);assert.equal(large.top,view.top+6);
});

test('in a short canvas narrowing stops before the caption would push the 44px thumbnail out of the card', () => {
  const {edges,card,state}=windowFixture('br');state.view=box(34,53,680,180);
  state.chrome=w=>w<150?148:70;const initial=card();
  pointer(edges.w,'pointerdown',300);pointer(edges.w,'pointerup',500);
  const result=card();assert.ok(result.width>=150 && result.width<=151,'narrow to the first width where the content fits');
  assert.ok(result.height>=state.chrome(result.width)+44 && result.height<=state.view.height-12);
  assert.equal(result.right,initial.right);assert.equal(result.top,initial.top);
});

test('the secondary grip and vertical keys still act on the free edge after the card has left its dock', () => {
  const {edges,handle,card}=windowFixture('br');
  pointer(edges.se,'pointerdown',100,{clientY:100});pointer(edges.se,'pointerup',70,{clientY:82});const held=card();
  pointer(handle,'pointerdown',100);pointer(handle,'pointerup',88);assert.equal(card().width,held.width+12);
  assert.equal(card().right,held.right);assert.equal(card().left,held.left-12);
  handle.send('keydown',{key:'ArrowDown'});assert.equal(card().height,held.height+24);assert.equal(card().bottom,held.bottom);
});

test('a captured edge remains under the pointer if layout moves the canvas on screen', () => {
  const {edges,card,state}=windowFixture(), v=state.view, before=card();
  pointer(edges.se,'pointerdown',before.right,{clientY:before.bottom});state.view=box(v.left-15,v.top-10,v.width,v.height);
  pointer(edges.se,'pointerup',before.right,{clientY:before.bottom});const after=card();
  assert.equal(after.right,before.right);assert.equal(after.bottom,before.bottom);
  assert.equal(after.left-state.view.left,before.left-v.left);assert.equal(after.top-state.view.top,before.top-v.top);
});

test('rotation fits both dimensions and canvas-local position without overwriting the chosen rectangle', () => {
  const {edges,card,state,controller}=windowFixture('br');const originalView=state.view;
  pointer(edges.nw,'pointerdown',200,{clientY:150});pointer(edges.nw,'pointerup',120,{clientY:100});
  const chosen=card();state.view=box(13,-42,300,170);controller.fit(state.view);
  const small=card(), v=state.view;
  assert.ok(small.width<chosen.width && small.width<=(v.width-12)/2);
  assert.ok(small.height<chosen.height && small.height>=state.chrome(small.width)+44);
  assert.ok(small.left>=v.left+6 && small.top>=v.top+6 && small.right<=v.right-6 && small.bottom<=v.bottom-6);
  state.view=originalView;controller.fit();assert.deepEqual(card(),chosen);
  state.chrome=()=>chosen.height-14;controller.fit();
  assert.equal(card().height,state.chrome()+44,'a newly wrapped caption cannot consume the thumbnail');
  assert.ok(card().bottom<=originalView.bottom-6);
});

for (const [input, dx] of [['larger',24],['smaller',-24],['ArrowRight',24],['ArrowLeft',-24]]) {
  test(`first ${input} changes only the docked photo width`, () => {
    for (const corner of ['tl','br']) {
      const {handle,nodes,panel,card}=windowFixture(corner), before=card();
      if (input.startsWith('Arrow')) assert.ok(handle.send('keydown',{key:input}).defaultPrevented);
      else { handle.send('click'); nodes[`#camera-size-${input}`].send('click'); }
      const after=card();
      assert.equal(after.width,before.width+dx);assert.equal(after.height,before.height,'keep the measured border-box height');
      assert.equal(after.top,before.top);assert.equal(after[corner==='tl'?'left':'right'],before[corner==='tl'?'left':'right']);
      assert.equal(panel.dataset.windowRect,undefined,'leave positioning to the automatic dock');
    }
  });
}

test('narrowing past a caption wrap preserves height except for the 44px thumbnail floor', () => {
  const {state,nodes,handle,card}=windowFixture();state.chrome=w=>w<170?140:70;
  const before=card();handle.send('click');nodes['#camera-size-smaller'].send('click');const after=card();
  assert.ok(after.width<before.width && after.width>=before.width-24);
  assert.equal(after.height,Math.max(before.height,state.chrome(after.width)+44));
  assert.ok(nodes['.photo-thumb'].getBoundingClientRect().height>=44);
});

test('vertical keys and touch choices change height by 24 without seizing the responsive width or default dock', () => {
  const {handle,nodes,panel,card,menu,state}=windowFixture('br'), before=card();
  assert.equal(handle.send('keydown',{key:'ArrowDown'}).defaultPrevented,true);
  assert.equal(card().height,before.height+24);assert.equal(card().bottom,before.bottom);
  assert.equal(handle.send('keydown',{key:'ArrowUp',shiftKey:true}).defaultPrevented,false);
  assert.equal(card().height,before.height+24);assert.equal(handle.send('keydown',{key:'ArrowUp'}).defaultPrevented,true);
  assert.deepEqual(card(),before);assert.equal(panel.dataset.windowRect,undefined);
  handle.send('click',{detail:0});nodes['#camera-size-taller'].send('click');assert.equal(card().height,before.height+24);
  nodes['#camera-size-shorter'].send('click');assert.equal(card().height,before.height);assert.ok(!menu.hidden);
  assert.equal(panel.style.getPropertyValue('--photo-user-width'),'');state.defaultWidth+=10;
  assert.equal(card().width,state.defaultWidth);
  nodes['#camera-size-smaller'].send('click');assert.equal(card().width,state.defaultWidth-24);assert.equal(card().height,before.height);
  nodes['#camera-size-reset'].send('click');assert.equal(card().width,state.defaultWidth);
  assert.equal(panel.dataset.windowHeight,undefined);assert.equal(panel.style.getPropertyValue('--photo-user-height'),'');
});

test('a clear custom rectangle ignores dock scores, folds to the compact dock, reopens exactly, and resets to CSS', () => {
  const {handle,panel,edges,card,state,controller}=windowFixture();const pin={x:600,y:400};let picks=0;
  const dock=()=>controller.dock(state.view,()=>{picks++;return 'br';},pin);
  pointer(edges.nw,'pointerdown',80,{clientY:90});pointer(edges.nw,'pointermove',101,{clientY:102});
  const chosen=card();dock();assert.deepEqual(card(),chosen);assert.equal(picks,0);
  pointer(edges.nw,'pointerup',101,{clientY:102});dock();assert.deepEqual(card(),chosen);assert.equal(picks,0);
  panel.open=false;panel.send('toggle');dock();assert.equal(panel.dataset.corner,'br');
  assert.equal(panel.dataset.windowRect,undefined);assert.equal(panel.dataset.windowHeight,undefined);
  assert.equal(card().width,44);assert.equal(card().right,state.view.right-6);
  panel.open=true;panel.send('toggle');dock();assert.deepEqual(card(),chosen);
  handle.send('keydown',{key:'Home'});dock();assert.equal(panel.dataset.windowRect,undefined);
  for (const k of ['user-width','user-height','left','top']) assert.equal(panel.style.getPropertyValue(`--photo-${k}`),'');
  assert.equal(card().width,state.defaultWidth);assert.equal(card().right,state.view.right-6);
});

test('a growing edge stops at the selected canvas-local pin, then reverses without moving the other edge', () => {
  for (const [corner,edge,axis,sign] of [['tl','e','x',1],['br','w','x',-1],['tl','s','y',1],['br','n','y',-1]]) {
    const {edges,card,state,controller}=windowFixture(corner), {view}=state, before=card();
    const pin={x:before.left-view.left+before.width/2,y:before.top-view.top+before.height/2};
    pin[axis]+=sign*((axis==='x'?before.width:before.height)/2+18);
    const dock=()=>controller.dock(view,()=>corner,pin);dock();
    const move=(type,d)=>pointer(edges[edge],type,100+(axis==='x'?sign*d:0),{clientY:100+(axis==='y'?sign*d:0)});
    move('pointerdown',0);move('pointermove',80);dock();const hit=card();
    const tip=edge==='e'?hit.right-view.left:edge==='w'?hit.left-view.left:edge==='s'?hit.bottom-view.top:hit.top-view.top;
    assert.ok(sign*(pin[axis]-tip)>0 && sign*(pin[axis]-tip)<=6,edge);
    const fixed={e:'left',w:'right',n:'bottom',s:'top'}[edge];assert.equal(hit[fixed],before[fixed]);
    move('pointerup',8);dock();assert.equal(card()[axis==='x'?'width':'height'],before[axis==='x'?'width':'height']+8);
    assert.equal(card()[fixed],before[fixed]);
  }
});

test('a pin newly projected inside the held card can use the existing safe dock, but only after release', () => {
  const {edges,card,state,controller}=windowFixture(), v=state.view;
  pointer(edges.se,'pointerdown',100,{clientY:100});pointer(edges.se,'pointermove',110,{clientY:110});
  const held=card(), pin={x:held.left-v.left+40,y:held.top-v.top+50};
  const dock=()=>controller.dock(v,r=>chooseInsetCorner(v.width,v.height,r.width,r.height,{anchor:pin}),pin);
  dock();assert.deepEqual(card(),held,'never jump while captured');
  pointer(edges.se,'pointerup',110,{clientY:110});const [safe]=dock();
  assert.ok(pin.x+v.left<safe.left || pin.x+v.left>safe.right || pin.y+v.top<safe.top || pin.y+v.top>safe.bottom);
  assert.equal(safe.width,held.width);assert.equal(safe.height,held.height);
  controller.fit();dock();assert.deepEqual(card(),safe,'a clear replacement remains fixed');
});

test('even a pin projected onto the shared center seam stays clear of a maximized full-height card', () => {
  const {edges,card,state,controller}=windowFixture(), v=state.view;
  pointer(edges.se,'pointerdown',0);pointer(edges.se,'pointerup',1000,{clientY:1000});const full=card();
  const pin={x:v.width/2,y:v.height/2};
  const dock=()=>controller.dock(v,r=>chooseInsetCorner(v.width,v.height,r.width,r.height,{anchor:pin}),pin);
  const [safe]=dock();assert.ok(safe.right<v.left+pin.x || safe.left>v.left+pin.x);
  assert.ok(safe.width>=full.width-1);assert.equal(safe.height,full.height);
  controller.fit();dock();assert.deepEqual(card(),safe);
});

test('Escape, cancel and lost capture roll back both axes and position; stray bits of another gesture do nothing', () => {
  for (const reason of ['Escape','pointercancel','lostpointercapture']) {
    const {handle,panel,edges,card,menu,controller}=windowFixture();
    pointer(edges.nw,'pointerdown',100);pointer(edges.nw,'pointerup',110,{clientY:32});const before=card();
    assert.equal(pointer(edges.se,'pointerdown',100,{button:2}).defaultPrevented,false);
    pointer(edges.se,'pointerdown',100);assert.ok(edges.se.hasPointerCapture(7));
    pointer(edges.se,'pointermove',150,{pointerId:8});pointer(edges.n,'pointerup',150);assert.deepEqual(card(),before);
    pointer(edges.se,'pointermove',135,{clientY:40});assert.notDeepEqual(card(),before);
    if (reason==='Escape') assert.ok(handle.send('keydown',{key:reason}).defaultPrevented);
    else pointer(edges.se,reason,135);
    assert.deepEqual(card(),before);assert.equal(controller.pinnedCorner,null);assert.ok(!edges.se.hasPointerCapture(7));
    pointer(edges.se,'pointerup',180,{clientY:180});assert.deepEqual(card(),before);
    assert.ok(edges.se.send('click',{detail:1}).defaultPrevented);assert.ok(menu.hidden && panel.open);
    assert.equal(edges.se.style.touchAction,'none');assert.deepEqual(handle.focusOptions,{preventScroll:true});
  }
});

test('repeated width and height choices keep the same physical hit points in portrait and short landscape', () => {
  for (const [w,h,cols] of [[300,360,2],[680,195,5]]) {
    const {panel,state,menu,handle,nodes,card,controller}=windowFixture('br');
    state.view=box(17,32,w,h);state.defaultWidth=120;
    const v=state.view, toolsW=cols*46, toolsH=Math.ceil(5/cols)*46, pin={x:w*.54,y:h*.53};
    menu.getBoundingClientRect=()=>{
      const c=panel.dataset.corner,r=card(), right=c.endsWith('r'), bottom=c.startsWith('b');
      const ox=parseFloat(menu.style.getPropertyValue('--choices-x'))+panel.clientLeft;
      const oy=parseFloat(menu.style.getPropertyValue('--choices-y'))+panel.clientTop;
      if ('pinned' in menu.dataset) return box(right?r.right-ox-toolsW:r.left+ox,bottom?r.bottom-oy-toolsH:r.top+oy,toolsW,toolsH);
      return box(right?r.left-toolsW-4:r.right+4,bottom?r.bottom-toolsH:r.top,toolsW,toolsH);
    };
    const ids=['smaller','larger','shorter','taller','reset'];
    const buttons=()=>ids.map((id,i)=>{const m=menu.getBoundingClientRect();return box(m.left+46*(i%cols),m.top+46*Math.floor(i/cols),44,44);});
    const hit=({x,y})=>ids[buttons().findIndex(b=>x>=b.left && x<=b.right && y>=b.top && y<=b.bottom)];
    state.onLayout=()=>{controller.fit(v);controller.dock(v,(r,controls)=>chooseInsetCorner(w,h,r.width,r.height,{anchor:pin,controls}),pin);};
    handle.send('click',{detail:1,pointerType:'touch'});
    const first=buttons(), points=first.map(b=>({x:b.right-1,y:b.bottom-1}));
    assert.ok(first.every(b=>b.left>=v.left && b.right<=v.right && b.top>=v.top && b.bottom<=v.bottom));
    for (const i of [0,0,1,1,4,3,3,3,3,3,3,2,2,2,2,2,2,4]) {
      assert.equal(hit(points[i]),ids[i]);nodes[`#camera-size-${ids[i]}`].send('click',{detail:1,pointerType:'touch'});
      state.onLayout();assert.deepEqual(buttons(),first,`${w}×${h} ${ids[i]}`);
      assert.ok(!menu.hidden && !('windowRect' in panel.dataset));
    }
  }
});
