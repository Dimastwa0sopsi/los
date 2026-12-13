import * as THREE from 'three';
import { drawMap, MapIndex, toScreen } from './mapdraw';
import type { WorldLayout } from './worldgen';

/** A wall map drawn from the same layout and roads as the playable minimap. */
export function cityHallMap(layout: WorldLayout) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 512;
  const g = canvas.getContext('2d')!;
  const view = { cx: 420, cz: 500, scale: .43, rot: 0, ox: 512, oy: 256 };
  drawMap(g, new MapIndex(layout), view, canvas.width, canvas.height, { labels: true, online: true });
  const hall = layout.buildings.find(b => b.kind === 'cityhall' && !b.removed);
  if (hall) {
    const p = toScreen(view, hall.x, hall.z);
    g.fillStyle = '#facc15'; g.strokeStyle = '#082f49'; g.lineWidth = 3;
    g.beginPath(); g.arc(p.x, p.y, 7, 0, Math.PI * 2); g.fill(); g.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.FrontSide });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 2.9), material);
  mesh.name = 'cityhall-map';
  mesh.userData.ownedMaterial = true;
  return mesh;
}
