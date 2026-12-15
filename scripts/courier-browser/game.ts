// Browser integration fixture using the full Game, actual interiors, input and
// renderer. Steps are deterministic; the player is teleported between venues
// to keep the regression fast. It does not emulate road travel or a phone.
import {Game} from '../../src/game/game';
import {defaultSettings} from '../../src/game/config';
import {loadState} from '../../src/game/state';

const status=document.querySelector<HTMLElement>('#status')!;
const messages:string[]=[];
let latestHud:{cutscene?:boolean}|null=null;
const game=new Game(document.querySelector<HTMLElement>('#game')!, {
  ...defaultSettings(),quality:'low',control:'pc',drawDistance:180,
  autoQuality:false,renderScale:1,shadows:false,effects:false,peds:0,traffic:0,muted:true,
},{onProgress:(_p,label)=>{status.textContent=label;},onHud:h=>{latestHud=h;},onPanel:()=>{},onToast:text=>messages.push(text),
  onIntroEnd:()=>{},onError:e=>console.error('game error',e),onReady:()=>{}});
const g=game as any;
await game.init({newGame:true,gender:'f'});
cancelAnimationFrame(g.raf);game.state.customized=true;game.skipIntro();
status.style.display='none';
const step=(n=1)=>{for(let i=0;i<n;i++){g.update(.05);game.input.endFrame();}};
const at=(act:{x:number;z:number;y?:number})=>{
  const p={x:act.x,z:act.z};g.activeCol.pushCircle(p,.33,act.y??0,1.7,.45);
  game.px=p.x;game.pz=p.z;game.py=act.y??0;game.pvy=0;g.updatePrompt();
};
const render=()=>{const cut=g.courierScene;game.renderer.render(cut?.scene??game.scene,cut?.camera??game.camera);};
(window as any).courierGameFixture={
  interview(){
    const office=game.L.buildings.find(b=>b.kind==='office'&&b.enter)!;game.enterBuilding(office,true);
    at(g.interior.acts.find((a:any)=>a.action==='courierhr'));
    const prompt=g.findPrompt();if(!prompt?.text.includes('курьерская служба'))throw Error('office prompt: '+prompt?.text);
    prompt.act();const hired=game.hireCourier('yandostavka',[1,0,2]);game.closePanel();
    game.installApp('courier');const accepted=game.takeCourierOrder();
    return {hired,accepted,bag:!!game.player.root.getObjectByName('courier-bag'),order:game.state.courier?.orders[0]};
  },
  pickup(){
    const o=game.state.courier!.orders[0],shop=game.L.buildings[o.from];game.enterBuilding(shop,true);
    const a=g.interior.acts.find((a:any)=>a.action==='counter'&&g.interior.npcs.some((n:any)=>n.role==='cashier'&&Math.hypot(n.x-a.x,n.z-a.z)<2.5));
    at(a);const prompt=g.findPrompt();if(!prompt?.text.includes('забрать заказ у продавца'))throw Error('cashier prompt: '+prompt?.text);
    prompt.act();return {stage:game.state.courier!.orders[0].stage};
  },
  hall(){
    const o=game.state.courier!.orders[0],house=game.L.buildings[o.to];game.enterBuilding(house,true);
    at(g.interior.acts.find((a:any)=>a.action===`apt:${o.unit}`));
    return {prompt:g.findPrompt()?.text,hold:g.findPrompt()?.hold,money:game.state.money,pay:o.pay};
  },
  hold(n:number){game.input.setV('interact',true);step(n);game.openPanel({type:'settings'});const panel=g.panel;game.closePanel();render();return {active:!!g.courierScene,hud:latestHud?.cutscene,panel,input:game.input.enabled,money:game.state.money};},
  advance(n:number){step(n);render();return {active:!!g.courierScene,hud:latestHud?.cutscene,t:g.courierScene?.t,money:game.state.money,orders:game.state.courier?.orders.length,completed:game.state.courier?.completed,input:game.input.enabled};},
  snapshot(){const saved=loadState();return {money:saved?.money,orders:saved?.courier?.orders.length,completed:saved?.courier?.completed,messages};},
  dispose(){game.state.money+=17;const expected=game.state.money;game.dispose();return {expected,saved:loadState()?.money};}
};
