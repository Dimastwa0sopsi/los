'use strict';
const assert=require('node:assert/strict');
const Database=require('better-sqlite3');
const {createOfflineVehicles,MAX_OWNERS,MAX_VISIBLE,RADIUS}=require('../server/offline-vehicles.cjs');
const db=new Database(':memory:');
db.exec('CREATE TABLE players(id INTEGER PRIMARY KEY, name TEXT NOT NULL, updated_at INTEGER NOT NULL); CREATE TABLE accounts(login_key TEXT PRIMARY KEY,display_name TEXT NOT NULL,revision INTEGER,state_json TEXT)');
const pi=db.prepare('INSERT INTO players VALUES(?,?,?)'),ai=db.prepare('INSERT INTO accounts VALUES(?,?,?,?)');
const car=(uid,x,z=0)=>({uid,type:'lada',color:'#aabbcc',pos:{x,z,a:0,y:1},trunk:{secret_item:17},tuning:{plate:'А123ВС 77',plateFront:true,plateBack:false}});
const put=(id,cars)=>{const name='Owner'+id;pi.run(id,name,id);ai.run(name.toLowerCase(),name,1,JSON.stringify({vehicles:cars}));};
put(1,[car('near',2),car('edge',RADIUS),car('far',RADIUS+1)]);
put(2,[car('a',2),car('b',3)]);
const cache=createOfflineVehicles(db);cache.load();
const nearby=(active=new Set())=>cache.nearby(0,0,active);
let groups=nearby();assert.deepEqual(groups.map(g=>g.owner),[1,2]);
assert(!JSON.stringify(groups).includes('secret_item'),'косметические копии не раскрывают содержимое багажника');
assert.deepEqual(groups.flatMap(g=>g.vehicles.map(v=>v[0])),['near','edge','a','b']);
assert.deepEqual(groups[0].plates[0],['near','А123ВС 77',1,0]);
assert.deepEqual(nearby(new Set([1])).map(g=>g.owner),[2]);
assert.deepEqual(cache.nearby(Infinity,0,new Set()),[]);
// A subsequent failed projection must not leak an old acknowledged snapshot.
db.prepare('UPDATE accounts SET state_json=? WHERE login_key=?').run('{bad','owner1');cache.refresh('Owner1');
assert.deepEqual(nearby().map(g=>g.owner),[2]);
db.prepare('UPDATE accounts SET state_json=? WHERE login_key=?').run(JSON.stringify({vehicles:[car('new',5)]}),'owner1');cache.refresh('Owner1');
assert.deepEqual(nearby().find(g=>g.owner===1).vehicles.map(v=>v[0]),['new']);
cache.drop('OWNER1');assert.deepEqual(nearby().map(g=>g.owner),[2]);
// Cap total visible vehicles after selecting nearest, not first owners in cache.
for(let i=3;i<=62;i++){put(i,[car('id'+i,i)]);cache.refresh('Owner'+i);}
groups=nearby();const all=groups.flatMap(g=>g.vehicles);assert.equal(all.length,MAX_VISIBLE);
assert(all.every(v=>v[3]<=48),'отдалённые машины вытеснили ближайшие');
// Cache is bounded; loading newest owners after a restart ignores older ones.
for(let i=63;i<=MAX_OWNERS+5;i++)put(i,[car('id'+i,i)]);
const restarted=createOfflineVehicles(db);restarted.load();
const aroundOld=restarted.nearby(0,0,new Set());assert(!aroundOld.some(g=>g.owner===1 || g.owner===2 || g.owner===5));
db.close();
// One large garage: cache more than the wire limit, choose per observer and
// still reserve room for other owners. The projection never exports inventory.
const d2=new Database(':memory:');
d2.exec('CREATE TABLE players(id INTEGER PRIMARY KEY, name TEXT NOT NULL, updated_at INTEGER NOT NULL); CREATE TABLE accounts(login_key TEXT PRIMARY KEY,display_name TEXT NOT NULL,revision INTEGER,state_json TEXT)');
d2.prepare('INSERT INTO players VALUES(?,?,?)').run(1,'Big',1);d2.prepare('INSERT INTO players VALUES(?,?,?)').run(2,'Other',2);
const cars=Array.from({length:40},(_,i)=>car('c'+i,i===39?1000:i));
d2.prepare('INSERT INTO accounts VALUES(?,?,?,?)').run('big','Big',1,JSON.stringify({vehicles:cars,lastCar:'c39',inventory:{private:999}}));
d2.prepare('INSERT INTO accounts VALUES(?,?,?,?)').run('other','Other',1,JSON.stringify({vehicles:[car('other',50)]}));
const large=createOfflineVehicles(d2);large.load();
const ids=(groups,owner)=>groups.find(g=>g.owner===owner)?.vehicles.map(v=>v[0]) ?? [];
let a=large.nearby(0,0,new Set());assert.equal(ids(a,1).length,12);assert.deepEqual(ids(a,1),Array.from({length:12},(_,i)=>'c'+i));
assert.deepEqual(ids(a,2),['other'],'один владелец не забирает все места в ответе');
let b=large.nearby(24,0,new Set());assert(ids(b,1).includes('c24'));assert(!ids(b,1).includes('c0'),'порядок определяется положением наблюдателя');
assert.deepEqual(ids(large.nearby(1000,0,new Set()),1),['c39'],'последний автомобиль сохранён и за пределами кэша');
assert(!JSON.stringify(a).includes('private')&&!JSON.stringify(a).includes('secret_item'));
assert(!large.nearby(0,0,new Set([1])).some(g=>g.owner===1));
d2.close();console.log('✓ серверные косметические машины: радиус, выбор для наблюдателя, приватность, лимиты и перезапуск');
