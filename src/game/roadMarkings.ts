import type {WorldLayout} from './worldgen';

export interface CrosswalkStrip { ax:number; az:number; bx:number; bz:number; width:number; node:number }
/** Crosswalks only where the whole marking lies on a visible, trimmed city
 * road approaching a real city junction. Does not alter the navigation graph. */
export function crosswalksForEdge(L:WorldLayout,index:number,visible:readonly (readonly [number,number])[],startT:number,endT:number):CrosswalkStrip[] {
 const e=L.edges[index];if(!e || (e.kind!=='city' && e.kind!=='avenue'))return [];
 const a=L.nodes[e.a],b=L.nodes[e.b];if(!a||!b)return [];
 const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
 if(len<1e-6 || !Number.isFinite(startT) || !Number.isFinite(endT) || startT<0 || endT>1 || startT>=endT || !Number.isFinite(e.w) || e.w<=.6)return [];
 const junction=(id:number)=>L.nodes[id].gi!==undefined && (L.adj[id]?.length ?? 0)>=3;
 const out:CrosswalkStrip[]=[];
 const add=(t0:number,t1:number,node:number,reverse=false)=>{
  if(t0<startT || t1>endT || t1<=t0 || !visible.some(([lo,hi])=>t0>=lo-1e-8 && t1<=hi+1e-8))return;
  const from=reverse?t1:t0,to=reverse?t0:t1;
  out.push({ax:a.x+dx*from,az:a.z+dz*from,bx:a.x+dx*to,bz:a.z+dz*to,width:e.w-.6,node});
 };
 // 3 m deep, with a small margin from the junction patch.
 if(junction(e.a))add(startT+.2/len,startT+3.2/len,e.a,true);
 if(junction(e.b))add(endT-3.2/len,endT-.2/len,e.b);
 return out;
}
