import './domstub';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { strict as assert } from 'node:assert';
import { GamePanel } from '../src/ui/Panels';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const text = (n: any): string => typeof n === 'string' || typeof n === 'number' ? String(n) : !n ? '' : Array.isArray(n) ? n.map(text).join(' ') : text(n.children);
(async () => {
  const state: any = { money: 100000, kiosks: [] };
  const g: any = { online: false, L: { kiosks: [{ id: 0, type: 0 }, { id: 1, type: 0 }] }, getState: () => state,
    kioskOwner: () => ({ kind: 'state', label: 'государство' }) };
  const panel: any = { type: 'kiosk', id: 1 };
  let view!: TestRenderer.ReactTestRenderer;
  await act(async () => { view = TestRenderer.create(<GamePanel g={g} panel={panel} close={() => {}} />); });
  assert.match(text(view.toJSON()), /\/buybiz 2/);
  g.online = true; await act(async () => view.update(<GamePanel g={g} panel={panel} close={() => {}} />));
  assert.match(text(view.toJSON()), /Онлайн-покупка временно недоступна/);
  assert.doesNotMatch(text(view.toJSON()), /\/buybiz/);
  await act(async () => view.unmount());
  console.log('✓ ларёк UI: точный ID и предупреждение о недоступной онлайн-покупке');
})().then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
