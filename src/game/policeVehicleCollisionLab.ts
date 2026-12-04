import type {Collision} from './collision';
import {clearPoliceWalkSegmentLab} from './policeWalkCollisionLab';

type Point={x:number;z:number};
/** Conservative experiment: enclose a vehicle body in a radius independent of
 * heading. Test each short segment against a trusted collision grid. False
 * positives at tight turns are intentional; no height changes, terrain/water,
 * traffic, moving pedestrians or rotated-car physics are modelled here. The
 * caller must provide authoritative level, body dimensions and world grid. */
export function clearPoliceVehicleSegmentLab(col:Collision,from:Point,to:Point,y:number,length:number,width:number,height:number):boolean {
 if(!col||!from||!to||![from.x,from.z,to.x,to.z,y,length,width,height].every(Number.isFinite)||length<=0||length>12||width<=0||width>5||height<=0||height>4||Math.abs(y)>100000||[from.x,from.z,to.x,to.z].some(v=>Math.abs(v)>100000))return false;
 const radius=Math.hypot(length,width)/2;
 const dx=to.x-from.x,dz=to.z-from.z,distance=Math.hypot(dx,dz);
 const count=Math.max(1,Math.ceil(distance));
 if(count>4096)return false;
 try{
  for(let i=0;i<count;i++){
   const a={x:from.x+dx*i/count,y,z:from.z+dz*i/count};
   const b={x:from.x+dx*(i+1)/count,y,z:from.z+dz*(i+1)/count};
   if(!clearPoliceWalkSegmentLab(col,a,b,radius,height))return false;
  }
  return true;
 }catch{return false;}
}
