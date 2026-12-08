import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {paintFaces} from '../docs/web/navy/workstation_views.mjs?v=public11';
import {cropFocusPoints,loadFocusFrame} from '../docs/web/navy/focus_cloud.mjs?v=public11';
import {INK, sourceOutline} from '../docs/web/navy/mira_render.mjs?v=public11';
import {createFaceResizeEditor} from '../docs/web/navy/face_resize.mjs?v=public11';

const docs = new URL('../docs/', import.meta.url);
const faceSection = html => html.match(/<section id="object-views"[\s\S]*?<\/section>/)?.[0];

test('both entries expose the same explicit size editor and axis-specific keyboard alternatives', async () => {
  const [root, nested] = await Promise.all(['index.html', 'web/navy/index.html'].map(async name => faceSection(await readFile(new URL(name, docs), 'utf8'))));
  assert.equal(root, nested);
  assert.match(root, /id="face-edit-start"[^>]*disabled[^>]*>크기 수정</);
  assert.match(root, /id="face-edit-apply"[^>]*>적용</);
  assert.match(root, /id="face-edit-cancel"[^>]*>취소</);
  assert.match(root, /id="face-edit-cancel"[^>]*aria-keyshortcuts="Escape"/);
  assert.match(root, /id="face-edit-apply"[^>]*aria-describedby="face-size-hint"/);
  assert.match(root, /원본 상자/);
  assert.match(root, /내 수정안/);
  for (const [axis, name] of [['length','길이'], ['width','너비'], ['height','높이']]) {
    for (const [step, verb] of [[-1,'줄이기'],[1,'늘리기']]) {
      const button = root.match(new RegExp(`<button[^>]+data-size-axis="${axis}"[^>]*data-size-step="${step}"[^>]*>`))?.[0];
      assert.match(button || '', new RegExp(`aria-label="${name} 0\\.1미터 ${verb}"`));
      assert.match(button, /type="button"/);
    }
  }
  assert.deepEqual([...root.matchAll(/<canvas data-face="([^"]+)"/g)].map(m=>m[1]), ['top','front','side']);
});

// An in-memory CSS-pixel canvas trace. No DOM storage, network, listener or operator browser.
class Control extends EventTarget {
  dataset = {}; attributes = {}; style = {setProperty(k,v){this[k]=v;}};
  hidden = false; disabled = false; textContent = '';
  setAttribute(k,v){this.attributes[k]=String(v);}
  focus(options){this.focusOptions=options;}
  send(type, props={}){const e=Object.assign(new Event(type,{cancelable:true}),props);this.dispatchEvent(e);return e;}
}
function canvas(face, width, height) {
  const c = new Control(), capture = new Set();
  c.dataset.face=face; c.rect={left:25,top:70,width,height};
  c.getBoundingClientRect=()=>c.rect;
  c.setPointerCapture=id=>capture.add(id); c.hasPointerCapture=id=>capture.has(id); c.releasePointerCapture=id=>capture.delete(id);
  const ctx = {dash:[], fills:[], strokes:[], path:[],
    setTransform(...v){this.transform=v;}, setLineDash(v){this.dash=[...v];},
    fillRect(...rect){if(this.fillStyle===INK.navy){this.fills=[];this.strokes=[];} else this.fills.push({color:this.fillStyle,rect});},
    strokeRect(...rect){this.strokes.push({color:this.strokeStyle,dash:[...this.dash],rect});},
    beginPath(){this.path=[];}, moveTo(...p){this.path.push(p);}, lineTo(...p){this.path.push(p);}, closePath(){},
    stroke(){this.strokes.push({color:this.strokeStyle,dash:[...this.dash],path:[...this.path]});},
  };
  c.getContext=()=>ctx; c.ctx=ctx; return c;
}
const source={track_uuid:'car-A',tx_m:0,ty_m:0,tz_m:0,length_m:4,width_m:2,height_m:1.5,qw:1,qx:0,qy:0,qz:0,triage:{level:'orange'}};
const originalDraft=()=>({id:source.track_uuid,category:'REGULAR_VEHICLE',verdict:null,note:'',center:[0,0,0],size:[4,2,1.5],quaternion:[1,0,0,0]});
const makeCrop=(box=source)=>cropFocusPoints(new Float32Array([.5,.1,0, -1,.9,.5, 2.15,.4,.3]),box);
const canvases=()=>[canvas('top',225,140),canvas('front',210,145),canvas('side',235,135)];
const dots=c=>c.ctx.fills.filter(f=>[INK.inside,INK.shell,INK.bare].includes(f.color));
const solid=c=>c.ctx.strokes.find(s=>!s.dash.length && s.color===sourceOutline('orange'));
const dashed=c=>c.ctx.strokes.find(s=>s.dash.length);
const nearly=(a,b,epsilon=1e-9)=>assert.ok(Math.abs(a-b)<epsilon,`${a} ≠ ${b}`);
const axisCorners=([l,w,h])=>[-1,1].flatMap(z=>[-1,1].flatMap(y=>[-1,1].map(x=>[x*l/2,y*w/2,z*h/2])));

test('a human rectangle overlays the same original rows and source outline in all three views', () => {
  const cs=canvases(), crop=makeCrop();
  paintFaces(cs,crop,false,'orange');
  const originals=cs.map(c=>({dots:dots(c),line:solid(c)}));
  const overlay={corners:axisCorners([4.2,1.8,1.4]), aligned:true};
  paintFaces(cs,crop,false,'orange',{overlay});
  const axes=[[0,1],[1,2],[0,2]], originSize=[4,2,1.5], humanSize=[4.2,1.8,1.4];
  for(const [i,c] of cs.entries()) {
    assert.equal(dots(c).length,crop.insideCount+crop.shellCount);
    assert.deepEqual(dots(c),originals[i].dots);assert.deepEqual(solid(c),originals[i].line);
    const line=dashed(c); assert.ok(line,`${c.dataset.face} must show the person's dashed box`);
    const scale=solid(c).rect[2]/originSize[axes[i][0]];
    nearly(line.rect[2],scale*humanSize[axes[i][0]]);nearly(line.rect[3],scale*humanSize[axes[i][1]]);
    nearly(line.rect[0]+line.rect[2]/2,c.rect.width/2);nearly(line.rect[1]+line.rect[3]/2,c.rect.height/2);
  }
});

async function fixture(overrides={},asCollection=cs=>cs,onPreviewChange=undefined) {

  const section=faceSection(await readFile(new URL('index.html',docs),'utf8')), root=new Control(), ids=new Map();
  // Parse controls from the real shared markup, not a hand-built list of IDs.
  const controls=[];
  for(const [tag] of section.matchAll(/<\w+\b[^>]*>/g)) {
    const el=new Control(), id=tag.match(/\sid="([^"]+)"/)?.[1];if(id)ids.set(id,el);
    for(const [,prop,key] of tag.matchAll(/\sdata-size-(axis|step|value)="([^"]+)"/g))el.dataset['size'+prop[0].toUpperCase()+prop.slice(1)]=key;
    el.hidden=/\shidden\b/.test(tag);el.disabled=/\sdisabled\b/.test(tag);controls.push(el);
  }
  root.querySelector=sel=>{const el=ids.get(sel.slice(1));assert.ok(el,`missing ${sel}`);return el;};
  root.querySelectorAll=sel=>({ '[data-size-step]':controls.filter(e=>e.dataset.sizeStep), '[data-size-value]':controls.filter(e=>e.dataset.sizeValue) })[sel];
  const cs=canvases(), applied=[], editor=createFaceResizeEditor({root,canvases:asCollection(cs),onPreviewChange,onApply:(...args)=>applied.push(args)});
  const model={key:'frame-1/car-A',source,draft:originalDraft(),crop:makeCrop(),excluded:false,locked:false,...overrides};
  const step=(axis,n)=>controls.find(el=>el.dataset.sizeAxis===axis&&el.dataset.sizeStep===String(n));
  const $=id=>ids.get(id);editor.sync(model);
  return {root,$,step,cs,editor,applied,model};
}

