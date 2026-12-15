import './domstub';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { strict as assert } from 'node:assert';
import { GamePanel } from '../src/ui/Panels';
import { Game } from '../src/game/game';
import { generateLayout } from '../src/game/worldgen';
import { newState, loadState } from '../src/game/state';
import { ITEMS, KIOSK_TYPES } from '../src/game/data';
import { KIOSK_SUPPLY_UNIT_COST } from '../src/game/kioskStockSolo';
import { MemoryStorage } from './memory-storage';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const text = (n: any): string => typeof n === 'string' || typeof n === 'number' ? String(n) : !n ? '' : Array.isArray(n) ? n.map(text).join(' ') : text(n.children ?? n.props?.children);
(async () => {
  const state: any = { money: 100000, kiosks: [] }; let bought = -1;
  const g: any = { online: false, L: { kiosks: [{ id: 0, type: 0 }, { id: 1, type: 0 }] }, getState: () => state,
    buyKiosk: (id:number) => { bought = id; }, kioskOwner: () => ({ kind: 'state', label: 'государство' }) };
  const panel: any = { type: 'kiosk', id: 1 };
  let view!: TestRenderer.ReactTestRenderer;
  await act(async () => { view = TestRenderer.create(<GamePanel g={g} panel={panel} close={() => {}} />); });
  assert.match(text(view.toJSON()), /\/buybiz 2/);
  assert.match(text(view.toJSON()), /\$70\s*\/час/);
  const buy=view.root.findAllByType('button').find(x=>text(x.props.children).includes('Купить ларёк'));
  assert(buy, 'solo kiosk has a purchase button');
  await act(async () => buy.props.onClick()); assert.equal(bought,1, 'button buys the kiosk being viewed');
  g.online = true; await act(async () => view.update(<GamePanel g={g} panel={panel} close={() => {}} />));
  assert.match(text(view.toJSON()), /Онлайн-покупка временно недоступна/);
  assert.doesNotMatch(text(view.toJSON()), /\/buybiz/);
  assert(!view.root.findAllByType('button').some(x=>text(x.props.children).includes('Купить ларёк')), 'unsafe online purchase stays disabled');
  await act(async () => view.unmount());

  // Real solo Game methods behind the React panels: order -> dispatcher ->
  // arrive at the road target -> buy stock -> register revenue.
  (globalThis as any).localStorage=new MemoryStorage();
  const layout=generateLayout(), spot=layout.kiosks.find(k=>Math.hypot(k.x-1220,k.z-480)>100)!;
  const real=Object.create(Game.prototype) as any, state2=newState('m',layout.playerSpawn);
  state2.money=100_000;state2.trucker=true;state2.kiosks=[{id:spot.id,last:Date.now(),acc:0,incomeVersion:2}];
  Object.assign(real,{state:state2,L:layout,online:false,onlineRequired:false,offlineWalk:false,economyLabPaused:false,bankSync:false,
    disposed:false,initializing:false,interior:null,inVeh:null,passenger:false,vehicles:[],job:null,
    playerWorldPos:()=>({x:0,z:0,a:0}),toast:()=>{},sound:{coin(){},error(){}},closePanel(){},
    addVehicle(v:any){this.vehicles.push(v);},removeVehicle(v:any){this.vehicles=this.vehicles.filter((x:any)=>x!==v);v.dispose();}});
  assert(real.save());
  const kioskPanel:any={type:'kiosk',id:spot.id};
  await act(async()=>{view=TestRenderer.create(<GamePanel g={real} panel={kioskPanel} close={()=>{}}/>);});
  assert.match(text(view.toJSON()),/Склад:\s*0\s*\/\s*1000/);
  let input=view.root.findByProps({'aria-label':'Количество для закупки'});
  await act(async()=>input.props.onChange({target:{value:'1001'}}));
  let orderBtn=view.root.findAllByType('button').find(x=>text(x.props.children).startsWith('Заказать'))!;
  assert(orderBtn.props.disabled,'cannot order more than capacity');
  input=view.root.findByProps({'aria-label':'Количество для закупки'});
  await act(async()=>input.props.onChange({target:{value:'100'}}));
  orderBtn=view.root.findAllByType('button').find(x=>text(x.props.children).startsWith('Заказать'))!;
  assert(!orderBtn.props.disabled);await act(async()=>orderBtn.props.onClick());
  assert.match(text(view.toJSON()),/Ожидает доставки:\s*100/);
  assert.equal(loadState()!.money,99_000);assert.equal(loadState()!.kiosks[0].soloLogistics?.pending?.qty,100);
  await act(async()=>view.update(<GamePanel g={real} panel={{type:'trucker'}} close={()=>{}}/>));
  const businessRow=view.root.findAll(n=>n.type==='div' && n.props.className==='lg-row wrap' && text(n.props.children).includes('Товары для бизнеса · 100 шт.'))
    .find(n=>n.findAllByType('button').some(x=>text(x.props.children)==='Взять'));
  assert(businessRow,'the dispatcher shows the paid warehouse order');
  const take=businessRow.findAllByType('button').find(x=>text(x.props.children)==='Взять')!;
  await act(async()=>take.props.onClick());assert.equal(real.job.order.soloSupply.kiosk,spot.id);
  const job=real.job,truck=job.truck;real.inVeh=truck;truck.x=job.drop.x;truck.z=job.drop.z;truck.speed=0;
  real.updateTruckJob();assert.equal(real.job.stage,'return');assert.equal(loadState()!.kiosks[0].soloLogistics?.stock,100);
  await act(async()=>view.update(<GamePanel g={real} panel={kioskPanel} close={()=>{}}/>));
  assert.match(text(view.toJSON()),/Склад:\s*100\s*\/\s*1000/);
  const product=KIOSK_TYPES[spot.type].items[0], price=KIOSK_SUPPLY_UNIT_COST+ITEMS[product].price;
  const row=view.root.findAll(n=>n.type==='div' && n.props.className==='lg-row' && text(n.props.children).includes(ITEMS[product].name))
    .find(n=>n.findAllByType('button').some(x=>text(x.props.children)===`$${price}`));
  assert(row);const buyItem=row.findAllByType('button').find(x=>text(x.props.children)===`$${price}`)!;
  const beforeMoney=real.state.money;await act(async()=>buyItem.props.onClick());
  assert.equal(real.state.money,beforeMoney-price);assert.equal(loadState()!.kiosks[0].acc,price);
  assert.equal(loadState()!.kiosks[0].soloLogistics?.stock,99);
  assert.match(text(view.toJSON()),/Склад:\s*99\s*\/\s*1000/);
  real.online=true;await act(async()=>view.update(<GamePanel g={real} panel={kioskPanel} close={()=>{}}/>));
  assert.doesNotMatch(text(view.toJSON()),/Склад:\s*99/);assert.match(text(view.toJSON()),/онлайн-склад/);
  await act(async()=>view.unmount());truck.dispose();
  console.log('✓ ларёк UI: ID, отсутствие небезопасной онлайн-покупки, соло-склад и реальный заказ фуры');
})().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
