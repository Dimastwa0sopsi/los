import './domstub';
import React from 'react';
import TestRenderer,{act} from 'react-test-renderer';
import {strict as assert} from 'node:assert';
import {BankPanel} from '../src/ui/BankPanel';
import {Tablet} from '../src/ui/Tablet';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
Object.assign(window,{setInterval:()=>1,clearInterval(){}});
(async()=>{
 let balance=500,cash=1000;const requests:any[]=[];
 const g:any={online:true,bankBusy:false,net:{sessionReady:true,bankSupported:true,canUseBank:true,bankView:{balance,history:[]},requestBank(){}},getState:()=>({money:cash,kiosks:[]}),bankBalance:()=>balance,
  bankOperation:async(action:string,amount:number,recipient?:string)=>{requests.push({action,amount,recipient});if(action==='deposit'){balance+=amount;cash-=amount;}if(action==='withdraw'){balance-=amount;cash+=amount;}if(action==='transfer')balance-=amount;return {ok:true};}};
 let view!:TestRenderer.ReactTestRenderer;await act(async()=>{view=TestRenderer.create(<BankPanel g={g}/>);});
 const field=(name:string)=>view.root.findAllByType('input').find(i=>i.props['aria-label']===name)!;
 const tab=(s:string)=>view.root.findAllByProps({role:'tab'}).find(x=>x.children.join('').includes(s))!;
 const submit=async()=>{await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));};
 await act(async()=>field('Сумма').props.onChange({target:{value:'0'}}));await submit();assert.equal(requests.length,0);
 await act(async()=>field('Сумма').props.onChange({target:{value:'200'}}));await submit();assert.deepEqual(requests[0],{action:'deposit',amount:200,recipient:undefined});assert.equal(balance,700);assert.equal(cash,800);
 await act(async()=>tab('Снять').props.onClick());await act(async()=>field('Сумма').props.onChange({target:{value:'100'}}));await submit();assert.equal(requests[1].action,'withdraw');assert.equal(balance,600);assert.equal(cash,900);
 await act(async()=>tab('Перевести').props.onClick());await act(async()=>field('Ник получателя').props.onChange({target:{value:' Bob '}}));await act(async()=>field('Сумма').props.onChange({target:{value:'50'}}));await submit();
 assert.deepEqual(requests[2],{action:'transfer',amount:50,recipient:'Bob'});assert.equal(balance,550);
 assert(JSON.stringify(view.toJSON()).includes('Перевод отправлен'));await act(async()=>view.unmount());
 // A user can close the bank, but must not navigate to another tablet app
 // that could mutate the frozen account while its response is pending.
 const toasts:string[]=[];g.bankBusy=true;g.toast=(s:string)=>toasts.push(s);g.sound={click(){}};
 g.getState=()=>({money:cash,kiosks:[],gameTime:720,nick:'Тест'});
 await act(async()=>{view=TestRenderer.create(<Tablet g={g} close={()=>{}} initial="bank"/>);});
 const home=view.root.findAllByProps({'aria-label':'Домой'});assert(home.length>=1);
 await act(async()=>home[0].props.onClick());
 assert(JSON.stringify(view.toJSON()).includes('ЛОС-БАНК'));assert(toasts.some(s=>s.includes('Дождитесь')));
 await act(async()=>view.unmount());
 console.log('✓ bank UI: validation, deposit, withdrawal, transfer, feedback and frozen tablet navigation');
})().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1);});
