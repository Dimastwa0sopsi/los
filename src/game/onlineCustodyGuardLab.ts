import {validCustodyState, type CustodyState} from './policeCustodyLab';

/** Experimental client-side display/action barrier. Not connected to Game.
 * It is not authorization: the server must enforce every action independently.
 * Replies are accepted only for the latest request in the current connection.
 * Local time never releases a sentence. */
export type CustodyGuardStatus = {phase:'unknown'} | CustodyState;
export type CustodyQuery = {generation:number;sequence:number};
export class OnlineCustodyGuardLab {
 private generation=0;
 private sequence=0;
 private connected=false;
 private status:CustodyGuardStatus={phase:'unknown'};
 connect():void {this.generation++;this.sequence=0;this.connected=true;this.status={phase:'unknown'};}
 disconnect():void {this.generation++;this.sequence=0;this.connected=false;this.status={phase:'unknown'};}
 begin():CustodyQuery|null {
  if(!this.connected)return null;
  this.sequence++;this.status={phase:'unknown'};
  return {generation:this.generation,sequence:this.sequence};
 }
 receive(query:CustodyQuery,response:unknown):boolean {
  if(!this.connected || !query || query.generation!==this.generation || query.sequence!==this.sequence)return false;
  // Consume the query exactly once, including on error; a later reply cannot
  // override a failed status fetch or masquerade as a newer server snapshot.
  this.sequence++;
  if(!response || typeof response!=='object' || Array.isArray(response)){this.status={phase:'unknown'};return false;}
  const r=response as {ok?:unknown;state?:unknown};
  if(r.ok!==true || !validCustodyState(r.state)){this.status={phase:'unknown'};return false;}
  this.status={...r.state};return true;
 }
 snapshot():CustodyGuardStatus {return {...this.status};}
 canAct():boolean {return this.connected && this.status.phase==='free';}
}
