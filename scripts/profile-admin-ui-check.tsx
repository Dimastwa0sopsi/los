import './domstub';
import React from 'react';
import TestRenderer,{act} from 'react-test-renderer';
import {strict as assert} from 'node:assert';
import {NicknamePanel} from '../src/ui/NicknamePanel';
import {GameAdminPanel} from '../src/ui/GameAdminPanel';
import {Tablet} from '../src/ui/Tablet';
import {newState} from '../src/game/state';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
Object.assign(window,{confirm:()=>true,setInterval:()=>1,clearInterval(){}});
const label=(n:any):string=>typeof n==='string'||typeof n==='number'?String(n):Array.isArray(n)?n.map(label).join(' '):n?.children?label(n.children):'';
(async()=>{
 let view!:TestRenderer.ReactTestRenderer;const nicknameCalls:any[]=[];
 const net:any={nick:'OriginalLogin',nicknameSupported:true,gameAdmin:false,sessionReady:true,
  nicknameAction:async(action:string,data:any)=>{nicknameCalls.push({action,data});return action==='get'?{ok:true,nickname:'UpdatedName'}:{ok:true,nickname:data.nickname};}};
 const g:any={online:true,net};
 await act(async()=>{view=TestRenderer.create(<NicknamePanel g={g}/>);});
 const field=(name:string)=>view.root.findByProps({'aria-label':name});
 const button=(text:string)=>{const b=view.root.findAllByType('button').find(b=>label(b.children).includes(text));assert(b,'missing '+text);return b;};
 assert(label(view.toJSON()).includes('OriginalLogin'));
 await act(async()=>field('Новый ник').props.onChange({target:{value:'UpdatedName'}}));
 await act(async()=>field('Текущий пароль для смены ника').props.onChange({target:{value:'password-12345'}}));
 await act(async()=>{await button('Сменить ник').props.onClick();});
 assert.deepEqual(nicknameCalls[0],{action:'change',data:{nickname:'UpdatedName',password:'password-12345'}});
 assert.equal(field('Текущий пароль для смены ника').props.value,'');assert.equal(net.nick,'OriginalLogin');
 await act(async()=>{await button('Обновить ник').props.onClick();});assert.equal(nicknameCalls[1].action,'get');
 assert(label(view.toJSON()).includes('Ник: UpdatedName'));await act(async()=>view.unmount());
 net.nicknameSupported=false;await act(async()=>{view=TestRenderer.create(<NicknamePanel g={g}/>);});assert(label(view.toJSON()).includes('обновлённый игровой сервер'));await act(async()=>view.unmount());
 console.log('✓ nickname UI: original login remains visible, password cleared and current name refreshes');

 const players=[{id:1,name:'Kitty',money:20000,online:true,banned:false,muted:false},{id:2,name:'Player',money:100,online:true,banned:false,muted:false}];
 const items=[{id:'bread',name:'Хлеб',icon:'🍞'}],actions:any[]=[],watch:number[]=[];let pending:any[]=[];
 Object.assign(net,{nick:'Kitty_Kittys',id:1,gameAdmin:true,sessionReady:true,players:new Map(),
  gameAdminState:async()=>({ok:true,players,items}),gameAdminUnresolved:()=>({ok:true,requests:pending}),
  gameAdminAction:async(data:any)=>{actions.push(data);if(data.action==='money_give'&&data.amount===99){pending=[{requestId:'lost-operation-test-001',...data}];return {ok:false,error:'unknown'};}return {ok:true,message:'Готово'};},
  recoverGameAdmin:async(id:string)=>{assert.equal(id,'lost-operation-test-001');pending=[];return {ok:true,replay:true,message:'Готово'};}});
 const gs=newState('f',{x:0,z:0,a:0});
 Object.assign(g,{bankBusy:false,getState:()=>gs,destination:{x:55,z:77},startSpectate:async(id:number)=>{watch.push(id);return true;},toast(){},sound:{click(){}},
  hasApp:()=>false,dailyList:()=>[],achList:()=>[],locationName:()=>'',taxi:null});
 await act(async()=>{view=TestRenderer.create(<GameAdminPanel g={g}/>);});
 const click=async(text:string)=>{await act(async()=>{await button(text).props.onClick();});};
 await click('К своей метке на карте');assert.deepEqual(actions.at(-1),{action:'tp',playerId:1,x:55,z:77});
 await act(async()=>field('Игрок').props.onChange({target:{value:'2'}}));
 await click('Наблюдать');assert.deepEqual(watch,[2]);assert(label(view.toJSON()).includes('полная скрытность не гарантируется'));
 await click('Лечить');assert.deepEqual(actions.at(-1),{action:'player_heal',playerId:2});
 await act(async()=>field('Сумма наличных').props.onChange({target:{value:'-5'}}));const before=actions.length;
 await click('Добавить');assert.equal(actions.length,before,'invalid amount is not submitted');
 await act(async()=>field('Сумма наличных').props.onChange({target:{value:'99'}}));await click('Добавить');
 assert.deepEqual(actions.at(-1),{action:'money_give',playerId:2,mode:'add',amount:99});
 assert(label(view.toJSON()).includes('Ответ потерян'));assert(button('Восстановить ответ'));
 assert(button('Добавить').props.disabled,'new actions are blocked until recovery');
 await click('Восстановить ответ');assert.equal(pending.length,0);assert(label(view.toJSON()).includes('восстановлено'));
 await act(async()=>view.unmount());
 // The tablet hides the app for non-admins even if their displayed nickname is Kitty.
 net.gameAdmin=false;gs.nick='Kitty_Kittys';
 await act(async()=>{view=TestRenderer.create(<Tablet g={g} close={()=>{}}/>);});assert(!label(view.toJSON()).includes('Админка'));await act(async()=>view.unmount());
 net.gameAdmin=true;await act(async()=>{view=TestRenderer.create(<Tablet g={g} close={()=>{}}/>);});assert(label(view.toJSON()).includes('Админка'));
 await act(async()=>{await button('Админка').props.onClick();});assert(label(view.toJSON()).includes('Администрирование'));await act(async()=>view.unmount());
 console.log('✓ admin UI: capability-gated tablet, waypoint, watch, treatment, validation and lost-response recovery');
})().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1);});
