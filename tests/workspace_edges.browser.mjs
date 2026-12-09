// After a loaded frame, measure the surfaces themselves. A navy body behind an
// inset workspace is not a full-width point cloud or a full-width review panel.
import assert from 'node:assert/strict';

export async function workspaceEdges(page) {
  return page.evaluate(() => {
    const $ = selector => document.querySelector(selector);
    const bounds = selector => { const r=$(selector).getBoundingClientRect(); return [r.left,r.right]; };
    const v=document.documentElement, head=$('#masthead'), cloud=$('#cloud');
    const split=matchMedia('(min-width: 900px)').matches;
    // These are UA insets, not a decorative gutter. clientWidth excludes a classic scrollbar.
    const probe=document.createElement('div');
    probe.style.cssText='position:fixed;visibility:hidden;pointer-events:none;padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)';
    document.body.append(probe);
    const css=getComputedStyle(probe), start=parseFloat(css.paddingLeft), end=v.clientWidth-parseFloat(css.paddingRight);
    probe.remove();
    const covers=(el,x,y)=>el.contains(document.elementFromPoint(x,y));
    const h=head.getBoundingClientRect(), c=cloud.getBoundingClientRect();
    const cloudY=Math.min(c.bottom,innerHeight,c.top+60)-1;
    const hits=[covers(head,0,h.top+h.height/2),covers(head,v.clientWidth-1,h.top+h.height/2),covers(cloud,start+.5,cloudY)];
    if(split){const f=$('#object-views'), r=f.getBoundingClientRect();hits.push(covers(f,end-1,r.top+Math.min(r.height/2,28)));}
    else hits.push(covers(cloud,end-1,cloudY));
    return {width:v.clientWidth,scrollWidth:v.scrollWidth,safe:[start,end],split,hits,
      head:bounds('#masthead'),work:bounds('#review-workspace'),cloud:bounds('#cloud'),faces:bounds('#object-views'),
      judge:bounds('#inspector'),shortcuts:bounds('#review-caption'),list:bounds('#worklist'),
      title:bounds('#masthead h1'),lastFrame:bounds('#frame-next'),save:bounds('#save-next'),footer:bounds('.source-strip')};
  });
}

export function expectWorkspaceEdges(s) {
  const [left,right]=s.safe;
  const at=(a,b,msg)=>assert.ok(Math.abs(a-b)<.1,`${msg}: ${a} vs ${b}`);
  assert.equal(s.scrollWidth,s.width,'no horizontal document scroll');
  assert.deepEqual(s.head,[0,s.width],'masthead spans the content viewport');
  for(const key of ['work','shortcuts','list']) {
    at(s[key][0],left,`${key} left edge`);at(s[key][1],right,`${key} right edge`);
  }
  at(s.cloud[0],left,'actual cloud left edge');
  for (const key of ['faces','judge']) {
    at(s[key][1],right,`${key} right edge`);
    at(s[key][0],s.split?s.cloud[1]:left,`${key} joined to its neighbor`);
  }
  if(!s.split)at(s.cloud[1],right,'stacked cloud right edge');
  assert.ok(s.hits.every(Boolean),'the header, drawn canvas and right panel own their edge pixels');
  assert.ok(s.title[0]>left && s.lastFrame[1]<right && s.save[1]<right,'controls keep their own breathing room');
  assert.ok(s.footer[0]>0 && s.footer[1]<s.width,'source credits remain inset');
}