test('the scene receives frame-bound transient dimensions, never a verdict, and drops them on cancel or target switch',async()=>{
  const seen=[],{$,editor,step,model,applied}=await fixture({},cs=>cs,p=>seen.push(p));
  $('face-edit-start').send('click');
  assert.deepEqual(seen,[{key:model.key,size:[4,2,1.5]}]);
  step('length',1).send('click'); editor.sync(model);
  assert.deepEqual(seen[1],{key:model.key,size:[4.1,2,1.5]});assert.equal(seen.length,2);
  assert.deepEqual(model.draft.size,[4,2,1.5]);assert.deepEqual(applied,[]);
  $('face-edit-cancel').send('click');assert.equal(seen.at(-1),null);
  $('face-edit-start').send('click');editor.sync({...model,key:'next-frame/car-A'});
  assert.equal(seen.at(-1),null);assert.deepEqual(applied,[]);
});

test('editing and ± change only the local preview; Apply emits one frame-scoped size and readback keeps its dashed outline',async()=>{
  const {root,$,step,cs,editor,applied,model}=await fixture();
  const baseline=structuredClone({source:model.source,draft:model.draft,points:model.crop.points});
  const enter=$('face-edit-start'), apply=$('face-edit-apply');
  assert.equal(enter.disabled,false);assert.equal(editor.dirty,false);assert.equal(dashed(cs[0]),undefined);
  enter.send('click');assert.equal(enter.attributes['aria-expanded'],'true');assert.equal(apply.disabled,true);
  const initial=cs.map(c=>dashed(c).rect);
  step('length',1).send('click');
  assert.equal(editor.dirty,true);assert.equal(apply.disabled,false);assert.equal(applied.length,0);
  assert.ok(dashed(cs[0]).rect[2]>initial[0][2]);assert.deepEqual(dashed(cs[1]).rect,initial[1]);assert.ok(dashed(cs[2]).rect[2]>initial[2][2]);
  assert.match($('face-human-size').textContent,/4\.10/);assert.match($('face-source-size').textContent,/4\.00/);
  assert.deepEqual({source:model.source,draft:model.draft,points:model.crop.points},baseline);
  apply.send('click');apply.send('click');
  assert.deepEqual(applied,[[model.key,[4.1,2,1.5]]]);assert.equal(editor.dirty,false);
  editor.sync({...model,draft:{...model.draft,verdict:'correct',size:applied[0][1]}});
  assert.equal($('face-size-controls').hidden,true);assert.equal($('face-human-row').hidden,false);
  assert.equal($('face-human-label').textContent,'내 수정안');assert.ok(cs.every(dashed));
  assert.deepEqual(enter.focusOptions,{preventScroll:true});
});

