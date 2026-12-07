'use strict';
// Bounded local stress/regression test, not a production concurrency benchmark.
const assert=require('node:assert/strict');
const Database=require('better-sqlite3');
const {createOfflineVehicles,MAX_OWNERS,MAX_VISIBLE}=require('../server/offline-vehicles.cjs');
const {MAX_CACHED_VEHICLES,MAX_PARKED_VEHICLES}=require('../server/parked-vehicles-lab.cjs');
const {performance}=require('node:perf_hooks');
const db=new Database(':memory:');
db.exec('CREATE TABLE players(id INTEGER PRIMARY KEY,name TEXT NOT NULL,updated_at INTEGER NOT NULL); CREATE TABLE accounts(login_key TEXT PRIMARY KEY,display_name TEXT NOT NULL,revision INTEGER,state_json TEXT)');
const p=db.prepare('INSERT INTO players VALUES(?,?,?)'),a=db.prepare('INSERT INTO accounts VALUES(?,?,?,?)');
const fill=db.transaction(()=>{
 for(let i=1;i<=MAX_OWNERS;i++){
  const name='Owner'+i, vehicles=[];
  for(let j=0;j<MAX_CACHED_VEHICLES;j++)vehicles.push({uid:`v${j}`,type:'lada',color:'#aabbcc',pos:{x:(i%20)*3,z:j*2,a:0,y:0},trunk:{secret:999},tuning:{plate:''}});
  p.run(i,name,i);a.run(name.toLowerCase(),name,1,JSON.stringify({vehicles,lastCar:'v31'}));
 }
});
fill();const cache=createOfflineVehicles(db);cache.load();const times=[];
for(let n=0;n<30;n++){
 const x=(n%10)*4,z=(n%6)*8,active=new Set([1,2,3]);const start=performance.now();
 const groups=cache.nearby(x,z,active);times.push(performance.now()-start);
 assert(groups.length<=MAX_VISIBLE);assert.equal(groups.reduce((s,g)=>s+g.vehicles.length,0),MAX_VISIBLE);
 assert(groups.every(g=>!active.has(g.owner)&&g.vehicles.length<=MAX_PARKED_VEHICLES));
 assert(!JSON.stringify(groups).includes('secret'));
 for(const g of groups) assert.deepEqual(g.plates.map(v=>v[0]),g.vehicles.map(v=>v[0]));
}
times.sort((a,b)=>a-b);
console.log(`✓ нагрузочный сценарий кэша: ${MAX_OWNERS} владельцев × ${MAX_CACHED_VEHICLES} машин, 30 последовательных выборок; медиана ${times[15].toFixed(1)} мс (локально, не production)`);
db.close();
