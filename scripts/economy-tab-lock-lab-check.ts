import {withEconomyTabLock} from '../src/game/economyTabLockLab';
import {EconomyJournal} from '../src/game/economyJournal';
function assert(v:unknown,msg:string):asserts v {if(!v)throw Error(msg);}
// Simulated browser lock manager, not a browser implementation test.
const held=new Set<string>();
const fake={request:async (key:string,_options:unknown,callback:(lock:unknown)=>Promise<void>)=>{
  if(held.has(key)){await callback(null);return;}
  held.add(key);try{await callback({name:key});}finally{held.delete(key);}
}} as unknown as Pick<LockManager,'request'>;
(async()=>{
  let release!:()=>void, entered!:()=>void;
  const acquired=new Promise<void>(r=>{entered=r;}),gate=new Promise<void>(r=>{release=r;});
  const first=withEconomyTabLock(fake,'wss://example.test/game','Alice',async()=>{entered();await gate;return 123;});
  await acquired;
  let ran=false;
  const same=await withEconomyTabLock(fake,'wss://example.test/game','ALICE',async()=>{ran=true;return 0;});
  assert(!same.ok && same.error==='busy' && !ran,'second tab cannot execute');
  const other=await withEconomyTabLock(fake,'wss://example.test/game','bob',async()=>42);
  assert(other.ok && other.value===42,'different account can proceed');
  const otherServer=await withEconomyTabLock(fake,'wss://other.test/game','alice',async()=>42);
  assert(otherServer.ok,'different server can proceed');
  release();const done=await first;assert(done.ok && done.value===123,'lock held through async work');
  const after=await withEconomyTabLock(fake,'wss://example.test/game','alice',async()=>10);assert(after.ok,'release on completion');
  const failure=await withEconomyTabLock(fake,'wss://example.test/game','alice',async()=>{throw Error('storage failed');});
  assert(!failure.ok && failure.error==='work_error','work error');
  assert((await withEconomyTabLock(fake,'wss://example.test/game','alice',async()=>true)).ok,'release on exception');
  // Lock loss does not clear the journal: next tab must detect pending work.
  const entries=new Map<string,string>();
  const storage={getItem:(k:string)=>entries.get(k)??null,setItem:(k:string,v:string)=>{entries.set(k,v);},removeItem:(k:string)=>{entries.delete(k);}};
  const journal=new EconomyJournal(storage,'wss://example.test/game','alice');
  const request={requestId:'tab-lock-test-request-001',revision:1,action:'buy_business',payload:{id:'kiosk:0'}};
  const leftPending=await withEconomyTabLock(fake,'wss://example.test/game','alice',async()=>{assert(journal.write(request),'persist before sending');throw Error('simulated interruption');});
  assert(!leftPending.ok && leftPending.error==='work_error','interruption');
  const next=await withEconomyTabLock(fake,'wss://example.test/game','alice',async()=>journal.read());
  assert(next.ok && next.value.ok && next.value.request?.requestId===request.requestId,'next tab must recover, not assume completion');
  const missing=await withEconomyTabLock(null,'wss://example.test/game','alice',async()=>true);
  assert(!missing.ok && missing.error==='unsupported','unsupported fails closed');
  const bad=await withEconomyTabLock(fake,'wss://user:secret@example.test/','alice',async()=>true);
  assert(!bad.ok && bad.error==='invalid_identity','invalid identity fails closed');
  const broken={request:async()=>{throw Error('platform error');}} as unknown as Pick<LockManager,'request'>;
  const error=await withEconomyTabLock(broken,'wss://example.test/game','alice',async()=>true);
  assert(!error.ok && error.error==='lock_error','platform error fails closed');
  console.log('✓ лабораторная блокировка вкладок: эксклюзивность, аккаунты, отказ и освобождение');
})().catch(e=>{console.error(e);process.exitCode=1;});
