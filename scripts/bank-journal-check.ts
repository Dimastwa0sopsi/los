import {strict as assert} from 'node:assert';
import {BankJournal,type BankRequest} from '../src/game/bankJournal';
import {NetClient} from '../src/game/net';
(globalThis as any).window=globalThis;(globalThis as any).WebSocket={OPEN:1};
class Storage {
 data=new Map<string,string>();readFailure=false;writeFailure=false;
 get length(){if(this.readFailure)throw Error('blocked');return this.data.size;}
 key(i:number){return [...this.data.keys()][i]??null;}
 getItem(k:string){if(this.readFailure)throw Error('blocked');return this.data.get(k)??null;}
 setItem(k:string,v:string){if(this.writeFailure)throw Error('quota');this.data.set(k,String(v));}
 removeItem(k:string){this.data.delete(k);}
}
const req:BankRequest={requestId:'journal-request-00000001',revision:3,cashEpoch:1,action:'deposit',amount:20};
const storage=new Storage(),url='wss://bank.test',name='Tester';(globalThis as any).localStorage=storage;
const journal=new BankJournal(storage,url,name);
assert(journal.write(req));assert.deepEqual(journal.list(),{ok:true,requests:[req]});
assert(!journal.write(req),'a request cannot overwrite its own recovery hint');
assert(!journal.clear({...req,amount:21}),'changed hints cannot be removed');assert(journal.clear(req));
storage.writeFailure=true;assert(!journal.write(req));storage.writeFailure=false;storage.readFailure=true;assert(!journal.list().ok);storage.readFailure=false;
function fakeClient(){
 const n:any=new NetClient(name,'m',url,{mode:'login',password:'password-123'}),sent:any[]=[],errors:string[]=[];
 n.ws={readyState:1,send:(s:string)=>sent.push(JSON.parse(s)),close(){}};n.status='online';n.handshake=true;n.onSaveError=(e:string)=>errors.push(e);
 const login=()=>n.handle(JSON.stringify({type:'login_success',caps:{accounts:1,saveIds:1,cashEpoch:1,bank:1},cashEpoch:1,accountRevision:3,accountState:{money:100},player:{id:1,money:100}}));
 return {n,sent,errors,login};
}
// A malformed or old-format journal must never be discarded while a save proceeds.
assert(journal.write(req));const key=[...storage.data.keys()][0];storage.data.set(key,JSON.stringify({version:1,request:{requestId:req.requestId,revision:3,action:'deposit',amount:20}}));
const damaged=fakeClient();damaged.login();damaged.n.saveAccount({money:100});
assert(damaged.n.saveConflict && damaged.errors.length);assert(!damaged.sent.some(m=>m.type==='account_save'));damaged.n.close();storage.data.clear();
// A second tab writing during password authentication is recovered before any queued save.
const during=fakeClient();assert(journal.write(req));during.n.saveAccount({money:100});during.login();
assert(during.sent.some(m=>m.type==='bank_recover'));assert(!during.sent.some(m=>m.type==='account_save'));during.n.close();storage.data.clear();
// A hint appearing in another tab during an active session blocks stale saves.
const cross=fakeClient();cross.login();assert(journal.write(req));cross.n.saveAccount({money:100});
assert(cross.n.saveConflict && cross.errors.length);assert(!cross.sent.some(m=>m.type==='account_save'));cross.n.close();
console.log('✓ bank journal: unreadable/old entries, write failure, login race and cross-tab hints fail closed');
