// Browser evidence: use the actual mint handle pixels instead of duplicating projection math.
import assert from 'node:assert/strict';
export async function edgeHandle(page,face,edge){
 return page.evaluate(({face,edge})=>{
  const c=document.querySelector(`[data-face=${face}]`), r=c.getBoundingClientRect();const px=c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,c.width,c.height).data, ink=[];
  for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){const i=(y*c.width+x)*4;if(Math.abs(px[i]-155)<=1 && px[i+1]>=254 && Math.abs(px[i+2]-227)<=1)ink.push([x,y]);}
  if(!ink.length)throw Error('No painted edit handles');const axis=edge==='right'?0:1;
  const value=edge==='right'?Math.max(...ink.map(p=>p[axis])):Math.min(...ink.map(p=>p[axis]));const points=ink.filter(p=>Math.abs(p[axis]-value)<3);
  const avg=i=>points.reduce((sum,p)=>sum+p[i],0)/points.length;return {x:r.x+avg(0)*r.width/c.width,y:r.y+avg(1)*r.height/c.height};
 },{face,edge});
}
export async function dragEdge(page,{face='top',edge='right',dx=12,dy=0,touch=false}={}){
 const h=await edgeHandle(page,face,edge),before=await page.evaluate(()=>document.querySelector('#face-human-size').textContent);
 if(touch){
  const send=(type,pts)=>page.cdp('Input.dispatchTouchEvent',{type,touchPoints:pts});
  await send('touchStart',[h]);await send('touchMove',[{x:h.x+dx,y:h.y+dy}]);await send('touchEnd',[]);
 }else{await page.mouse.move(h.x,h.y);await page.mouse.down();await page.mouse.move(h.x+dx,h.y+dy);await page.mouse.up();}
 const after=await page.evaluate(()=>document.querySelector('#face-human-size').textContent);assert.notEqual(after,before,'dragging a drawn edge must change dimensions');return {h,before,after};
}
export async function getPanel(page){return page.evaluate(()=>{const {x,y,width,height}=document.querySelector('#object-views').getBoundingClientRect();return {x,y,width,height};});}
