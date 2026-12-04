'use strict';
const assert=require('node:assert/strict'),Database=require('better-sqlite3');
const {createPoliceArchivedCaptureLab}=require('../server/police-archived-capture-lab.cjs');
const db=new Database(':memory:');try{
 db.exec('CREATE TABLE archives(version TEXT PRIMARY KEY);CREATE TABLE captures(actor TEXT);');
 const archive={save:v=>{const old=db.prepare('SELECT 1 FROM archives WHERE version=?').get(v);if(old)return {ok:true,replay:true};db.prepare('INSERT INTO archives VALUES(?)').run(v);return {ok:true,replay:false};}};
 let fail=false,broken=false;
 const inner=db.transaction(actor=>{db.prepare('INSERT INTO captures VALUES(?)').run(actor);return broken?null:fail?{ok:false,error:'not_wanted'}:{ok:true};});
 const store={read:()=>({ok:true}),arrive:()=>({ok:true}),release:()=>({ok:true}),capture:actor=>inner.immediate(actor)};
 const world={worldVersion:'version1',exportSnapshot:()=>'snapshot'};
 const capture=createPoliceArchivedCaptureLab({db,store,archive,world});
 assert.equal(capture.capture('alice',1,'p',{worldVersion:'wrong'}).error,'invalid_world');
 fail=true;assert.equal(capture.capture('alice',1,'p',{worldVersion:'version1'}).error,'not_wanted');assert.equal(db.prepare('SELECT count(*) n FROM captures').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM archives').get().n,0);
 fail=false;broken=true;assert.equal(capture.capture('alice',1,'p',{worldVersion:'version1'}).error,'capture_unavailable');assert.equal(db.prepare('SELECT count(*) n FROM captures').get().n,0);
 broken=false;assert(capture.capture('alice',1,'p',{worldVersion:'version1'}).ok);assert.equal(db.prepare('SELECT count(*) n FROM archives').get().n,1);
 fail=true;assert.equal(capture.capture('bob',1,'p',{worldVersion:'version1'}).error,'not_wanted');assert.equal(db.prepare('SELECT count(*) n FROM archives').get().n,1);assert.equal(db.prepare('SELECT count(*) n FROM captures').get().n,1);
 console.log('✓ арест и архив: общая транзакция, логический отказ и повторное использование карты');
}finally{db.close();}
