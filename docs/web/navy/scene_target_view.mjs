import {layoutTarget} from './scene_locator.mjs?v=public14';

const text=(el,s)=>{if(el.textContent!==s)el.textContent=s;};
const attr=(el,k,s)=>{if(el.getAttribute(k)!==String(s))el.setAttribute(k,s);};
const bracketPath=({left:l,top:t,right:r,bottom:b})=>{
  const k=Math.min(9,(r-l)*.3,(b-t)*.3);
  return `M${l},${t+k}V${t}h${k} M${r-k},${t}H${r}v${k} M${r},${b-k}V${b}h${-k} M${l+k},${b}H${l}v${-k}`;
};

// One label per scene, not one per box: this decoration never owns a hit area or changes the camera.
export function createSceneTargetView(layer,badge,canvas){
  const brackets=layer.querySelector('.locator-brackets'),line=layer.querySelector('.locator-leader'),pin=layer.querySelector('circle');
  const bracketUnder=layer.querySelector('.locator-brackets-under'),lineUnder=layer.querySelector('.locator-leader-under');
  const ink=(front,back,d)=>{attr(front,'d',d);attr(back,'d',d);};
  const mode=badge.querySelector('.locator-mode'),name=badge.querySelector('.locator-name'),id=badge.querySelector('.locator-id'),outside=badge.querySelector('.locator-outside');
  const dock=()=>{if(badge.style.transform)badge.style.removeProperty('transform');};
  function describeTarget(selected){
    const key='aria-describedby',refs=canvas.getAttribute(key)?.match(/[^\t\n\f\r ]+/g)??[]; // HTML space-separated IDs.
    if(refs.includes(badge.id)===selected)return;
    const next=selected?[badge.id,...refs]:refs.filter(ref=>ref!==badge.id);
    if(next.length)canvas.setAttribute(key,next.join(' '));else canvas.removeAttribute(key);
  }
  function clear(){
    // Hidden nodes can still supply accessible descriptions through an explicit IDREF.
    describeTarget(false);text(mode,'');text(name,'');text(id,'');
    layer.setAttribute('hidden','');badge.hidden=true;delete layer.dataset.box;delete layer.dataset.frame;
    delete badge.dataset.placement;delete badge.dataset.mode;outside.hidden=true;dock();
  }
  function paint({box,frame,editing,corners,width,height,blocked}){
    if(!box||!frame){clear();return null;}
    const phase=editing?'editing':'selected';if(badge.dataset.mode!==phase)badge.dataset.mode=phase;
    text(mode,editing?'수정 중':'선택');text(name,box.name_ko||box.category);text(id,'#'+box.track_uuid.slice(0,8));
    badge.hidden=false;describeTarget(true);
    // Measure the normal name, not the two-line off-screen hint. The text has a definite max-content width.
    if(!outside.hidden)outside.hidden=true;
    const size=badge.getBoundingClientRect();
    const plan=layoutTarget(corners,width,height,size,blocked);
    if(!plan){
      layer.setAttribute('hidden','');delete layer.dataset.box;delete layer.dataset.frame;
      badge.dataset.placement='outside';outside.hidden=false;dock();return null;
    }
    layer.removeAttribute('hidden');if(layer.dataset.box!==box.track_uuid)layer.dataset.box=box.track_uuid;
    if(layer.dataset.frame!==frame)layer.dataset.frame=frame;
    ink(brackets,bracketUnder,bracketPath(plan.bounds));attr(pin,'cx',plan.anchor.x);attr(pin,'cy',plan.anchor.y);
    if(plan.label&&plan.leader){
      badge.dataset.placement='anchored';const pos=`translate(${plan.label.left}px, ${plan.label.top}px)`;
      if(badge.style.transform!==pos)badge.style.transform=pos;
      ink(line,lineUnder,`M${plan.leader.x},${plan.leader.y} L${plan.anchor.x},${plan.anchor.y}`);
    }else{badge.dataset.placement='corner';dock();ink(line,lineUnder,'');}
    return plan;
  }
  return {clear,paint};
}
