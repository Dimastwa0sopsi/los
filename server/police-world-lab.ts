import {createHash} from 'node:crypto';
import {generateLayout, type WorldLayout} from '../src/game/worldgen';
import {Collision} from '../src/game/collision';
import {clearPoliceVehicleSegmentLab} from '../src/game/policeVehicleCollisionLab';
import {clearPoliceWalkSegmentLab} from '../src/game/policeWalkCollisionLab';
import {planPolicePursuitRouteLab, type RoadPoint} from '../src/game/policeRoadRouteLab';
import {planPoliceTransportLab, type TransportPlan} from '../src/game/policeTransportRouteLab';
import {clearPoliceSurfaceLab} from '../src/game/policeSurfaceLab';
import {RIVER_CENTER_X,RIVER_AMPLITUDE,RIVER_PERIOD,RIVER_HALF_WIDTH} from '../src/game/worldgen';
import {POLICE_WORLD_ALGORITHM as V1_ALGORITHM} from './police-world-v1-lab';
import {POLICE_WORLD_ALGORITHM as V2_ALGORITHM} from './police-world-v2-lab';
import {POLICE_WORLD_ALGORITHM as V3_ALGORITHM} from './police-world-v3-lab';
import {loadPoliceWorldSnapshotLab as loadV4, POLICE_WORLD_ALGORITHM as V4_ALGORITHM} from './police-world-v4-lab';

/** Node-only isolated server-world experiment. No client can supply geometry,
 * vehicle dimensions or version. Not used by the live server. A fingerprint
 * covers only the serialized static routing/collision/surface subset; it is not a
 * complete game version or a substitute for migration. No dynamic vehicles,
 * terrain, interiors, elevation changes or physical steering yet. */
// Change this identifier whenever any pinned routing/collision algorithm changes.
// The source-integrity test catches changes made without updating the manifest.
export const POLICE_WORLD_ALGORITHM='police-routing-v5';
const versionOf=(raw:string)=>'lab3-'+createHash('sha256').update(raw).digest('hex').slice(0,40);
/** Generate a server-owned static snapshot. No client-supplied world data. */
export function createPoliceWorldLab(){
 const source=generateLayout();
 const data={schema:3,algorithm:POLICE_WORLD_ALGORITHM,nodes:source.nodes,edges:source.edges,adj:source.adj,colliders:source.colliders,
  surface:{bounds:source.bounds,bridges:source.bridges,pools:source.pools,river:[RIVER_CENTER_X,RIVER_AMPLITUDE,RIVER_PERIOD,RIVER_HALF_WIDTH],guard:'envelope-v1'},
  stations:source.buildings.filter(b=>b.kind==='police').map(b=>({id:b.id,kind:b.kind,enter:b.enter,removed:!!b.removed,door:b.door}))};
 const raw=JSON.stringify(data);
 return loadPoliceWorldSnapshotLab(raw,versionOf(raw));
}
/** Restore only a trusted local archive, never a client packet. Expected hash
 * comes from the server's protected reservation. It detects corruption, not
 * an attacker who can change both archive and reservation. The supported
 * schema/algorithm must be preserved when route code changes. */
