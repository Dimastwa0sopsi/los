import {astar, nearestRoadPoint, validRoadLink, type WorldLayout} from './worldgenV1Lab';

/** Isolated server-side route prototype. Layout and collision predicate must
 * be server-owned. This plans a graph route, not vehicle physics. */
export type RoadPoint={x:number;z:number};
const distance=(a:RoadPoint,b:RoadPoint)=>Math.hypot(a.x-b.x,a.z-b.z);
const point=(p:RoadPoint)=>!!p&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&Math.abs(p.x)<=100000&&Math.abs(p.z)<=100000;
export function planPoliceRoadRouteLab(L:WorldLayout,from:RoadPoint,to:RoadPoint,maxConnector:number,clearSegment:(a:RoadPoint,b:RoadPoint)=>boolean):RoadPoint[]|null {
 if(!L||!point(from)||!point(to)||!Number.isFinite(maxConnector)||maxConnector<0||maxConnector>20||typeof clearSegment!=='function')return null;
 const start=nearestRoadPoint(L,from.x,from.z),end=nearestRoadPoint(L,to.x,to.z);
 if(start.e<0||end.e<0||start.d>maxConnector||end.d>maxConnector)return null;
 const se=L.edges[start.e],ee=L.edges[end.e];if(!se||!ee)return null;
 const link=(a:number,b:number,e:number)=>L.adj[a]?.some(l=>l.n===b&&l.e===e&&validRoadLink(L,a,l))===true;
 const candidates:RoadPoint[][]=[];
 const add=(nodes:number[])=>{
  const raw=[{x:from.x,z:from.z},{x:start.x,z:start.z},...nodes.map(i=>({x:L.nodes[i].x,z:L.nodes[i].z})),{x:end.x,z:end.z}];
  const points=raw.filter((p,i)=>i===0||distance(p,raw[i-1])>1e-6);
  if(points.length===1)points.push({...points[0]});
  if(points.length>2048)return;
  try{for(let i=1;i<points.length;i++)if(clearSegment(points[i-1],points[i])!==true)return;}catch{return;}
  candidates.push(points);
 };
 if(start.e===end.e&&(Math.abs(start.t-end.t)<1e-9||(end.t>start.t?link(se.a,se.b,start.e):link(se.b,se.a,start.e))))add([]);
 for(const startNode of [se.a,se.b])for(const endNode of [ee.a,ee.b]){
  const toStart=startNode===se.a?start.t:1-start.t;
  if(toStart>1e-9&&!link(startNode===se.a?se.b:se.a,startNode,start.e))continue;
  const fromEnd=endNode===ee.a?end.t:1-end.t;
  if(fromEnd>1e-9&&!link(endNode,endNode===ee.a?ee.b:ee.a,end.e))continue;
  const path=astar(L,startNode,endNode);if(path)add(path);
 }
 if(!candidates.length)return null;
 const length=(p:RoadPoint[])=>p.slice(1).reduce((sum,v,i)=>sum+distance(p[i],v),0);
 candidates.sort((a,b)=>length(a)-length(b));return candidates[0];
}
/** Goal is the projection onto a nearby road, not the player's position.
 * Maximum offset 4 keeps the target within capture range at the endpoint. */
export function planPolicePursuitRouteLab(L:WorldLayout,from:RoadPoint,target:RoadPoint,clearSegment:(a:RoadPoint,b:RoadPoint)=>boolean):RoadPoint[]|null {
 return planPoliceRoadRouteLab(L,from,target,4,clearSegment);
}
