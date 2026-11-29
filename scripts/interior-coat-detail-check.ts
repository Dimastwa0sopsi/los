import assert from 'node:assert/strict';
import { coatHooks, noticeBoard, posterRow, mirrorPanel, chalkboard } from '../src/game/interiorDetail';
import type { IB } from '../src/game/interiors';

for (const angle of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
  const boxes: unknown[][] = [];
  const ib = { f: (...args: unknown[]) => boxes.push(args) } as unknown as IB;
  coatHooks(ib, 0, 0, angle, 4);
  const coats = boxes.filter(b => b[0] === 'c:#334155' || b[0] === 'c:#7c2d12');
  assert.deepEqual(coats.map(b => b[0]), ['c:#334155', 'c:#7c2d12']);
  for (const coat of coats) {
    assert.equal(coat[5], 0.45);
    assert.equal(coat[7], false, 'декор не должен блокировать проход');
    assert.ok(Number(coat[4]) <= 0.24 && Number(coat[6]) <= 0.24);
  }
}
for (const angle of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
  const boxes: unknown[][] = [];
  const signs: unknown[][] = [];
  const ib = { f: (...args: unknown[]) => boxes.push(args), plane: (...args: unknown[]) => signs.push(args) } as unknown as IB;
  noticeBoard(ib, 0, 0, angle, 1.4);
  const papers = boxes.slice(2);
  const facing = (b: unknown[]) => Number(b[1]) * Math.sin(angle) + Number(b[3]) * Math.cos(angle);
  assert.ok(facing(boxes[1]) > 0, 'поверхность доски должна смотреть в комнату');
  assert.ok(facing(papers[0]) > facing(boxes[1]), 'объявления должны быть перед поверхностью доски');
  assert.equal(papers.length, 5);
  for (const paper of papers) {
    assert.equal(paper[5], 0.24);
    assert.ok(Number(paper[4]) <= 0.20 && Number(paper[6]) <= 0.20);
    assert.equal(paper[7], false);
  }
  assert.equal(signs.length, 1);
}
for (const angle of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
  const paintings: unknown[][] = [], boxes: unknown[][] = [];
  const ib = { painting: (...args: unknown[]) => paintings.push(args), f: (...args: unknown[]) => boxes.push(args) } as unknown as IB;
  posterRow(ib, 0, 0, angle, 3);
  assert.equal(paintings.length, 1);
  assert.equal(paintings[0][5], 0.56, 'картинка не должна быть шире соседних рамок');
  const facing = (x: unknown, z: unknown) => Number(x) * Math.sin(angle) + Number(z) * Math.cos(angle);
  assert.ok(facing(paintings[0][0], paintings[0][2]) > 0, 'картинка должна быть перед стеной');
  assert.ok(facing(boxes[1][1], boxes[1][3]) > facing(boxes[0][1], boxes[0][3]), 'полотно должно быть перед рамкой');
  assert.equal(boxes.length, 4);
  assert.ok(boxes.every(b => b[7] === false));
}
for (const angle of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
  const planes: unknown[][] = [];
  const ib = { f: () => {}, plane: (...args: unknown[]) => planes.push(args) } as unknown as IB;
  mirrorPanel(ib, 0, 0, angle);
  chalkboard(ib, 0, 0, angle, 'МЕНЮ');
  for (const plane of planes) {
    const facing = Number(plane[1]) * Math.sin(angle) + Number(plane[3]) * Math.cos(angle);
    assert.ok(facing > 0, 'зеркало и меню должны смотреть внутрь комнаты');
  }
}
console.log('Декор вешалки, доски, постеров и ориентация на стенах проверены.');