function pointer(c,type,x,y,extra={}) {
  return c.send(type,{pointerId:7,pointerType:'mouse',isPrimary:true,button:0,clientX:c.rect.left+x,clientY:c.rect.top+y,...extra});
}
// Distance is measured from the grabbed edge, not from the centre of a displaced touch.
for(const [face,edge,axis,change] of [[0,'right',0,.4],[0,'top',1,-.4],[1,'left',1,.4],[1,'bottom',2,-.4],[2,'left',0,-.4],[2,'top',2,.4]]) {
  test(`drag ${['top','front','side'][face]} ${edge}: only axis ${axis} changes, symmetrically about its centre`,async()=>{
    const {$,cs,editor,applied,model}=await fixture(), c=cs[face];
    $('face-edit-start').send('click');const originals=cs.map(c=>({line:solid(c),dots:dots(c)}));
    const [l,t,w,h]=dashed(c).rect, dir={left:[-1,0],right:[1,0],top:[0,-1],bottom:[0,1]}[edge];
    const x=dir[0] ? l+(dir[0]>0?w:0) : l+w*.36, y=dir[1] ? t+(dir[1]>0?h:0) : t+h*.36;
    const scale=solid(cs[0]).rect[2]/4;
    pointer(c,'pointerdown',x,y);assert.ok(c.hasPointerCapture(7),'grab the selected edge, not just its midpoint');
    pointer(c,'pointermove',x+dir[0]*change*scale/2,y+dir[1]*change*scale/2);
    assert.equal(editor.dirty,true);assert.equal(applied.length,0);assert.equal($('face-edit-apply').disabled,true);
    for(const [i,tile] of cs.entries()) {
      const r=dashed(tile).rect;nearly(r[0]+r[2]/2,tile.rect.width/2);nearly(r[1]+r[3]/2,tile.rect.height/2);
      assert.deepEqual(solid(tile),originals[i].line);assert.deepEqual(dots(tile),originals[i].dots);
    }
    pointer(c,'pointerup',x+dir[0]*change*scale/2,y+dir[1]*change*scale/2);
    assert.equal(c.hasPointerCapture(7),false);assert.deepEqual(applied,[]);
    $('face-edit-apply').send('click');
    assert.equal(applied[0][0],model.key);const expected=[4,2,1.5];expected[axis]+=change;
    applied[0][1].forEach((v,i)=>nearly(v,expected[i]));
  });
}

