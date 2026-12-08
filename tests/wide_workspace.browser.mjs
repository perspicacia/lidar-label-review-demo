// Read-only viewport regression. The thresholds are CSS pixels, not device pixels or a camera zoom.
// Run from ego-browser on a fresh tab: checkWideWorkspace(page, localURL, wideCases[i]).
export const wideCases = [
  {name:'laptop', width:1280, height:840, minW:930, minH:430, side:true},
  {name:'monitor', width:1920, height:1080, minW:1440, minH:560, side:true},
  {name:'phone', width:375, height:720, minW:365, minH:225, side:false},
  {name:'phone390', width:390, height:844, minW:380, minH:260, side:false},
  {name:'tablet', width:768, height:1024, minW:742, minH:355, side:false},
  {name:'landscape', width:844, height:390, minW:818, minH:190, side:false},
  {name:'compact-desktop', width:1024, height:768, minW:705, minH:390, side:true},
  {name:'narrow', width:320, height:568, minW:310, minH:185, side:false},
];
export async function measureWorkspace(page, url, spec) {
  await page.cdp('Emulation.setDeviceMetricsOverride',{width:spec.width,height:spec.height,deviceScaleFactor:1,mobile:false});
  await page.goto('about:blank');
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('#object-views')?.dataset.state==='ready' && !document.querySelector('#show-overview').disabled, undefined, {timeout:40000});
  return page.evaluate(async () => {
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const el = selector => document.querySelector(selector);
    const rect = selector => {const {left,top,right,bottom,width,height}=el(selector).getBoundingClientRect();return {left,top,right,bottom,width,height};};
    const cloud=el('#cloud');
    return {view:[innerWidth,innerHeight],cloud:rect('#cloud'), inspector:rect('#inspector'), photo:rect('.photo-thumb'),
      heading:rect('#selected-heading'), target:rect('#canvas-target'), targetText:el('#canvas-target').innerText,
      sideViews:rect('#object-views'), plots:[...document.querySelectorAll('.face-strip figure')].map(e=>{const {top,bottom}=e.getBoundingClientRect();return {top,bottom};}),
      save:rect('#save-next'), toolbar:rect('#view-toolbar'), firstColor:rect('[data-quick-filter=red]'),
      track:el('#object-views').dataset.box, frame:el('#frame-picker').selectedIndex, inside:el('#object-views').dataset.inside,
      overview:el('#show-overview').getAttribute('aria-pressed'), focus:el('#focus-selected').getAttribute('aria-pressed'), fullscreen:!!document.fullscreenElement,
      backingMatches:cloud.width===Math.round(rect('#cloud').width*Math.min(devicePixelRatio,2)) && cloud.height===Math.round(rect('#cloud').height*Math.min(devicePixelRatio,2)),
      overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+1};
  });
}
export function expectWideWorkspace(m, spec) {
  const {cloud:c,inspector:i}=m;
  const need = (ok,msg) => {if(!ok) throw new Error(`${spec.name}: ${msg} (${c.width.toFixed(1)}×${c.height.toFixed(1)} canvas at ${m.view.join('×')})`);};
  need(m.view[0]===spec.width && m.view[1]===spec.height,'unexpected viewport');
  need(c.width>=spec.minW && c.height>=spec.minH,'point canvas is too small');
  need(!m.overflow && !m.fullscreen && m.overview==='true' && m.focus==='false' && m.backingMatches,'whole-scene, bounds or canvas backing changed');
  if(spec.side){
    const f=m.sideViews;
    need(i.width>=280 && Math.abs(i.left-c.right)<=2 && Math.abs(f.left-i.left)<=2 && Math.abs(f.top-m.toolbar.top)<=2 && Math.abs(i.top-f.bottom)<=2,'keep both evidence and verdict in the adjacent rail');
  }else need(i.top>=c.bottom-1 && Math.abs(i.left-c.left)<=2,'place inspector under the wide canvas');
  if(spec.height>=550) need(c.bottom<=spec.height+1,'canvas must fit the first screen');
  need(m.plots.length===3 && m.plots.every(r=>r.top>=0 && r.bottom<=spec.height+1),'show all three labeled drawings before scrolling');
  if(!spec.side && spec.width<=490) need(m.target.height>0 && m.target.top>=0 && m.target.bottom<=spec.height && m.targetText.includes(m.track.slice(0,8)),'the selected source must be identified on the visible cloud');
  need(m.firstColor.top>=0 && m.firstColor.bottom<=spec.height && m.firstColor.height>=44,'first color control must be visible and touch-sized');
  // The verdict form follows the evidence on a phone; it need not fit above the fold.
  need(m.save.width>=44 && m.save.height>=44,'save button must retain its touch target');
}
export async function checkWideWorkspace(page,url,spec) {
  const measured=await measureWorkspace(page,url,spec);
  expectWideWorkspace(measured,spec);
  return measured;
}
// On a stacked layout, returning from a list item must reveal the evidence itself,
// not the page masthead with the focus view mostly below the landscape phone screen.
export async function checkStackedListReturn(page,url,spec) {
  await measureWorkspace(page,url,spec);
  const row='#box-list button[data-id]:not([aria-current="true"])';
  const [id,selector]=await page.evaluate(s=>{const id=document.querySelector(s).dataset.id;return [id,`#box-list button[data-id="${CSS.escape(id)}"]`];},row);
  await page.click(selector);
  await page.waitForFunction(id=>document.querySelector('#object-views')?.dataset.box===id &&
    document.querySelector('#show-overview').getAttribute('aria-pressed')==='true',id,{timeout:5000});
  const top=await page.evaluate(()=>document.querySelector('#view-area').getBoundingClientRect().top);
  if(Math.abs(top)>2) throw new Error(`${spec.name}: selected box view should align to the viewport, top=${top}`);
  return id;
}
