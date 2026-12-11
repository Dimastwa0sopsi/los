import {RIVER_CENTER_X,RIVER_AMPLITUDE,RIVER_HALF_WIDTH,type WorldLayout} from './worldgenV1Lab';
type Point={x:number;z:number};
type Surface=Pick<WorldLayout,'bounds'|'bridges'|'pools'>;
/** Conservative static surface guard, not a full terrain model. The entire
 * swept bounding square must remain inside the map, outside pool rectangles,
 * and outside the global river envelope, unless fully supported by a single
 * level bridge. Over-rejection is intentional. Bridge elevation is not
 * simulated: nonzero or invalid deck heights are rejected. */
export function clearPoliceSurfaceLab(L:Surface,a:Point,b:Point,radius:number):boolean {
 if(!L||!a||!b||![a.x,a.z,b.x,b.z,radius].every(Number.isFinite)||radius<0||radius>8||![L.bounds?.x0,L.bounds?.x1,L.bounds?.z0,L.bounds?.z1].every(Number.isFinite)||!Array.isArray(L.bridges)||!Array.isArray(L.pools))return false;
 const dx=b.x-a.x,dz=b.z-a.z,dist=Math.hypot(dx,dz),count=Math.max(1,Math.ceil(dist));if(count>4096)return false;
 const bound=L.bounds;if(bound.x0>=bound.x1||bound.z0>=bound.z1)return false;
 for(const p of L.pools)if(!p||![p.x,p.z,p.w,p.d].every(Number.isFinite)||p.w<=0||p.d<=0)return false;
 for(const bridge of L.bridges)if(!bridge||![bridge.x0,bridge.x1,bridge.z0,bridge.z1,bridge.y].every(Number.isFinite)||bridge.x0>=bridge.x1||bridge.z0>=bridge.z1)return false;
 const riverMin=RIVER_CENTER_X-Math.abs(RIVER_AMPLITUDE)-RIVER_HALF_WIDTH;
 const riverMax=RIVER_CENTER_X+Math.abs(RIVER_AMPLITUDE)+RIVER_HALF_WIDTH;
 for(let i=0;i<count;i++){
  const x0=a.x+dx*i/count,x1=a.x+dx*(i+1)/count,z0=a.z+dz*i/count,z1=a.z+dz*(i+1)/count;
  const loX=Math.min(x0,x1)-radius,hiX=Math.max(x0,x1)+radius,loZ=Math.min(z0,z1)-radius,hiZ=Math.max(z0,z1)+radius;
  if(loX<=bound.x0||hiX>=bound.x1||loZ<=bound.z0||hiZ>=bound.z1)return false;
  // Pools are independent of river and never silently overridden by bridges.
  if(L.pools.some(p=>loX<=p.x+p.w/2&&hiX>=p.x-p.w/2&&loZ<=p.z+p.d/2&&hiZ>=p.z-p.d/2))return false;
  if(loX<=riverMax&&hiX>=riverMin){
   if(!L.bridges.some(br=>Math.abs(br.y)<=1e-8&&loX>br.x0&&hiX<br.x1&&loZ>br.z0&&hiZ<br.z1))return false;
  }
 }
 return true;
}