test('a moved human centre is projected into the original rotated sensor box axes, including mirrored front',async()=>{
  const q=Math.SQRT1_2, box={...source,qw:q,qz:q};
  // In this box's axes, world (+0.25,+0.4,+0.15) is (+0.4,−0.25,+0.15).
  const draft={...originalDraft(),center:[.25,.4,.15],quaternion:[-q,0,0,-q],verdict:'correct'};
  const {$,cs,applied}=await fixture({source:box,crop:makeCrop(box),draft});
  const scale=solid(cs[0]).rect[2]/4;
  for(const [i,[u,v]] of [[.4,-.25],[.25,.15],[.4,.15]].entries()) {
    const human=dashed(cs[i]);assert.ok(human,'centre-only corrections must remain visible outside edit mode');
    const [x,y,w,h]=human.rect;nearly(x+w/2,cs[i].rect.width/2+u*scale);nearly(y+h/2,cs[i].rect.height/2-v*scale);
  }
  $('face-edit-start').send('click');const c=cs[0],[x,y,w,h]=dashed(c).rect;
  pointer(c,'pointerdown',x+w,y+h/2);pointer(c,'pointerup',x+w+scale/2,y+h/2);$('face-edit-apply').send('click');
  assert.deepEqual(applied[0][1],[5,2,1.5]);assert.deepEqual(draft.center,[.25,.4,.15]);assert.deepEqual(draft.quaternion,[-q,0,0,-q]);
});

test('a rotated and tilted human box shows its actual silhouette; only the explicit ± controls resize it',async()=>{
  const yaw=Math.PI/4,roll=Math.PI/6, a=Math.cos(yaw/2),b=Math.sin(yaw/2),d=Math.cos(roll/2),e=Math.sin(roll/2);
  const draft={...originalDraft(),quaternion:[a*d,a*e,b*e,b*d],verdict:'correct'};
  const {root,$,step,cs,editor,applied}=await fixture({draft});
  const rotated=axisCorners(draft.size).map(([x,y,z])=>{
    const yy=y*Math.cos(roll)-z*Math.sin(roll);
    return [x*Math.cos(yaw)-yy*Math.sin(yaw),x*Math.sin(yaw)+yy*Math.cos(yaw),y*Math.sin(roll)+z*Math.cos(roll)];
  });
  for(const [i,[h,v,sign]] of [[0,1,1],[1,2,-1],[0,2,1]].entries()){
    const c=cs[i], line=dashed(c);assert.ok(line?.path?.length>=4,'use projected corners, not a made-up axis-aligned rectangle');
    const scale=solid(c).rect[2]/[4,2,4][i];
    const expected=rotated.map(p=>[c.rect.width/2+sign*scale*p[h],c.rect.height/2-scale*p[v]]);
    for(let k=0;k<16;k++){
      const angle=k*Math.PI/8,support=ps=>Math.max(...ps.map(([x,y])=>x*Math.cos(angle)+y*Math.sin(angle)));
      nearly(support(line.path),support(expected));
    }
  }
  $('face-edit-start').send('click');assert.equal(root.dataset.faceDraggable,'false');assert.match($('face-size-hint').textContent,/회전.*[+＋]/);
  const c=cs[0],[x,y]=dashed(c).path[0];pointer(c,'pointerdown',x,y);pointer(c,'pointerup',x+40,y);assert.equal(editor.dirty,false);
  step('height',1).send('click');$('face-edit-apply').send('click');assert.deepEqual(applied[0][1],[4,2,1.6]);
});

