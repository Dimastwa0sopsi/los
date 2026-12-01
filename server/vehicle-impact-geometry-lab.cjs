'use strict';
/* Isolated geometry experiment; NOT a live endpoint or anti-cheat.
 * All motion, dimensions, identities and time are assumed to come from a
 * trusted server simulation. Current live client positions do not satisfy this.
 * Constant heading, horizontal translation, fixed vertical intervals only.
 * The caller must separately authenticate actors, own time/history, prevent
 * replays, validate map/interior, and apply authoritative damage atomically.
 */
const finite=Number.isFinite;
function validBox(box,maxSpeed,duration) {
 if(!box || !box.start || !box.end || !finite(box.start.x)||!finite(box.start.z)||
   !finite(box.end.x)||!finite(box.end.z)||!finite(box.heading)||!finite(box.len)||!finite(box.wid)||
   !finite(box.y0)||!finite(box.y1)||box.len<=0||box.wid<=0||box.y1<=box.y0||
   box.len>40||box.wid>12||box.y1-box.y0>15) return false;
 return Math.hypot(box.end.x-box.start.x,box.end.z-box.start.z)<=maxSpeed*duration+1e-8;
}
function axes(box) {
 const s=Math.sin(box.heading),c=Math.cos(box.heading);
 return [[s,c],[c,-s]];
}
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
function radius(box,axis) {
 const [f,r]=axes(box);
 return Math.abs(dot(f,axis))*box.len/2+Math.abs(dot(r,axis))*box.wid/2;
}
/** Returns a candidate first contact fraction in [0,1], or null.
 * Rejects initial overlaps (not a new impact), over-speed tracks and samples
 * at different heights. This does not determine damage or real-world trust.
 */
function sweptImpact(a,b,{duration,maxSpeedA,maxSpeedB}={}) {
 if(!finite(duration)||duration<=0||duration>1||!finite(maxSpeedA)||maxSpeedA<0||!finite(maxSpeedB)||maxSpeedB<0||
    !validBox(a,maxSpeedA,duration)||!validBox(b,maxSpeedB,duration))return null;
 if(a.y0>=b.y1 || b.y0>=a.y1)return null;
 const relative=[b.start.x-a.start.x,b.start.z-a.start.z];
 const velocity=[(b.end.x-b.start.x)-(a.end.x-a.start.x),(b.end.z-b.start.z)-(a.end.z-a.start.z)];
 let enter=0,exit=1,startsOverlapping=true;
 for(const axis of [...axes(a),...axes(b)]) {
  const span=radius(a,axis)+radius(b,axis),p=dot(relative,axis),v=dot(velocity,axis);
  if(Math.abs(p)>span) startsOverlapping=false;
  if(Math.abs(v)<1e-12) {if(Math.abs(p)>span)return null;continue;}
  let lo=(-span-p)/v,hi=(span-p)/v;if(lo>hi)[lo,hi]=[hi,lo];
  enter=Math.max(enter,lo);exit=Math.min(exit,hi);
  if(enter>exit)return null;
 }
 if(startsOverlapping || enter<0 || enter>1 || exit<0)return null;
 // A stationary touch or sliding parallel to an existing contact is not a hit.
 if(enter===0 && exit===0)return null;
 return {fraction:enter};
}
module.exports={sweptImpact};
