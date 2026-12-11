import {type WorldLayout} from './worldgenV1Lab';
import {planPoliceRoadRouteLab,type RoadPoint} from './policeRoadRouteV1Lab';

/** Experiment: route over the road graph. The caller must supply a trusted
 * world, server-owned patrol position and an independent segment safety test.
 * This is not a vehicle simulation and does not reserve or move a patrol. */
export type TransportPoint=RoadPoint;
export type TransportPlan={version:1;routeReady:true;worldVersion:string;stationId:number;points:TransportPoint[]};
export function planPoliceTransportLab(L:WorldLayout,from:TransportPoint,stationId:number,worldVersion:string,clearSegment:(a:TransportPoint,b:TransportPoint)=>boolean):TransportPlan|null {
 if(!L||!Number.isSafeInteger(stationId)||stationId<0||typeof worldVersion!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(worldVersion)||typeof clearSegment!=='function')return null;
 const station=L.buildings.find(b=>b.id===stationId && b.kind==='police' && b.enter===true && !b.removed);
 if(!station || !Number.isFinite(station.door?.x)||!Number.isFinite(station.door?.z))return null;
 const points=planPoliceRoadRouteLab(L,from,station.door,20,clearSegment);
 return points?{version:1,routeReady:true,worldVersion,stationId,points}:null;
}
