import type {Collision} from './collision';

/** Conservative on-foot sweep using a trusted server copy of the world's
 * collision grid. Expanded rectangles overestimate a circular player's corners.
 * Level walking only: this does not handle stairs, jumping, water or vehicles. */
export function clearPoliceWalkSegmentLab(col:Collision,from:{x:number;y:number;z:number},to:{x:number;y:number;z:number},radius=.33,height=1.7):boolean {
 if(!col||!from||!to||![from.x,from.y,from.z,to.x,to.y,to.z,radius,height].every(Number.isFinite)||radius<=0||radius>8||height<=0||height>4||Math.abs(to.y-from.y)>1e-8)return false;
 const dx=to.x-from.x,dz=to.z-from.z,length=Math.hypot(dx,dz);
 if(length>1)return false; // callers split larger movements into bounded steps
 const boxes=col.query((from.x+to.x)/2,(from.z+to.z)/2,length/2+radius+.001);
 for(const b of boxes){
  if(![b.x0,b.x1,b.y0,b.y1,b.z0,b.z1].every(Number.isFinite)||b.x0>b.x1||b.y0>b.y1||b.z0>b.z1)return false;
  if(b.y1<=from.y+.05||b.y0>=from.y+height)continue;
  let low=0,high=1;
  for(const [origin,delta,min,max] of [[from.x,dx,b.x0-radius,b.x1+radius],[from.z,dz,b.z0-radius,b.z1+radius]]){
   if(Math.abs(delta)<1e-12){if(origin<min||origin>max){low=2;break;}}
   else {let t0=(min-origin)/delta,t1=(max-origin)/delta;if(t0>t1)[t0,t1]=[t1,t0];low=Math.max(low,t0);high=Math.min(high,t1);if(low>high)break;}
  }
  if(low<=high)return false;
 }
 return true;
}
