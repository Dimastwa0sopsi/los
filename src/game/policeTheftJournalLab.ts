/** Experimental single-tab intent journal, not wired to the game. A caller
 * must bind responses to an authenticated current session and reconcile the
 * authoritative current account/vehicle state separately. Storage can be
 * cleared externally and does not coordinate other tabs or devices. */
export interface TheftJournalStorage {getItem(key:string):string|null;setItem(key:string,value:string):void;removeItem(key:string):void}
type Intent={version:1;requestId:string;vehicleId:string};
type Status='ready'|'pending'|'blocked';
const validRequest=(s:unknown):s is string=>typeof s==='string'&&/^[a-zA-Z0-9-]{16,80}$/.test(s);
const validVehicle=(s:unknown):s is string=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,96}$/.test(s);
function parse(raw:string):Intent|null{
 try{const o:unknown=JSON.parse(raw);if(!o||typeof o!=='object'||Array.isArray(o))return null;
  const v=o as Record<string,unknown>;
  if(Object.keys(v).sort().join(',')!=='requestId,vehicleId,version'||v.version!==1||!validRequest(v.requestId)||!validVehicle(v.vehicleId))return null;
  return {version:1,requestId:v.requestId,vehicleId:v.vehicleId};
 }catch{return null;}
}
export class PoliceTheftJournalLab {
 private intent:Intent|null=null;
 private status:Status='blocked';
 constructor(private storage:TheftJournalStorage,private key:string){this.load();}
 private load(){
  try{const raw=this.storage.getItem(this.key);if(raw===null){this.status='ready';return;}
   const p=parse(raw);if(p){this.intent=p;this.status='pending';}else this.status='blocked';
  }catch{this.status='blocked';}
 }
 state():Status{return this.status;}
 begin(requestId:string,vehicleId:string):{type:'police_theft_request';requestId:string;vehicleId:string}|null {
  if(this.status!=='ready'||!validRequest(requestId)||!validVehicle(vehicleId))return null;
  const intent:Intent={version:1,requestId,vehicleId};
  try{
   // Detect a pre-existing intent or storage that silently dropped a write.
   // This is not an atomic cross-tab lock; the journal remains single-tab.
   if(this.storage.getItem(this.key)!==null){this.status='blocked';return null;}
   const encoded=JSON.stringify(intent);this.storage.setItem(this.key,encoded);
   if(this.storage.getItem(this.key)!==encoded){this.status='blocked';return null;}
  }catch{this.status='blocked';return null;}
  this.intent=intent;this.status='pending';return {type:'police_theft_request',requestId,vehicleId};
 }
 recovery():{type:'police_theft_recover';requestId:string;vehicleId:string}|null {
  if(this.status!=='pending'||!this.intent)return null;
  return {type:'police_theft_recover',requestId:this.intent.requestId,vehicleId:this.intent.vehicleId};
 }
 /** Accept only an authenticated recovery response for the exact intent.
  * Do not install a receipt's historical stars as current state. */
 resolve(response:unknown):boolean {
  if(this.status!=='pending'||!this.intent||!response||typeof response!=='object'||Array.isArray(response))return false;
  const r=response as Record<string,unknown>;
  const current=r.current;
  if(r.ok!==true||r.replay!==true||(r.outcome!=='committed'&&r.outcome!=='cancelled')||r.requestId!==this.intent.requestId||r.vehicleId!==this.intent.vehicleId||!current||typeof current!=='object'||Array.isArray(current))return false;
  const c=current as Record<string,unknown>;
  if(!Number.isSafeInteger(c.stars)||Number(c.stars)<0||Number(c.stars)>3||!Number.isSafeInteger(c.revision)||Number(c.revision)<0)return false;
  try{
   // Never delete a different intent that replaced this one externally.
   if(this.storage.getItem(this.key)!==JSON.stringify(this.intent)){this.status='blocked';return false;}
   this.storage.removeItem(this.key);
  }catch{return false;}
  this.intent=null;this.status='ready';return true;
 }
}
