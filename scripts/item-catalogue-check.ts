// Compare the actual server catalogue (also used to build ITEM_BY_ID for the
// disabled courier lab) against the client definitions. Disposable DB only.
import {strict as assert} from 'node:assert';
import {spawn} from 'node:child_process';
import {cpSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {delimiter, join} from 'node:path';
import {ITEMS, SHOP_ITEMS} from '../src/game/data';

async function portNumber(): Promise<number> {
  const listener=createServer();
  await new Promise<void>((resolve,reject)=>listener.once('error',reject).listen(0,'127.0.0.1',resolve));
  const address=listener.address(); assert(address && typeof address==='object');
  await new Promise<void>((resolve,reject)=>listener.close(error=>error ? reject(error) : resolve()));
  return address.port;
}
async function main() {
  const directory=mkdtempSync(join(tmpdir(),'los-item-catalogue-')), port=await portNumber();
  const server=join(directory,'server'), token='local-synthetic-catalogue-token';
  cpSync(join(process.cwd(),'server'),server,{recursive:true});
  writeFileSync(join(server,'package.json'),'{"type":"commonjs"}');
  const env:NodeJS.ProcessEnv={PATH:process.env.PATH,HOME:directory,LANG:'C.UTF-8',
    NODE_PATH:[join(process.cwd(),'node_modules'),process.env.NODE_PATH].filter(Boolean).join(delimiter),
    PORT:String(port),HOST:'127.0.0.1',DB_FILE:join(directory,'disposable.db'),ADMIN_TOKEN:token,GH_TOKEN:''};
  const child=spawn(process.execPath,[join(server,'server.js')],{cwd:directory,env,stdio:['ignore','pipe','pipe']});
  let output=''; child.stdout.on('data',chunk=>{output+=chunk;}); child.stderr.on('data',chunk=>{output+=chunk;});
  const exit=new Promise<void>(resolve=>child.once('exit',()=>resolve()));
  try {
    let rows: unknown;
    const deadline=Date.now()+15_000;
    while (Date.now()<deadline) {
      if (child.exitCode!==null) throw Error(`disposable server exited: ${output.slice(-2000)}`);
      try {
        const response=await fetch(`http://127.0.0.1:${port}/admin/items`,{headers:{'X-Admin-Token':token},signal:AbortSignal.timeout(500)});
        const payload=await response.json() as {ok?:boolean;items?:unknown};
        if (response.ok && payload.ok) {rows=payload.items;break;}
      } catch { /* server is still starting */ }
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert(Array.isArray(rows),`server catalogue did not start: ${output.slice(-2000)}`);
    const server=new Map<string,{id:string;name:string;icon:string;price:number}>();
    for (const item of rows) {
      assert(item && typeof item.id==='string' && !server.has(item.id),`duplicate or invalid server item: ${item?.id}`);
      server.set(item.id,item);
    }
    const clientIds=Object.keys(ITEMS).sort(), serverIds=[...server.keys()].sort();
    assert.deepEqual(serverIds,clientIds,'server and client must contain the same item IDs');
    for (const id of clientIds) {
      const actual=server.get(id)!, expected=ITEMS[id];
      assert.deepEqual([actual.name,actual.icon,actual.price],[expected.name,expected.icon,expected.price],`catalogue mismatch: ${id}`);
      assert(Number.isSafeInteger(actual.price) && actual.price>=0,`invalid price: ${id}`);
    }
    for (const ids of Object.values(SHOP_ITEMS)) for (const id of ids) {
      assert(server.has(id) && ITEMS[id].price>0,`shop item missing or free: ${id}`);
    }
    console.log(`✓ real server /admin/items matches all ${clientIds.length} client IDs, names, icons and prices`);
    console.log('⚠ this catalogue check does not validate a delivery source or make the client economy authoritative');
  } finally {
    if (child.exitCode===null) child.kill('SIGTERM');
    await Promise.race([exit,new Promise<void>(resolve=>{const timeout=setTimeout(()=>{child.kill('SIGKILL');resolve();},5000);timeout.unref();})]);
    rmSync(directory,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
