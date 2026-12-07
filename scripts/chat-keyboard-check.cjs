'use strict';
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const dom=new JSDOM('<!doctype html><html><body><div id="game"></div><div id="chat"></div></body></html>',{url:'https://example.test/'});
global.window=dom.window;global.document=dom.window.document;Object.defineProperty(global,'navigator',{value:dom.window.navigator,configurable:true});global.HTMLElement=dom.window.HTMLElement;global.IS_REACT_ACT_ENVIRONMENT=true;
dom.window.HTMLElement.prototype.scrollTo=function(){};
const React=require('react'),{act}=React,{createRoot}=require('react-dom/client');
const {ChatBox,Game,Input}=require('../.check/chat-keyboard-components.cjs');
const g=Object.create(Game.prototype),input=new Input(document.getElementById('game'));let submitted=[];
Object.assign(g,{input,intro:false,onlineExitPending:false,onlineRequired:false,panel:null,camMode:false,soloDetained:()=>false,chatLog:()=>[],chatSubmit:t=>submitted.push(t)});
input.onKey=(code,event)=>g.globalKey(code,event);
const root=createRoot(document.getElementById('chat'));
const key=(target,type,key,code,repeat=false)=>{const ev=new dom.window.KeyboardEvent(type,{key,code,repeat,bubbles:true,cancelable:true});act(()=>target.dispatchEvent(ev));return ev;};
const field=()=>document.querySelector('.chat-in input');
(async()=>{try{
 act(()=>root.render(React.createElement(ChatBox,{g,mobile:false,online:false})));
 assert.equal(field(),null);
 const open=key(document.body,'keydown','е','KeyT');assert(open.defaultPrevented,'символ открытия отменяется до фокусировки');assert(field());assert.equal(document.activeElement,field());assert.equal(field().value,'');assert.equal(input.enabled,false);
 assert(key(field(),'keydown','е','KeyT',true).defaultPrevented,'удержание клавиши не печатает повтор');
 key(field(),'keyup','е','KeyT');
 assert(!key(field(),'keydown','е','KeyT').defaultPrevented,'после отпускания букву можно печатать');
 assert(!key(field(),'keydown','t','KeyT',true).defaultPrevented,'повтор обычного набора после отпускания разрешён');
 // jsdom has no native typing default action; simulate it only after an
 // unprevented keydown and verify React receives/sends the exact character.
 act(()=>{const node=field();Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(node,'е');node.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});
 assert.equal(field().value,'е');key(field(),'keydown','Enter','Enter');assert.deepEqual(submitted,['е']);assert.equal(field(),null);assert(input.enabled);
 // Other opening paths (touch/phone) do not suppress the first letter.
 act(()=>g.chatFocus());assert(field());assert(!key(field(),'keydown','t','KeyT').defaultPrevented);key(field(),'keyup','t','KeyT');
 // Refocusing after blur must cancel its delayed close.
 act(()=>field().blur());act(()=>field().focus());await act(async()=>{await new Promise(resolve=>setTimeout(resolve,160));});assert(field(),'повторный фокус отменяет старое закрытие');
 key(field(),'keydown','Escape','Escape');
 // Opening a panel or losing focus must discard pending look/zoom/click and dragging.
 input.lookDX=15;input.lookDY=-5;input.zoomDelta=3;input.mouseClicked=true;
 document.getElementById('game').dispatchEvent(new dom.window.MouseEvent('mousedown',{bubbles:true,button:0,clientX:10}));
 input.releaseAll();assert.equal(input.lookDX,0);assert.equal(input.lookDY,0);assert.equal(input.zoomDelta,0);assert.equal(input.mouseClicked,false);
 window.dispatchEvent(new dom.window.MouseEvent('mousemove',{bubbles:true,clientX:40}));assert.equal(input.lookDX,0,'старое перетаскивание не возобновляется после сброса');
 // No focus callback means the browser event is not consumed.
 g.chatFocus=null;assert(!key(document.body,'keydown','t','KeyT').defaultPrevented);
 assert.deepEqual(submitted,['е']);
 console.log('✓ чат: клавиша открытия не вводится, удержание, русский/английский ввод и открытие кнопкой');
}finally{act(()=>root.unmount());input.dispose();dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