test('geometry controls have explicit touch targets; only active draggable faces claim touch scrolling',async()=>{
  const css=await readFile(new URL('web/navy/style.css',docs),'utf8');
  assert.ok(/#object-views\s+:is\(\.face-edit-actions,\s*\.face-size-stepper\)\s+button\s*\{[^}]*min-width:\s*44px[^}]*min-height:\s*44px/.test(css),'give both hands-free controls and steppers a 44×44 minimum');
  assert.ok(/#object-views\[data-face-draggable="true"\]\s+\[data-face\]\s*\{[^}]*touch-action:\s*none/.test(css));
  assert.ok(/\.face-line-human\s*\{[^}]*dashed/.test(css));
});

test('a captured drag holds the shared scale up to 30 m; after release every corrected edge is on screen',async()=>{
  const {$,cs,editor,step,model,applied}=await fixture();$('face-edit-start').send('click');
  const c=cs[0],[l,t,w,h]=dashed(c).rect, x=l+w, y=t+h/2, before=cs.map(solid);
  pointer(c,'pointerdown',x,y);pointer(c,'pointermove',x+10000,y);editor.sync({...model});
  assert.equal(editor.dirty,true);assert.deepEqual(cs.map(solid),before);assert.match($('face-human-size').textContent,/^30\.00/);
  pointer(c,'pointerup',x+10000,y);assert.equal(step('length',1).disabled,true);
  for(const tile of cs) {
    const [l,t,w,h]=dashed(tile).rect;
    assert.ok(l>=4 && t>=4 && l+w<=tile.rect.width-4 && t+h<=tile.rect.height-4,`all ${tile.dataset.face} edges must remain reachable after release`);
  }
  $('face-edit-apply').send('click');assert.deepEqual(applied[0][1],[30,2,1.5]);
});

test('Escape discards the complete private edit; composing Escape leaves it alone',async()=>{
  const {root,$,editor,step,applied,cs}=await fixture();
  $('face-edit-start').send('click');step('height',1).send('click');
  root.send('keydown',{key:'Escape',isComposing:true});assert.equal(editor.dirty,true);
  const escape=root.send('keydown',{key:'Escape'});assert.equal(escape.defaultPrevented,true);
  assert.equal(editor.dirty,false);assert.equal($('face-size-controls').hidden,true);assert.equal(cs.some(dashed),false);
  assert.deepEqual($('face-edit-start').focusOptions,{preventScroll:true});assert.deepEqual(applied,[]);
});

for(const type of ['pointercancel','lostpointercapture'])test(`${type} rolls back just this gesture without applying earlier local steps`,async()=>{
  const {$,editor,step,cs,applied}=await fixture(),c=cs[0];
  $('face-edit-start').send('click');step('height',1).send('click');const sizes=cs.map(dashed);
  const [l,t,w,h]=dashed(c).rect;pointer(c,'pointerdown',l+w,t+h/2);pointer(c,'pointermove',l+w+20,t+h/2);
  assert.ok(dashed(c).rect[2]>sizes[0].rect[2]);
  if(type==='lostpointercapture')c.releasePointerCapture(7);c.send(type,{pointerId:7});
  assert.deepEqual(cs.map(dashed),sizes);assert.equal(c.hasPointerCapture(7),false);assert.equal(editor.dirty,true);
  pointer(c,'pointerup',l+w+20,t+h/2);assert.deepEqual(cs.map(dashed),sizes);
  if(type==='pointercancel')$('face-edit-cancel').send('click');else editor.cancel();
  assert.equal(editor.dirty,false);assert.equal(cs.some(dashed),false);assert.deepEqual(applied,[]);
});

test('switch, exclusion, lock, unavailable crop or new advanced geometry invalidate old pointer and apply events',async()=>{
  const cases=[['frame',m=>({...m,key:'frame-2/car-A'})],['box',m=>({...m,key:'frame-1/car-B',source:{...source,track_uuid:'car-B'},draft:{...m.draft,id:'car-B'}})],
    ['locked',m=>({...m,locked:true})],['excluded',m=>({...m,excluded:true})],['exclude verdict',m=>({...m,draft:{...m.draft,verdict:'exclude'}})],
    ['no crop',m=>({...m,crop:null})],['no selection',()=>null],['wrong key',m=>({...m,key:'frame-1/car-B'})],['another draft',m=>({...m,draft:{...m.draft,id:'car-B'}})],
    ['invalid geometry',m=>({...m,draft:{...m.draft,size:[1,NaN,2]}})],['advanced edit',m=>({...m,draft:{...m.draft,size:[6,2,1.5]}})]];
  for(const [what,to] of cases){
    const {$,cs,editor,applied,model}=await fixture(), c=cs[0];$('face-edit-start').send('click');
    const [l,t,w,h]=dashed(c).rect;pointer(c,'pointerdown',l+w,t+h/2);pointer(c,'pointermove',l+w+20,t+h/2);
    assert.equal(editor.dirty,true);editor.sync(to(model));
    assert.equal(editor.dirty,false,what);assert.equal(c.hasPointerCapture(7),false,what);assert.equal($('face-size-controls').hidden,true,what);
    pointer(c,'pointerup',l+w+100,t);$('face-edit-apply').send('click');assert.deepEqual(applied,[],what);
    assert.equal($('face-edit-start').disabled,!['frame','box','advanced edit'].includes(what),what);
    if(what==='advanced edit'){assert.match($('face-human-size').textContent,/^6\.00/);assert.ok(cs.every(dashed));}
    else assert.equal(cs.some(dashed),false,what);
    if(what==='excluded' || what==='exclude verdict')for(const tile of cs){
      assert.equal(tile.ctx.strokes.length,0);assert.equal(dots(tile).length,model.crop.points.length);
      assert.ok(dots(tile).every(row=>row.color===INK.bare));
    }
  }
});

test('DPR and responsive size use CSS-pixel touch hit targets; no mode, no hit or second finger cannot change the box',async t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'devicePixelRatio');
  Object.defineProperty(globalThis,'devicePixelRatio',{value:3,configurable:true});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'devicePixelRatio',previous);else delete globalThis.devicePixelRatio;});
  const {$,cs,editor,applied,model,step}=await fixture(),c=cs[0];
  for(const tile of cs){tile.rect.width=112.25;tile.rect.height=75.75;}
  editor.sync(model);const [l,t0,w,h]=solid(c).rect,x=l+w,y=t0+h/2;
  for(const tile of cs){assert.equal(tile.width,Math.round(tile.rect.width*2));assert.equal(tile.height,Math.round(tile.rect.height*2));}
  pointer(c,'pointerdown',x,y);pointer(c,'pointerup',x+12,y);assert.equal(editor.dirty,false);assert.deepEqual(applied,[]);
  $('face-edit-start').send('click');pointer(c,'pointerdown',0,0);assert.equal(c.hasPointerCapture(7),false);
  pointer(c,'pointerdown',x,y,{button:2});assert.equal(c.hasPointerCapture(7),false);
  pointer(c,'pointerdown',x+12,y,{pointerType:'touch'});assert.equal(c.hasPointerCapture(7),true);
  pointer(c,'pointermove',x+50,y,{pointerId:8,isPrimary:false,pointerType:'touch'});assert.equal(editor.dirty,false);
  pointer(c,'pointerup',x-500,y,{pointerType:'touch'});assert.match($('face-human-size').textContent,/^0\.05/);assert.equal(step('length',-1).disabled,true);
  $('face-edit-apply').send('click');assert.deepEqual(applied,[[model.key,[.05,2,1.5]]]);
});

