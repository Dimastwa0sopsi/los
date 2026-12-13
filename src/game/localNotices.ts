import { checkText } from './moderation';
import type { InteriorNotice } from './net';

const KEY='los.interior-notices.v1';
const TTL=10*60*1000, COOLDOWN=60*60*1000;
type Row=InteriorNotice & {board:string};
type Data={version:1;lastAt:number;posts:Row[]};
function read(storage:Storage, now:number):Data | null {
  try {
    const raw=storage.getItem(KEY);
    if (!raw) return {version:1,lastAt:0,posts:[]};
    if (raw.length>30000) return null;
    const d=JSON.parse(raw) as Data;
    if (d?.version!==1 || !Number.isSafeInteger(d.lastAt) || d.lastAt<0 || !Array.isArray(d.posts) || d.posts.length>100 ||
      !d.posts.every(p=>p && typeof p.board==='string' && /^b:\d+(?::s:\d+)?$/.test(p.board) && Number.isSafeInteger(p.id) && typeof p.who==='string' && p.who.length<=32 && typeof p.text==='string' && p.text.length<=140 && Number.isSafeInteger(p.until))) return null;
    return {...d,posts:d.posts.filter(p=>p.until>now)};
  } catch {return null;}
}
export function localNoticeList(storage:Storage, board:string, now=Date.now()):InteriorNotice[] {
  return read(storage,now)?.posts.filter(p=>p.board===board).map(({id,who,text,until})=>({id,who,text,until})).reverse() ?? [];
}
export function postLocalNotice(storage:Storage,board:string,who:string,text:string,now=Date.now()):{ok:boolean;error?:string} {
  if (!/^b:\d+(?::s:\d+)?$/.test(board) || !Number.isSafeInteger(now) || now<=0) return {ok:false,error:'invalid'};
  const d=read(storage,now); if (!d) return {ok:false,error:'storage'};
  if (d.lastAt && now<d.lastAt+COOLDOWN) return {ok:false,error:'cooldown'};
  const checked=checkText(text,'news'); if (!checked.ok) return {ok:false,error:checked.error};
  if (d.posts.filter(p=>p.board===board).length>=12 || d.posts.length>=100) return {ok:false,error:'full'};
  d.posts.push({id:now,board,who:who.slice(0,32)||'Вы',text:checked.clean,until:now+TTL}); d.lastAt=now;
  try {const json=JSON.stringify(d);storage.setItem(KEY,json);if(storage.getItem(KEY)!==json) return {ok:false,error:'storage'};return {ok:true};}
  catch {return {ok:false,error:'storage'};}
}
