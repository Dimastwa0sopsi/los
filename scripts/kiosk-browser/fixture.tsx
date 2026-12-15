// Real Game and React panels in Chromium. Locations are teleported solely to
// make the test deterministic: this is not a physical road-travel test.
import { createRoot } from 'react-dom/client';
import { Game, type Panel } from '../../src/game/game';
import { defaultSettings } from '../../src/game/config';
import { ITEMS, KIOSK_TYPES } from '../../src/game/data';
import { loadState } from '../../src/game/state';
import { KIOSK_SUPPLY_UNIT_COST, readSoloKioskLogistics } from '../../src/game/kioskStockSolo';
import { GamePanel } from '../../src/ui/Panels';
import '../../src/index.css';

const root=createRoot(document.querySelector<HTMLElement>('#panels')!);
const status=document.querySelector<HTMLElement>('#status')!;
const messages:string[]=[];
let game:Game;
const panel=(p:Panel|null)=>root.render(p ? <GamePanel g={game} panel={p} close={()=>game.closePanel()}/> : null);
game=new Game(document.querySelector<HTMLElement>('#game')!, {
  ...defaultSettings(),quality:'low',control:'pc',drawDistance:180,
  autoQuality:false,renderScale:1,shadows:false,effects:false,peds:0,traffic:0,muted:true,
},{onProgress:(_p,label)=>{status.textContent=label;},onHud:()=>{},onPanel:panel,onToast:text=>messages.push(text),
  onIntroEnd:()=>{},onError:e=>console.error('game error',e),onReady:()=>{}});
const g=game as any;
await game.init({newGame:!loadState(),gender:'f'});
cancelAnimationFrame(g.raf);
game.state.customized=true;
game.skipIntro();
status.style.display='none';
const at=(x:number,z:number,y=0)=>{game.px=x;game.pz=z;game.py=y;game.pvy=0;};
const kiosk=game.L.kiosks.reduce((best,k)=>KIOSK_TYPES[k.type].price<KIOSK_TYPES[best.type].price?k:best);
const summarize=(s=game.state)=>{
  const k=s.kiosks.find(x=>x.id===kiosk.id);
  return {money:s.money,register:k?.acc??null,logistics:k?readSoloKioskLogistics(k.soloLogistics):null,
    inventory:{...s.inventory},trucker:!!s.trucker,messages:[...messages]};
};
(window as any).kioskFixture={
  details(){const item=KIOSK_TYPES[kiosk.type].items[0];return {id:kiosk.id,price:KIOSK_TYPES[kiosk.type].price,item,itemName:ITEMS[item].name,itemPrice:ITEMS[item].price+KIOSK_SUPPLY_UNIT_COST,...summarize()};},
  snapshot(){const saved=loadState();if(!saved)throw Error('missing save');return summarize(saved);},
  openKiosk(){
    if(game.inVeh)game.exitVehicle(true);
    if(g.interior)g.forceOutside();
    at(kiosk.x+Math.sin(kiosk.a)*1.8,kiosk.z+Math.cos(kiosk.a)*1.8);
    const prompt=g.findPrompt();if(!prompt?.text.includes('Ларёк'))throw Error('kiosk prompt: '+prompt?.text);
    prompt.act();return prompt.text;
  },
  dispatcher(){
    const office=game.L.buildings.find(b=>b.kind==='depot'&&b.enter);if(!office)throw Error('missing truck office');
    game.enterBuilding(office,true);
    const act=g.interior?.acts.find((a:any)=>a.action==='trucker');if(!act)throw Error('missing dispatcher');
    const p={x:act.x,z:act.z};g.activeCol.pushCircle(p,.33,act.y??0,1.7,.45);at(p.x,p.z,act.y??0);
    const prompt=g.findPrompt();if(!prompt?.text.includes('Диспетчер'))throw Error('dispatcher prompt: '+prompt?.text);
    prompt.act();return prompt.text;
  },
  // Grant only the prerequisite document for deterministic setup; the actual
  // vehicle entry still goes through the real driver's-license check.
  grantDriver(){game.state.documents={...game.state.documents,passport:true,driver:true};game.saveGame();},
  board(){
    if(g.interior)game.exitInterior();
    if(g.interior)throw Error('could not leave office');
    const j=game.job;if(!j||j.type!=='truck')throw Error('no truck job');
    at(j.truck.x,j.truck.z,j.truck.y);g.tryEnterVehicle();
    if(game.inVeh!==j.truck)throw Error('could not enter truck: '+messages.at(-1));
    g.updateTruckJob();return {stage:j.stage,drop:j.drop,x:j.truck.x,z:j.truck.z};
  },
  deliver(){
    const j=game.job;if(!j||j.type!=='truck'||game.inVeh!==j.truck)throw Error('not driving the job truck');
    // Place the real job truck at its destination, then execute its actual
    // arrival handler. We deliberately do not claim to have driven the route.
    j.truck.place(j.drop.x,j.drop.z,j.truck.heading);j.truck.speed=0;g.updateTruckJob();
    return {stage:j.stage,...summarize()};
  },
};
