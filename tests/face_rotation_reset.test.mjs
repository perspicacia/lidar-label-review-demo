import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {boot} from '../docs/web/navy/app.mjs';
import {createSession, draftFor} from '../docs/web/navy/triage_core.mjs';

// Wire the actual app handlers without layout, ResizeObserver callbacks or a browser profile.
// In particular, a later repaint must not rescue Apply after the checkbox event returns.
function controls(t) {
  const doc=new EventTarget(), win=new EventTarget(), nodes=new Map();
  class Control extends EventTarget {
    ownerDocument=doc; dataset={}; style={setProperty(){},removeProperty(){}};
    attrs=new Map(); children=[]; textContent='';
    setAttribute(k,v){this.attrs.set(k,String(v));} getAttribute(k){return this.attrs.get(k)??null;}
    removeAttribute(k){this.attrs.delete(k);} get firstElementChild(){return this.children[0];}
    append(...nodes){this.children.push(...nodes);} replaceChildren(...nodes){this.children=nodes;}
    insertBefore(child){this.children.push(child);}
    querySelector(s){return s==='[data-id]'?this.firstElementChild:$(s.replace(/^#/,''));}
    querySelectorAll(){return [];} getContext(){return null;} focus(){}
    getBoundingClientRect(){return {width:200,height:100};}
  }
  function $(id){if(!nodes.has(id))nodes.set(id,Object.assign(new Control(),{id}));return nodes.get(id);}
  Object.assign(doc,{getElementById:$,querySelectorAll:()=>[],defaultView:win,
    createElement:()=>new Control(),createDocumentFragment:()=>new Control()});
  $('triage-label').parentElement=new Control(); $('save-recovery').hidden=true;
  $('face-edit-start').disabled=true;
  Object.assign(win,{location:new URL('https://fixture.invalid/'),matchMedia:()=>new EventTarget(),
    ResizeObserver:class {observe(){}},requestAnimationFrame:()=>1});
  for(const [key,value] of Object.entries({document:doc,window:win,location:win.location,
    ResizeObserver:win.ResizeObserver,requestAnimationFrame:win.requestAnimationFrame})){
    const prior=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{if(prior)Object.defineProperty(globalThis,key,prior);else delete globalThis[key];});
  }
  return $;
}

// A saved correction, one synthetic XYZ row, and an in-memory PUT/GET readback.
async function open(t,category='REGULAR_VEHICLE') {
  const $=controls(t), stamp='1234567890000000', xyz=new Uint8Array(12);
  const frame={timestamp_ns:stamp,scene:'fixture',point_count:1,source_sha256:'a'.repeat(64)};
  const box={track_uuid:'box',category:'REGULAR_VEHICLE',tx_m:3,ty_m:1,tz_m:.5,
    length_m:4,width_m:2,height_m:1.5,qw:1,qx:0,qy:0,qz:0};
  const scene={...frame,annotation_sha256:'b'.repeat(64),model_snapshot_sha256:'c'.repeat(64),publisher_boxes:[box]};
  const session=createSession(frame,scene), saved={...draftFor(session,box.track_uuid),category,verdict:'correct',quaternion:[.8,.6,0,0]};
  let record={...session.review,revision:1,decisions:[saved]};
  const writes=[];
  function fetcher(path,options={}) {
    if(path==='/api/frames')return Response.json({frames:[frame]});
    if(path===`/api/scene/${stamp}`)return Response.json(scene);
    if(path===`/api/review/${stamp}`){
      if(options.method==='PUT'){
        const {revision,decision}=JSON.parse(options.body);assert.equal(revision,record.revision);
        writes.push(decision);record={...record,revision:revision+1,decisions:[decision]};
      }
      return Response.json(record);
    }
    if(path==='/web/focus-points/index.json')return Response.json({version:1,encoding:'xyz-f32le',scene:frame.scene,
      annotation_sha256:scene.annotation_sha256,frames:[{...frame,byte_count:xyz.length,sha256:createHash('sha256').update(xyz).digest('hex')}]});
    if(path===`/web/focus-points/${stamp}.xyz`)return new Response(xyz);
    return new Response(null,{status:404}); // No optional photo or category index.
  }
  boot({openTransport:()=>fetcher});
  await t.waitFor(()=>assert.equal($('face-edit-start').disabled,false,$('load-error-text').textContent));
  assert.equal($('edit-rotation').checked,true);
  const click=id=>$(id).dispatchEvent(new Event('click'));
  function bottomMinus(){
    click('face-edit-start');assert.equal($('face-step-side').value,'height:-1');
    click('face-side-shrink');assert.equal($('face-edit-apply').disabled,false);
  }
  function rotation(checked){
    const toggle=$('edit-rotation');toggle.checked=checked;toggle.dispatchEvent(new Event('change'));
    $('advanced').dispatchEvent(new Event('change')); // The same change bubbles to the form's autosave flush.
  }
  return {$,bottomMinus,rotation,click,saved,writes};
}

test('resetting the saved rotation invalidates the old face Apply; reopening anchors the original upper face',async t=>{
  const {$,bottomMinus,rotation,click,saved,writes}=await open(t);
  bottomMinus();rotation(false);
  const apply=$('face-edit-apply'), resetState=[apply.hidden,apply.disabled,$('face-locate').hidden];
  click('face-edit-apply'); // Also reject a late, programmatic activation of the stale control.
  await nextTurn();
  assert.deepEqual(writes,[],'the old rotated center and size must not be saved with the restored rotation');
  assert.deepEqual(resetState,[true,true,true]);
  bottomMinus();rotation(true);rotation(false); // Disclosure only: the rotation is already the original.
  assert.equal(apply.hidden,false);assert.equal(apply.disabled,false);
  click('face-edit-apply');await t.waitFor(()=>assert.equal($('saved-state').dataset.phase,'saved'));
  assert.equal(writes.length,1);
  const [applied]=writes;
  assert.deepEqual(applied.quaternion,[1,0,0,0]);assert.deepEqual(applied.size,[4,2,1.4]);
  assert.deepEqual(applied.center.slice(0,2),saved.center.slice(0,2));
  assert.ok(Math.abs((applied.center[2]+applied.size[2]/2)-(saved.center[2]+saved.size[2]/2))<1e-12);
});

test('reset still autosaves a remaining category correction, without the unapplied face geometry',async t=>{
  const {$,bottomMinus,rotation,click,saved,writes}=await open(t,'BUS');
  bottomMinus();rotation(false);
  const disabled=$('face-edit-apply').disabled;
  click('face-edit-apply');await t.waitFor(()=>assert.equal($('saved-state').dataset.phase,'saved'));
  assert.deepEqual(writes,[{...saved,quaternion:[1,0,0,0]}]);assert.equal(disabled,true);
});