export function loadPoliceWorldSnapshotLab(raw:string,expectedVersion:string){
 if(typeof raw!=='string'||raw.length>8_000_000||typeof expectedVersion!=='string'||!/^lab3-[a-f0-9]{40}$/.test(expectedVersion)||versionOf(raw)!==expectedVersion)throw Error('invalid snapshot');
 let d:any;try{d=JSON.parse(raw);}catch{throw Error('invalid snapshot');}
 // Old snapshots keep their original routing implementations and colliders;
 // v4 delegates earlier versions in turn. New beach layout uses v5 only.
 if(d?.algorithm===V1_ALGORITHM||d?.algorithm===V2_ALGORITHM||d?.algorithm===V3_ALGORITHM||d?.algorithm===V4_ALGORITHM)return loadV4(raw,expectedVersion);
 const bounded=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=100000;
 const arr=(v:unknown,max:number)=>Array.isArray(v)&&v.length<=max;
 if(!d||d.schema!==3||d.algorithm!==POLICE_WORLD_ALGORITHM||JSON.stringify(d)!==raw||!arr(d.nodes,20000)||!arr(d.edges,30000)||!arr(d.adj,20000)||d.adj.length!==d.nodes.length||!arr(d.colliders,50000)||!arr(d.stations,5000)||!d.surface||d.surface.guard!=='envelope-v1'||JSON.stringify(d.surface.river)!==JSON.stringify([RIVER_CENTER_X,RIVER_AMPLITUDE,RIVER_PERIOD,RIVER_HALF_WIDTH])||!arr(d.surface.pools,5000)||!arr(d.surface.bridges,5000))throw Error('invalid snapshot');
 if(!d.nodes.every((n:any,i:number)=>n&&n.id===i&&bounded(n.x)&&bounded(n.z))||!d.edges.every((e:any,i:number)=>e&&e.id===i&&Number.isInteger(e.a)&&Number.isInteger(e.b)&&e.a>=0&&e.b>=0&&e.a<d.nodes.length&&e.b<d.nodes.length&&bounded(e.w)&&e.w>0)||!d.adj.every((links:any)=>arr(links,30000)&&links.every((l:any)=>l&&Number.isInteger(l.n)&&l.n>=0&&l.n<d.nodes.length&&Number.isInteger(l.e)&&l.e>=0&&l.e<d.edges.length)))throw Error('invalid snapshot');
 // Collision grid insertion expands each rectangle by cells; bound both
 // individual and aggregate work to avoid pathological archives.
 let gridCells=0;
 if(!d.colliders.every((b:any)=>{
  if(!b||![b.x0,b.x1,b.y0,b.y1,b.z0,b.z1].every(bounded)||b.x0>b.x1||b.y0>b.y1||b.z0>b.z1)return false;
  const cells=(Math.floor(b.x1/16)-Math.floor(b.x0/16)+1)*(Math.floor(b.z1/16)-Math.floor(b.z0/16)+1);gridCells+=cells;
  return cells<=4096&&gridCells<=2_000_000;
 })||!d.stations.every((s:any)=>s&&Number.isSafeInteger(s.id)&&s.id>=0&&s.kind==='police'&&typeof s.enter==='boolean'&&typeof s.removed==='boolean'&&s.door&&bounded(s.door.x)&&bounded(s.door.z)))throw Error('invalid snapshot');
 const bounds=d.surface.bounds;
 if(!bounds||![bounds.x0,bounds.x1,bounds.z0,bounds.z1].every(bounded)||bounds.x0>=bounds.x1||bounds.z0>=bounds.z1||!d.surface.bridges.every((b:any)=>b&&[b.x0,b.x1,b.z0,b.z1,b.y].every(bounded)&&b.x0<b.x1&&b.z0<b.z1)||!d.surface.pools.every((p:any)=>p&&[p.x,p.z,p.w,p.d].every(bounded)&&p.w>0&&p.d>0))throw Error('invalid snapshot');
 const layout={nodes:d.nodes,edges:d.edges,adj:d.adj,colliders:d.colliders,buildings:d.stations,bounds,bridges:d.surface.bridges,pools:d.surface.pools} as WorldLayout;
 const worldVersion=expectedVersion;
 const collision=new Collision(layout.colliders);
 // Fixed test vehicle dimensions, not read from a player-controlled packet.
 const clearVehicle=(a:RoadPoint,b:RoadPoint)=>clearPoliceSurfaceLab(layout,a,b,Math.hypot(4.6,2)/2)&&clearPoliceVehicleSegmentLab(collision,a,b,0,4.6,2,2.1);
 // Only ground-level movement is supported; an arbitrary y cannot bypass water.
 const clearWalk=(a:{x:number;y:number;z:number},b:{x:number;y:number;z:number})=>!!a&&!!b&&a.y===0&&b.y===0&&clearPoliceSurfaceLab(layout,a,b,.33)&&clearPoliceWalkSegmentLab(collision,a,b);
 const planPursuit=(a:RoadPoint,b:RoadPoint)=>planPolicePursuitRouteLab(layout,a,b,clearVehicle);
 const planTransport=(a:RoadPoint,stationId:number)=>planPoliceTransportLab(layout,a,stationId,worldVersion,clearVehicle);
 // A client-supplied path is never accepted merely because it is clear. The
 // server recomputes its canonical route from its own live patrol position.
 const verifyTransport=(patrol:RoadPoint,stationId:number,claimed:unknown):boolean=>{
  if(!claimed||typeof claimed!=='object'||Array.isArray(claimed))return false;
  const c=claimed as Partial<TransportPlan>;
  if(Object.keys(c).sort().join(',')!=='points,routeReady,stationId,version,worldVersion'||c.version!==1||c.routeReady!==true||c.worldVersion!==worldVersion||c.stationId!==stationId||!Array.isArray(c.points)||c.points.length>2048)return false;
  const actual=planTransport(patrol,stationId);if(!actual||actual.points.length!==c.points.length)return false;
  return actual.points.every((p,i)=>{
   const q=c.points![i];return !!q&&typeof q==='object'&&!Array.isArray(q)&&Object.keys(q).sort().join(',')==='x,z'&&q.x===p.x&&q.z===p.z;
  });
 };
 return Object.freeze({worldVersion,exportSnapshot:()=>raw,clearVehicle,clearWalk,planPursuit,planTransport,verifyTransport});
}
