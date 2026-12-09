import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {bindWorkspaceDivider} from '../docs/web/navy/workspace_divider.mjs';

const docs=new URL('../docs/',import.meta.url);
test('both review entries put one keyboard-operable divider between the scene and both right panels',async()=>{
  for(const path of ['index.html','web/navy/index.html']){
    const html=await readFile(new URL(path,docs),'utf8');
    const part=html.match(/<div id="workspace-divider"[^>]+>/g)??[];
    assert.equal(part.length,1,`${path}: one draggable boundary, outside the photo`);
    for(const a of ['role="separator"','aria-orientation="vertical"','tabindex="0"','aria-label="오른쪽 메뉴 너비"','aria-controls="object-views inspector"','aria-valuenow='])assert.ok(part[0].includes(a),a);
    assert.ok(html.indexOf('id="return-to-size"')<html.indexOf(part[0])&&html.indexOf(part[0])<html.indexOf('id="object-views"'));
    assert.match(html,/<div id="rail-size-options"[^>]+hidden/);
    for(const action of ['narrower','default','wider'])assert.ok(html.includes(`id="rail-${action}" type="button"`));
  }
});

test('user sizing keeps the inspector usable and leaves at least half the scene and its toolbar',async()=>{
  const mod=await import('../docs/web/navy/workspace_divider.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});
  assert.equal(typeof mod.railRange,'function','the split needs bounds based on the actual workspace width');
  for(const total of [680,886,1010,1440,1900]){
    const {min,max}=mod.railRange(total);assert.equal(min,240);assert.ok(max>=min);
    assert.ok(max<=total/2 && total-max>=440);
    if(total>=886)assert.ok(min<280 && max>=350,'the default can grow and shrink');
  }
  for(const width of [NaN,Infinity,0,679])assert.equal(mod.railRange(width),null);
});

// Exercise the bound controls; supply only their DOM measurements, events and frame clock.
function dividerFixture(total=1200){
  const doc=new EventTarget(), win=new EventTarget(), media=Object.assign(new EventTarget(),{matches:true});
  const ids=['workspace-divider','object-views','rail-size-options','rail-narrower','rail-default','rail-wider'];
  const nodes=Object.fromEntries(ids.map(id=>{
    const attrs=new Map(), node=new EventTarget();
    return [id,Object.assign(node,{style:{},getAttribute:k=>attrs.get(k)??null,setAttribute:(k,v)=>attrs.set(k,v),
      focus:()=>{doc.activeElement=node;},getBoundingClientRect:()=>({left:0,top:0,width:12,height:44})})];
  }));
  const el=id=>nodes[id], grip=el('workspace-divider'), menu=el('rail-size-options');
  const pointer=(type,x=0,id=1)=>grip.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{
    pointerId:id,pointerType:'mouse',isPrimary:true,button:0,clientX:x,clientY:20,detail:type==='click'?1:0}));
  let captured=null;
  Object.assign(grip,{dataset:{},hasPointerCapture:id=>captured===id,
    setPointerCapture(id){captured=id;pointer('gotpointercapture',0,id);},
    releasePointerCapture(id){assert.equal(captured,id);captured=null;pointer('lostpointercapture',0,id);}});
  menu.hidden=true;menu.contains=node=>['rail-narrower','rail-default','rail-wider'].some(id=>el(id)===node);
  Object.assign(doc,{getElementById:el,defaultView:win,documentElement:{clientWidth:total+14,clientHeight:800}});
  const props=new Map(), grid={ownerDocument:doc,clientWidth:total,style:{getPropertyValue:k=>props.get(k)??'',
    setProperty:(k,v)=>props.set(k,v),removeProperty:k=>props.delete(k)}};
  const width=()=>parseFloat(props.get('--rail-width'))||Math.min(310,Math.max(280,grid.clientWidth*.19));
  let railReads=0;
  el('object-views').getBoundingClientRect=()=>{railReads++;return {width:width()};};
  let notify;const frames=[];
  win.matchMedia=()=>media;
  win.ResizeObserver=class{constructor(callback){notify=callback;}observe(target){assert.equal(target,grid);}};
  win.requestAnimationFrame=callback=>frames.push(callback);
  bindWorkspaceDivider(grid);
  const key=key=>grip.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}),{key}));
  const click=id=>{if(menu.hidden)key('Enter');el(id).focus();el(id).dispatchEvent(new Event('click'));};
  const deliver=w=>{grid.clientWidth=w;doc.documentElement.clientWidth=Math.max(900,w+14);
    win.dispatchEvent(new Event('resize'));notify([{target:grid,contentRect:{width:w}}]);};
  const paint=()=>{for(const callback of frames.splice(0))callback();};
  return {width,key,click,disabled:id=>el(id).getAttribute('aria-disabled'),deliver,paint,pending:()=>frames.length,railReads:()=>railReads,
    resize:w=>{deliver(w);paint();},pointer,hasCapture:()=>grip.hasPointerCapture(1),
    loseCapture:()=>grip.releasePointerCapture(1),menuOpen:()=>!menu.hidden};
}

function widePreference(){
  const ui=dividerFixture();
  for(let px=ui.width();px<600;px+=24)ui.key('ArrowLeft');
  assert.equal(ui.width(),600);
  return ui;
}

