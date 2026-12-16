import {Batcher, M, T} from './geom';

/** Shared decorative cabinet for the street and casino interior. +Z is the
 * front; the centre of every detail rotates with the cabinet. Gameplay and
 * colliders stay the responsibility of the caller. */
export function addSlotMachine(b:Batcher,x:number,z:number,angle:number,accent='#fbbf24') {
  const ca=Math.cos(angle),sa=Math.sin(angle);
  const at=(lx:number,lz:number)=>[x+ca*lx+sa*lz,z-sa*lx+ca*lz] as const;
  const box=(key:string,lx:number,y:number,lz:number,w:number,h:number,d:number,rx=0)=>{
    const [xx,zz]=at(lx,lz);b.add(key,T.box,M(xx,y,zz,angle,w,h,d,rx));
  };
  const plane=(key:string,lx:number,y:number,lz:number,w:number,h:number)=>{
    const [xx,zz]=at(lx,lz);b.add(key,T.plane,M(xx,y,zz,angle,w,h,1));
  };
  // Plinth, inset cabinet, illuminated vertical frame and top marquee.
  box('c:#111827',0,.09,0,.90,.18,.78);
  box('c:#312e5e',0,.66,-.02,.82,1.10,.70);
  box('c:#161629',0,1.41,-.02,.82,.95,.70);
  for(const side of [-1,1]) {
    box('c:#475569',side*.42,1.16,-.02,.06,1.80,.74);
    box('glow:'+accent,side*.42,1.30,.365,.035,1.45,.035);
    for(let i=0;i<5;i++) box(i%2?'glow:#f472b6':'glow:#fde68a',side*.42,.77+i*.27,.39,.055,.055,.035);
  }
  box('c:#1e1b4b',0,2.04,-.02,.94,.30,.75);
  box('glow:'+accent,0,2.23,-.02,.96,.05,.78);
  plane('sign:777 JACKPOT|#4c1d95',0,2.04,.37,.77,.22);
  // Three distinct reels framed by the dark display, with coloured symbols.
  box('c:#080d1a',0,1.47,.344,.72,.65,.045);
  for(let i=0;i<3;i++) {
    const xx=(i-1)*.215;
    box('c:#f8fafc',xx,1.47,.374,.19,.50,.025);
    plane(i===1?'slot:star':'slot:seven',xx,1.47,.391,.17,.32);
  }
  // Sloping controls, individual buttons, coin slot and prize hatch.
  box('c:#475569',0,.99,.27,.78,.12,.36,-.15);
  for(const [i,color] of ['#ef4444','#facc15','#22c55e'].entries()) box('glow:'+color,(i-1)*.20,1.07,.39,.13,.045,.11);
  box('c:#94a3b8',.25,.70,.347,.16,.07,.035);
  box('c:#080d1a',0,.32,.347,.50,.18,.04);
  box('c:#fbbf24',0,.22,.37,.55,.035,.035);
  // Lever remains within the conservative width of the street collider.
  box('c:#94a3b8',.40,1.10,.04,.045,.52,.045,0);
  const [lx,lz]=at(.40,.04);b.add('glow:#ef4444',T.sphere,M(lx,1.39,lz,0,.075,.075,.075));
}