async function publisherTarget(frameId,trackId) {
  const read=path=>readFile(new URL(path,docs));
  const frame=JSON.parse(await read('demo/frames.json')).frames.find(f=>f.timestamp_ns===frameId);
  const scene=JSON.parse(await read(`demo/scenes/${frameId}.json`));
  const xyz=await loadFocusFrame(async p=>new Response(await read(p.slice(1))),frame,scene,new AbortController().signal);
  const box=scene.publisher_boxes.find(b=>b.track_uuid===trackId);
  const crop=cropFocusPoints(xyz,box),draft={...originalDraft(),id:box.track_uuid,category:box.category,center:[box.tx_m,box.ty_m,box.tz_m],size:[box.length_m,box.width_m,box.height_m],quaternion:[box.qw,box.qx,box.qy,box.qz]};
  return {key:`${frameId}/${box.track_uuid}`,source:box,crop,draft};
}

function applyStep({$,step,applied},axis,direction) {
  const count=applied.length;
  $('face-edit-start').send('click');step(axis,direction).send('click');$('face-edit-apply').send('click');
  assert.equal($('face-size-controls').hidden,true);
  assert.equal(applied.length,count+1);
  return applied[count];
}

test('opposite Applies in separate sessions restore the exact publisher height',async t=>{
  const target=await publisherTarget('315967376859506000','b7677ece-b0b0-4bf3-a0d6-ea62c50dd39a');
  const [l,w,h]=target.draft.size;
  assert.equal(h,0.9585189819335938);assert.equal(target.draft.category,'CONSTRUCTION_CONE');
  for(const [name,draft] of [
    ['all dimensions back at source',target.draft],
    ['all dimensions back at source but keep the corrected class',{...target.draft,category:'BOLLARD'}],
    ['preserve corrected class and other dimensions',{...target.draft,category:'BOLLARD',size:[l+.123456789,w+Number.EPSILON,h]}],
  ])await t.test(name,async()=>{
    const before=structuredClone(draft), f=await fixture({...target,draft});
    const first=applyStep(f,'height',1);
    assert.deepEqual(first,[target.key,[before.size[0],before.size[1],h+.1]]);
    const readback={...draft,size:first[1],verdict:'correct'};
    f.editor.sync({...target,draft:readback});
    const second=applyStep(f,'height',-1);
    assert.deepEqual(second,[target.key,before.size]);
    assert.deepEqual(draft,before);
    assert.equal(readback.category,before.category);
    assert.equal(readback.size[2],h+.1,'do not mutate the applied draft while reversing it');
  });
});