for(const [option,key,total,limit] of [['rail-wider','ArrowLeft',886,443],['rail-narrower','ArrowRight',680,240]]){
  for(const input of [option,key])test(`a blocked ${input} preserves the width when the workspace grows back`,()=>{
    const ui=widePreference();ui.resize(total);
    assert.equal(ui.width(),limit);assert.equal(ui.disabled(option),'true');
    if(input===option)ui.click(option);else ui.key(key);
    assert.equal(ui.width(),limit);
    ui.resize(1200);assert.equal(ui.width(),600);
  });
}

for(const [input,delta] of [['ArrowLeft',0],['ArrowRight',-24],['rail-wider',0],['rail-narrower',-24]]){
  test(`pending expansion: ${input} starts from the restored width, not the previous cap`,()=>{
    const ui=widePreference(), chosen=ui.width();
    ui.resize(886);assert.ok(ui.width()<chosen);
    ui.deliver(1200);assert.equal(ui.pending(),1);
    if(input.startsWith('rail-'))ui.click(input);else ui.key(input);
    const reads=ui.railReads();ui.paint();
    assert.equal(ui.width(),chosen+delta);
    assert.equal(ui.railReads(),reads,'the queued frame must not measure an already applied split again');
  });
}

test('the grid observer applies only the latest width, outside delivery, once per frame',()=>{
  const ui=widePreference();
  ui.deliver(1200);assert.equal(ui.pending(),0,'the initial delivery did not change width');
  ui.deliver(886);assert.equal(ui.width(),600,'do not change layout during ResizeObserver delivery');
  ui.deliver(1000);assert.equal(ui.pending(),1,'multiple changes share a frame');
  ui.paint();assert.equal(ui.width(),500,'use the latest width, not the first notification');
  ui.deliver(1000);assert.equal(ui.pending(),0,'height-only deliveries need no layout');
  ui.resize(886);assert.equal(ui.width(),443);
  ui.resize(1200);assert.equal(ui.width(),600);
});

for(const [option,key,total,steps,limit] of [['rail-wider','ArrowLeft',1572,6,443],['rail-narrower','ArrowRight',1518,2,240]]){
  test(`${option} stays enabled while a fractional step to its limit remains`,()=>{
    const ui=dividerFixture(total);
    for(let i=0;i<steps;i++)ui.key(key);
    ui.resize(886);
    assert.notEqual(ui.width(),limit);assert.equal(Math.round(ui.width()),limit);
    assert.equal(ui.disabled(option),'false');
    ui.click(option);assert.equal(ui.width(),limit);assert.equal(ui.disabled(option),'true');
  });
}

test('an inward step while capped becomes the new preferred width',()=>{
  for(const act of [ui=>ui.click('rail-narrower'),ui=>ui.key('ArrowRight')]){
    const ui=widePreference();ui.resize(886);act(ui);assert.equal(ui.width(),419);
    ui.resize(1200);assert.equal(ui.width(),419);
  }
});

test('Home and the default choice while capped restore responsive CSS sizing',()=>{
  for(const reset of [ui=>ui.key('Home'),ui=>ui.click('rail-default')]){
    const ui=widePreference();ui.resize(886);reset(ui);assert.equal(ui.width(),280);
    ui.resize(1900);assert.equal(ui.width(),310);
  }
});

test('blocked pointer drag: no rail movement leaves the wider preference intact',()=>{
  const ui=widePreference();ui.resize(886);const x=886-ui.width();
  ui.pointer('pointerdown',x);assert.ok(ui.hasCapture());
  ui.pointer('pointermove',x-3);assert.equal(ui.width(),443);
  ui.pointer('pointerup',x-12);assert.equal(ui.width(),443);assert.equal(ui.hasCapture(),false);
  ui.pointer('click',x-12);assert.equal(ui.menuOpen(),false,'a blocked drag still suppresses its click');
  ui.resize(1200);assert.equal(ui.width(),600);
});

test('blocked pointer drag: reversing past the starting edge stores the new visible width',()=>{
  const ui=widePreference();ui.resize(886);const x=886-ui.width();
  ui.pointer('pointerdown',x);ui.pointer('pointermove',x-12);assert.equal(ui.width(),443);
  ui.pointer('pointermove',x+16);assert.equal(ui.width(),427);
  ui.pointer('pointerup',x+24);assert.equal(ui.width(),419);
  ui.resize(1200);assert.equal(ui.width(),419);
});

test('cancelling a captured drag restores the preference and suppresses its click',()=>{
  for(const end of ['Escape','lostpointercapture','pointercancel']){
    const ui=widePreference();ui.resize(886);const x=886-ui.width();
    ui.pointer('pointerdown',x);ui.pointer('pointermove',x+24);assert.equal(ui.width(),419);
    if(end==='Escape')ui.key('Escape');else if(end==='lostpointercapture')ui.loseCapture();else ui.pointer(end,x+24);
    assert.equal(ui.hasCapture(),false,end);ui.pointer('pointerup',x+24);ui.pointer('click',x+24);
    assert.equal(ui.menuOpen(),false,end);assert.equal(ui.width(),443,end);
    ui.resize(1200);assert.equal(ui.width(),600,end);
  }
});

test('blocked pointer drag: starting before the resize frame uses the new intermediate cap',()=>{
  const ui=widePreference();ui.resize(886);ui.deliver(1000);
  assert.equal(ui.pending(),1);assert.equal(ui.width(),443);
  const x=1000-ui.width();ui.pointer('pointerdown',x);ui.pointer('pointermove',x-12);
  assert.equal(ui.width(),500);const reads=ui.railReads();ui.paint();assert.equal(ui.railReads(),reads);
  ui.pointer('pointerup',x-12);ui.resize(1200);assert.equal(ui.width(),600);
});
