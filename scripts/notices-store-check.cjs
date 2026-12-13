'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Database=require('better-sqlite3');
const {createNoticeStore,NOTICE_TTL,NOTICE_COOLDOWN,MAX_BOARD_POSTS}=require('../server/notices.cjs');
const {checkText}=require('../server/moderation.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'los-notices-')),file=path.join(dir,'notices.db');
let time=1_000_000, db=new Database(file), store=createNoticeStore(db,{checkText,now:()=>time});
try {
 assert.equal(store.post(1,'Alice','bad','Привет соседям').error,'invalid');
 assert.equal(store.post(1,'Alice','b:10','https://example.com').ok,false);
 const first=store.post(1,'Alice','b:10','  Привет   соседям  '); assert(first.ok); assert.equal(first.until,time+NOTICE_TTL);
 assert.equal(store.list('b:10')[0].text,'Привет соседям'); assert.deepEqual(store.list('b:11'),[]);
 assert.equal(store.post(1,'Alice','b:11','Другой дом').error,'cooldown');
 assert(store.post(2,'Bob','b:10:s:1','Привет покупателям').ok);assert.equal(store.list('b:10:s:1').length,1);
 db.close();db=new Database(file);store=createNoticeStore(db,{checkText,now:()=>time});
 assert.equal(store.list('b:10').length,1,'posts survive restart');
 assert.equal(store.post(1,'Alice','b:10','Ещё запись').error,'cooldown','cooldown survives restart');
 time+=NOTICE_TTL;assert.deepEqual(store.list('b:10'),[],'expiry is exactly ten minutes');
 time+=NOTICE_COOLDOWN-NOTICE_TTL;assert(store.post(1,'Alice','b:11','Новая запись').ok,'cooldown ends after one hour');
 for(let i=3;i<3+MAX_BOARD_POSTS;i++)assert(store.post(i,'Reader'+i,'b:100','Отличный день').ok);
 assert.equal(store.post(100,'Reader100','b:100','Ещё объявление').error,'full');
 assert.equal(store.list('b:100').length,MAX_BOARD_POSTS);
 console.log('✓ notice store: moderation, per-building isolation, ten-minute expiry, one-hour account cooldown, restart and capacity');
} finally {db.close();fs.rmSync(dir,{recursive:true,force:true});}
