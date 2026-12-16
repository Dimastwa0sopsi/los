import './domstub';
import { strict as assert } from 'node:assert';
import { Game } from '../src/game/game';
import { newState } from '../src/game/state';
import { MemoryStorage } from './memory-storage';

(globalThis as any).localStorage = new MemoryStorage();
const timers: (() => void)[] = [];
const originalTimeout = globalThis.setTimeout;
(globalThis as any).setTimeout = (callback: () => void) => { timers.push(callback); return 1; };
const run = () => { const callback = timers.shift(); assert(callback, 'expected scheduled action'); callback(); };
try {
  const solo = newState('m', { x: 0, z: 0, a: 0 });
  const remote = newState('f', { x: 5, z: 5, a: 0 });
  let editors = 0, questRemovals = 0;
  const g = Object.create(Game.prototype) as any;
  Object.assign(g, { disposed: false, online: false, onlineRequired: false, offlineWalk: false, economyLabPaused: false,
    bankSync: false, onlineExitPending: false, state: solo, interior: null, vehicles: [], scooterCharges: new Map(), net: null, panel: null,
    px: 0, pz: 0, pa: 0, playerWorldPos: () => ({ x: 0, z: 0, a: 0 }),
    sound: { coin() {}, error() {}, tick() {}, door() {}, ensure() {} }, toast() {}, cb: { onIntroEnd() {} },
    openPanel() {}, openEditor() { editors++; }, removeQuestPeds() { questRemovals++; } });
  g.sendDm('vasya', 'Привет');
  assert.equal(solo.dms?.vasya.length, 1);
  g.state = remote; g.online = true; run();
  assert.equal(remote.dms, undefined, 'delayed solo reply must not enter the online account');
  g.state = solo; g.online = false;
  g.sendDm('vasya', 'Ещё раз'); run();
  assert.equal(solo.dms?.vasya.filter(m => !m.me).length, 1, 'reply still works in the original world');

  solo.mineJob = true;
  const mine = { bounds: { x0: 0, x1: 10, z0: 0, z1: 20 } };
  g.interior = mine; g.interiorKind = 'mine';
  g.mineLift(true); g.state = remote; run();
  assert.equal(remote.mineDepth, undefined, 'the mine lift cannot change a different account');
  g.state = solo; g.mineLift(true); run();
  assert.equal(solo.mineDepth, true, 'the mine lift still completes in the same world');
  g.interior = null;

  solo.customized = false; solo.location = null;
  g.endIntro(); g.state = remote; g.online = true; run();
  assert.equal(editors, 0, 'a stale intro cannot open the editor in the next world');
  g.state = solo; g.online = false; g.endIntro(); run();
  assert.equal(editors, 1, 'the fresh solo editor still opens');

  solo.quest = { step: 12 }; g.talkVasya();
  g.state = remote; run();
  assert.equal(questRemovals, 0, 'a delayed quest cleanup cannot remove another world’s NPCs');
  assert.equal(timers.length, 0);

  // A slow bank recovery or disconnect can outlive an arbitrary timeout. Keep
  // the editor tied to this online world and open it when the real loop resumes.
  const freshOnline = newState('f', { x: 5, z: 5, a: 0 });
  g.state = freshOnline; g.online = true; g.net = { sessionReady: false };
  g.pendingOnlineEditor = freshOnline; g.bankSync = true; g.intro = null; g.panel = null;
  g.emitHud = () => {};
  g.update(.05);
  assert.equal(editors, 1, 'bank recovery must not open the editor');
  g.bankSync = false; g.update(.05);
  assert.equal(editors, 1, 'a disconnected session must not open the editor');
  g.net.sessionReady = true; g.panel = { type: 'settings' }; g.maybeOpenOnlineEditor();
  assert.equal(editors, 1, 'do not replace another open panel');
  g.panel = null;
  g.ensureOwnedMask = () => { throw Error('stop after editor check'); };
  assert.throws(() => g.update(.05), /stop after editor check/);
  assert.equal(editors, 2, 'the first resumed frame opens the pending editor');
  assert.equal(g.pendingOnlineEditor, null);
  g.pendingOnlineEditor = freshOnline; g.state = solo; g.maybeOpenOnlineEditor();
  assert.equal(g.pendingOnlineEditor, null, 'a stale editor cannot follow a world switch');
  assert.equal(editors, 2);
  console.log('✓ delayed messages, mine lift, intro and quest cleanup stay in their originating world');
  console.log('✓ fresh online editor waits through bank recovery and reconnect without following a world switch');
} finally { globalThis.setTimeout = originalTimeout; }
