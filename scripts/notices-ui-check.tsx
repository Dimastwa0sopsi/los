import './domstub';
import React from 'react';
import TestRenderer,{act} from 'react-test-renderer';
import {strict as assert} from 'node:assert';
import {NoticePanel} from '../src/ui/NoticePanel';
import {NetClient} from '../src/game/net';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const callbacks=new Map<number,()=>void>();let timerId=0;
Object.assign(window,{setInterval:()=>++timerId,clearInterval(){},setTimeout:(f:()=>void)=>{callbacks.set(++timerId,f);return timerId;},clearTimeout:(id:number)=>callbacks.delete(id)});
class Store {data=new Map<string,string>();getItem(k:string){return this.data.get(k)??null;}setItem(k:string,v:string){this.data.set(k,v);}}
(globalThis as any).localStorage=new Store();
const textOf=(v:TestRenderer.ReactTestRenderer)=>JSON.stringify(v.toJSON());
(async()=>{
 const offline:any={online:false,getState:()=>({nick:'Алиса'})};let view!:TestRenderer.ReactTestRenderer;
 await act(async()=>{view=TestRenderer.create(<NoticePanel g={offline} board="b:15" close={()=>{}}/>);});
 await act(async()=>view.root.findByType('textarea').props.onChange({target:{value:'Привет соседям'}}));
 await act(async()=>view.root.findAllByType('button').find(b=>b.children.includes('Разместить'))!.props.onClick());
 assert(textOf(view).includes('Привет соседям'));assert(textOf(view).includes('Объявление опубликовано'));
 await act(async()=>view.root.findByType('textarea').props.onChange({target:{value:'Ещё запись'}}));
 await act(async()=>view.root.findAllByType('button').find(b=>b.children.includes('Разместить'))!.props.onClick());
 assert(textOf(view).includes('через час'));await act(async()=>view.unmount());
 let refreshes=0,posts=0,closed=false;
 const net:any={sessionReady:true,noticesSupported:true,noticeBoard:'',noticePosts:[],noticeResult:null,onNotices:null,
  openNotices(b:string){this.noticeBoard=b;},refreshNotices(){refreshes++;},postNotice(){this.noticeResult=null;posts++;return true;},closeNotices(){closed=true;}};
 const online:any={online:true,net};await act(async()=>{view=TestRenderer.create(<NoticePanel g={online} board="b:20" close={()=>{}}/>);});
 await act(async()=>view.root.findByType('textarea').props.onChange({target:{value:'Всем добрый день'}}));
 await act(async()=>view.root.findAllByType('button').find(b=>b.children.includes('Разместить'))!.props.onClick());
 assert.equal(posts,1);assert(textOf(view).includes('Отправляем'));
 const timeout=[...callbacks.values()][0];assert(timeout);await act(async()=>timeout());
 assert(textOf(view).includes('Ответ сервера не получен'));assert.equal(refreshes,1);
 await act(async()=>view.root.findAllByType('button').find(b=>b.children.includes('Разместить'))!.props.onClick());
 await act(async()=>{net.noticeResult={board:'b:20',ok:true};net.onNotices();});
 assert(textOf(view).includes('Объявление опубликовано'));await act(async()=>view.unmount());assert(closed);
 // The real networking client keeps the selected board and requests it again
 // when a connection is reauthenticated.
 (globalThis as any).WebSocket={OPEN:1};
 const storage:any=(globalThis as any).localStorage;storage.length=0;storage.key=()=>null;storage.removeItem=()=>{};
 const c:any=new NetClient('Tester','m','wss://notice.test',{mode:'login',password:'password-123'}),sent:any[]=[];
 c.ws={readyState:1,send:(s:string)=>sent.push(JSON.parse(s)),close(){}};c.status='online';c.handshake=true;
 const login={type:'login_success',caps:{accounts:1,notices:1,noticeIds:1},accountRevision:0,accountState:null,player:{id:1}};
 c.handle(JSON.stringify(login));c.openNotices('b:20');assert(sent.some(m=>m.type==='notice_list'&&m.board==='b:20'));
 c.handle(JSON.stringify({type:'notice_list',board:'b:21',notices:[{id:1,who:'Б',text:'wrong',until:Date.now()+1e5}]}));assert.deepEqual(c.noticePosts,[]);
 // A timed-out request may succeed late. It must not acknowledge a newer
 // attempt, nor one made after closing and reopening the same board.
 assert(c.postNotice('Первое'));const first=sent.at(-1).requestId;assert(c.postNotice('Второе'));const second=sent.at(-1).requestId;assert.notEqual(first,second);
 c.handle(JSON.stringify({type:'notice_result',board:'b:20',requestId:first,ok:true}));assert.equal(c.noticeResult,null);
 c.handle(JSON.stringify({type:'notice_result',board:'b:20',requestId:second,ok:false,error:'cooldown'}));assert.equal(c.noticeResult.error,'cooldown');
 c.openNotices('b:20');assert(c.postNotice('Третье'));const third=sent.at(-1).requestId;c.closeNotices('b:20');c.openNotices('b:20');assert(c.postNotice('Четвёртое'));const fourth=sent.at(-1).requestId;
 c.handle(JSON.stringify({type:'notice_result',board:'b:20',requestId:third,ok:true}));assert.equal(c.noticeResult,null);
 c.handle(JSON.stringify({type:'notice_result',board:'b:20',requestId:fourth,ok:true}));assert(c.noticeResult.ok);
 sent.length=0;c.authenticated=false;c.handle(JSON.stringify(login));assert(sent.some(m=>m.type==='notice_list'&&m.board==='b:20'));
 // Existing servers that do not advertise IDs still accept the old protocol.
 c.handle(JSON.stringify({...login,caps:{accounts:1,notices:1}}));assert(c.postNotice('На старом сервере'));c.handle(JSON.stringify({type:'notice_result',board:'b:20',ok:true}));assert(c.noticeResult.ok);
 c.close();console.log('✓ доски UI/client: локальная публикация, таймаут, повтор, корреляция ответов и переподключение');
})().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1);});