function heightFixture(publisherHeight,draftHeight) {
  const box={...source,height_m:publisherHeight}, draft={...originalDraft(),size:[4,2,draftHeight]};
  return fixture({source:box,crop:makeCrop(box),draft});
}

test('a real correction on the edited axis is not snapped just because it displays as the source size',async()=>{
  const h=1.5, edited=h+.1+1e-12, f=await heightFixture(h,edited);
  const [,size]=applyStep(f,'height',-1);
  assert.equal(size[2],edited-.1);assert.notEqual(size[2],h);
});

test('a same-session round trip keeps a distinct near-source draft as its own baseline',async()=>{
  const h=1.5, f=await heightFixture(h,h+Number.EPSILON);
  f.$('face-edit-start').send('click');f.step('height',1).send('click');f.step('height',-1).send('click');
  assert.equal(f.editor.dirty,false);assert.equal(f.$('face-edit-apply').disabled,true);
  f.$('face-edit-apply').send('click');assert.deepEqual(f.applied,[]);
});

test('several reversed steps keep the exact session baseline when intermediate values lose precision',async()=>{
  const f=await heightFixture(1.5,.05555555);
  f.$('face-edit-start').send('click');
  for(const sign of [1,1,1,-1,-1,-1])f.step('height',sign).send('click');
  assert.equal(f.editor.dirty,false);assert.equal(f.$('face-edit-apply').disabled,true);
});

