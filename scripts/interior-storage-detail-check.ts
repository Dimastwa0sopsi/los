import assert from 'node:assert/strict';
import { boxes, baskets } from '../src/game/interiorDetail';
import type { IB } from '../src/game/interiors';

for (const n of [1, 3, 8]) {
  const furniture: number[][] = [], colliders: number[][] = [];
  const ib = {
    f: (_material: string, ...args: number[]) => furniture.push(args),
    col: (...args: number[]) => colliders.push(args),
  } as unknown as IB;
  boxes(ib, 5, -3, n);
  assert.equal(colliders.length, 1);
  const [x0, z0, x1, z1, y0, y1] = colliders[0];
  for (const [x, y, z, w, h, d] of furniture) {
    assert.ok(w > 0 && h > 0 && d > 0);
    assert.ok(x - w / 2 >= x0 - 1e-9 && x + w / 2 <= x1 + 1e-9);
    assert.ok(z - d / 2 >= z0 - 1e-9 && z + d / 2 <= z1 + 1e-9);
    assert.ok(y >= y0 && y + h <= y1 + 1e-9);
  }
}
{
  const colliders: number[][] = [];
  const ib = { f: (_m: string, x: number, y: number, z: number, w: number, h: number, d: number, solid: boolean) => {
    if (solid) colliders.push([x, y, z, w, h, d]);
  } } as unknown as IB;
  baskets(ib, 1, 2);
  assert.deepEqual(colliders, [[1, 0, 2, 0.68, 0.72, 0.52]]);
}
console.log('Компактные коробки и корзины: размеры и коллизии проверены.');
