import './domstub';
import {strict as assert} from 'node:assert';
import {getTex} from '../src/game/textures';
// Capture Canvas calls, not rendered pixels. This detects missing markings in
// generated textures but does not replace a visual browser/device check.
const doc=document as any,create=doc.createElement.bind(doc),recorded=new WeakSet<object>();let lines:{x:number;y:number;w:number;h:number;color:string}[]=[];
doc.createElement=(tag:string)=>{
 const canvas=create(tag);if(tag!=='canvas')return canvas;
 const original=canvas.getContext.bind(canvas);
 canvas.getContext=(kind:string)=>{
  const ctx=original(kind);
  if(!recorded.has(ctx)){const fill=ctx.fillRect.bind(ctx);ctx.fillRect=(x:number,y:number,w:number,h:number)=>{if(typeof ctx.fillStyle==='string')lines.push({x,y,w,h,color:ctx.fillStyle});return fill(x,y,w,h);};recorded.add(ctx);}
  return ctx;
 };
 return canvas;
};
for(const key of ['road_city','road_city2','road_city3','road_highway','road_highway6','road_village','road_industrial']){
 lines=[];getTex(key);
 const paint=lines.filter(l=>l.h>=80 && l.w<=8 && l.color.startsWith('rgba(') && /^(rgba\((240,240,236|245,197,24|226,226,220|230,230,224|235,235,230),)/.test(l.color));
 assert(paint.some(l=>l.x>=115 && l.x<=137),`${key}: нет центральной разметки`);
 if(key!=='road_village')assert(paint.some(l=>l.x<15) && paint.some(l=>l.x>240),`${key}: нет краевых линий`);
}
console.log('✓ текстуры дорог: центральная разметка и края на асфальте');