test('an opposite Apply after a clipped step is not a return to the publisher size',async()=>{
  for(const [h,sign,bound] of [[29.95,1,30],[.07,-1,.05]]){
    const f=await heightFixture(h,h), [,clipped]=applyStep(f,'height',sign);
    assert.equal(clipped[2],bound);
    f.editor.sync({...f.model,draft:{...f.model.draft,size:clipped}});
    const [,restored]=applyStep(f,'height',-sign);
    assert.equal(restored[2],bound-sign*.1);assert.notEqual(restored[2],h);
  }
});

test('the legal endpoints are reachable and snapping cannot resurrect an out-of-bounds source',async()=>{
  const min=.05,max=30;
  for(const [what,sourceHeight,from,sign,want] of [
    ['return to inclusive minimum',min,min+.1,-1,min],
    ['return to inclusive maximum',max,max-.1,1,max],
    ['overshoot a source just above minimum',.05000000000000001,.149,-1,min],
    ['overshoot a source just below maximum',29.999999999999996,29.91,1,max],
    ['ignore source just below minimum',.049999999999999996,min+.1,-1,(min+.1)-.1],
    ['ignore source just above maximum',30.000000000000004,29.9,1,max],
  ]){
    const f=await heightFixture(sourceHeight,from);
    assert.deepEqual(applyStep(f,'height',sign),[f.model.key,[4,2,want]],what);
  }
});

test('a DOM-style canvas collection and a verified public BUS preserve every projected sensor row through a size edit',async()=>{
  const target=await publisherTarget('315967376859506000','bd26f1a7-a9d8-4db1-95ea-391b50781897');
  const {source:box,crop,draft}=target;
  const {$,step,cs,applied}=await fixture(target,cs=>Object.freeze({[Symbol.iterator]:()=>cs.values()}));
  assert.deepEqual([crop.insideCount,crop.shellCount],[1654,57]);
  const before=cs.map(dots);const sourceBytes=JSON.stringify([box,draft,crop.points]);
  $('face-edit-start').send('click');step('width',-1).send('click');
  for(const [i,[x,y,sign]] of [[0,1,1],[1,2,-1],[0,2,1]].entries()) {
    const c=cs[i],line=c.ctx.strokes.find(s=>!s.dash.length);const scale=line.rect[2]/draft.size[x];
    const ordered=[...crop.points.filter(p=>!p[6]),...crop.points.filter(p=>p[6])];
    const drawn=dots(c);assert.equal(drawn.length,ordered.length);assert.deepEqual(drawn,before[i]);
    for(const [j,p] of ordered.entries()) {
      const [l,t,w,h]=drawn[j].rect;
      nearly(l+w/2,c.rect.width/2+sign*p[3+x]*scale);nearly(t+h/2,c.rect.height/2-p[3+y]*scale);
    }
  }
  $('face-edit-apply').send('click');assert.equal(applied[0][1][0],box.length_m);assert.equal(applied[0][1][2],box.height_m);
  assert.equal(JSON.stringify([box,draft,crop.points]),sourceBytes);
});

test('two opposite edge drags restore the precise baseline; a round trip is not an unapplied edit',async()=>{
  const {$,cs,editor,applied}=await fixture(),c=cs[0];$('face-edit-start').send('click');
  for(const delta of [.1,-.1]){
    const [l,t,w,h]=dashed(c).rect,scale=solid(c).rect[2]/4,x=l+w,y=t+h/2;
    pointer(c,'pointerdown',x,y);pointer(c,'pointerup',x+scale*delta/2,y);
  }
  assert.equal(editor.dirty,false);assert.equal($('face-edit-apply').disabled,true);$('face-edit-apply').send('click');assert.deepEqual(applied,[]);
});

test('a mismatched crop or invalid publisher pose cannot display an invented human outline',async()=>{
  const {$,cs,editor,model}=await fixture();
  for(const state of [{...model,crop:{...model.crop,half:[2.2,1,.75]}},{...model,source:{...source,qw:0}}]) {
    editor.sync(state);assert.equal($('face-edit-start').disabled,true);assert.equal(cs.some(dashed),false);
    assert.equal(cs.some(c=>c.ctx.strokes.length),false);
  }
});
