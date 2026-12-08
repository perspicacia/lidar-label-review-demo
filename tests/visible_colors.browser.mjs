// Run with a real browser Page; seed is derived from the original frame's boxes.
// This is read-only: use an empty QA tab, not an operator's review session.
export async function checkColorControls(page, url, seed, {anchor = false, interact = true, touch = false, screenshot, expectedInkBounds} = {}) {
  await page.goto('about:blank');
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('#object-views')?.dataset.state === 'ready', undefined, {timeout:40000});
  const first = await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const buttons = [...document.querySelectorAll('[data-quick-filter]')];
    const inView = el => {const r = el.getBoundingClientRect(); return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth+1 && r.top >= 0 && r.bottom <= innerHeight+1;};
    const cv = document.querySelector('#cloud');
    const image = await createImageBitmap(await new Promise(resolve => cv.toBlob(resolve)));
    const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d', {willReadFrequently:true});
    ctx.drawImage(image,0,0); image.close();
    // Only the original box outlines paint these saturated hues into #cloud.
    // Buttons, labels, photo annotations and all HTML overlays are excluded.
    const rgba = ctx.getImageData(0,0,cv.width,cv.height).data;
    const ink = {red:0,orange:0,blue:0}; let left=cv.width,right=-1,top=cv.height,bottom=-1;
    for(let i=0;i<rgba.length;i+=4){
      const [r,g,b]=[rgba[i],rgba[i+1],rgba[i+2]];
      // The source/filter key stays 'blue'; only the painted high-agreement hue is green.
      const key = r>105 && r-g>29 && b-g>2 ? 'red' : r>100 && r-g>18 && g-b>16 ? 'orange' : g>110 && g-r>24 && g-b>35 ? 'blue' : null;
      if(key){ink[key]++; const offset=i/4,x=offset%cv.width,y=Math.floor(offset/cv.width);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
    }
    const list=document.querySelector('#box-list'), head=list.querySelector('[data-id]');
    const box=list.getBoundingClientRect(), r=head?.getBoundingClientRect();
    const leftClip=box.left+list.clientLeft, topClip=box.top+list.clientTop;
    const firstRowVisible=!!head && inView(head) && r.left>=leftClip-1 && r.top>=topClip-1
      && r.right<=leftClip+list.clientWidth+1 && r.bottom<=topClip+list.clientHeight+1;
    return { viewport:[innerWidth,innerHeight], cloud:[cv.width,cv.height], ink, bounds:[left,top,right,bottom],
      legends:buttons.map(b=>({level:b.dataset.quickFilter,visible:inView(b),text:b.innerText,count:b.querySelector('[data-level-count]')?.textContent})),
      rowsVisible:[...document.querySelectorAll('.filters [data-filter]')].filter(inView).map(b=>b.dataset.filter),
      firstRowVisible,
      expanded:document.querySelector('#worklist-toggle').getAttribute('aria-expanded'),
      track:document.querySelector('#object-views').dataset.box, inside:document.querySelector('#object-views').dataset.inside,
      overview:document.querySelector('#show-overview').getAttribute('aria-pressed'), active:document.querySelector('[data-filter][aria-pressed=true]')?.dataset.filter,
      overflow:document.documentElement.scrollWidth>innerWidth+1 };
  });
  function ensure(ok,why){if(!ok)throw new Error(`${why}: ${JSON.stringify(first)}`);}
  const levels=['red','orange','blue'];
  ensure(first.legends.length===3 && levels.every((l,i)=>first.legends[i].level===l && first.legends[i].count===`${seed[l].length}개`),'missing or wrong frame color controls');
  ensure(!first.overflow && first.overview==='true' && first.track===seed.track && first.active===seed.active,'incorrect opening view, selection or overflow');
  if(!anchor)ensure(first.legends.every(b=>b.visible),'three touch-sized color controls must be on the first screen without scrolling');
  else ensure(first.expanded==='true' && first.firstRowVisible && levels.every(l=>first.rowsVisible.includes(l)),'worklist anchor must show its filters and unclipped first row');
  ensure(levels.every(l=>first.ink[l]>=25),'all three source hues must be painted in the canvas');
  // A different frame or aspect ratio can legitimately cover less of the canvas.
  // For a palette-only release compare all four edges to the actual previous raster at the same pose.
  if(expectedInkBounds)ensure(expectedInkBounds.length===4 && first.bounds.every((v,i)=>Math.abs(v-expectedInkBounds[i])<=1),'source wire extent changed from the measured baseline');
  else ensure(first.bounds[2]-first.bounds[0] > Math.min(...first.cloud)*.57,'actual colored boxes not legible in the canvas');
  if(screenshot)await page.screenshot({path:screenshot});
  if(interact){
    const choose = async level => {
      const sel=`[data-quick-filter="${level}"]`;
      if(!touch)return page.click(sel);
      const {x,y}=await page.evaluate(s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};},sel);
      await page.cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      await page.cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    };
    for(const level of levels){
      await choose(level);
      await page.waitForFunction(l=>document.querySelector(`[data-quick-filter="${l}"]`)?.getAttribute('aria-pressed')==='true',level,{timeout:4500});
      const got = await page.evaluate(() => ({
        active:document.querySelector('[data-filter][aria-pressed=true]')?.dataset.filter,
        quick:document.querySelector('[data-quick-filter][aria-pressed=true]')?.dataset.quickFilter,
        open:!document.querySelector('#worklist-body').hidden,
        selected:document.querySelector('#object-views').dataset.box,
        overview:document.querySelector('#show-overview').getAttribute('aria-pressed'),
        rows:[...document.querySelectorAll('#box-list [data-id]')].map(b=>b.dataset.id).sort(),
      }));
      ensure(got.active===level && got.quick===level && got.open && got.overview==='true' && got.rows.includes(got.selected) && JSON.stringify(got.rows)===JSON.stringify(seed[level]), `incorrect ${level} worklist or changed overview`);
    }
    await choose('blue');
    await page.waitForFunction(()=>document.querySelector('[data-filter=all]')?.getAttribute('aria-pressed')==='true',undefined,{timeout:4500});
    const all = await page.evaluate(() => [document.querySelector('[data-filter][aria-pressed=true]')?.dataset.filter,document.querySelectorAll('#box-list [data-id]').length,document.querySelectorAll('[data-quick-filter][aria-pressed=true]').length]);
    ensure(all[0]==='all' && all[1]===levels.reduce((n,k)=>n+seed[k].length,0) && all[2]===0, 'clicking the active color should restore all items');
  }
  return first;
}
