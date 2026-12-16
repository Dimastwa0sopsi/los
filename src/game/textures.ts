// Процедурные текстуры (Canvas) и кэш материалов
import * as THREE from 'three';
import { RNG } from './config';
import { MEME_PICTURES, memeUrl } from './memePictures';

export const GFX = { pbr: true };
const texCache = new Map<string, THREE.Texture>();
const matCache = new Map<string, THREE.Material>();

function canvas(w: number, h: number) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d')!] as const;
}
function toTex(c: HTMLCanvasElement, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
/** детерминированный хэш для процедурного шума */
function hash2(x: number, y: number, seed: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const smoothStep = (t: number) => t * t * (3 - 2 * t);
/** сглаженный value-noise в точке (x, y) */
function noise2(x: number, y: number, seed: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  const u = smoothStep(xf), v = smoothStep(yf);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
function rgbOf(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}
/**
 * Реалистичный асфальт: две октавы шума (крупные пятна + мелкое зерно),
 * каменная крошка, поры, лёгкие потёртости. Пишется попиксельно через ImageData.
 */
function asphalt(g: CanvasRenderingContext2D, w: number, h: number, base: string, seed: number) {
  const r = new RNG(seed);
  const [br, bg, bb] = rgbOf(base);
  const img = g.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      // крупная пятнистость (пятна масла/ремонта) + мелкое зерно
      const big = noise2(x / 26, y / 26, seed) - 0.5;
      const fine = noise2(x / 2.6, y / 2.6, seed + 17) - 0.5;
      let k = big * 26 + fine * 17;
      // каменная крошка: редкие светлые/тёмные вкрапления
      const sp = hash2(x, y, seed + 91);
      if (sp > 0.986) k += 26 + sp * 30;
      else if (sp < 0.012) k -= 20 + sp * 620;
      // поры: тёмные точки
      if (hash2(x + 7, y - 3, seed + 233) > 0.997) k -= 34;
      const clampC = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
      d[i] = clampC(br + k + r.range(-3, 3));
      d[i + 1] = clampC(bg + k + r.range(-3, 3));
      d[i + 2] = clampC(bb + k * 1.05 + r.range(-3, 3));
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // дополнительные жирные пятна и замасленные участки
  for (let i = 0; i < 10; i++) {
    g.fillStyle = r.chance(0.55) ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.025)';
    g.beginPath(); g.ellipse(r.range(0, w), r.range(0, h), r.range(w * 0.06, w * 0.22), r.range(h * 0.02, h * 0.09), r.next() * 3, 0, 7); g.fill();
  }
}
function noise(g: CanvasRenderingContext2D, w: number, h: number, base: string, amt: number, n: number, seed = 1) {
  const r = new RNG(seed);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = Math.floor(r.range(-amt, amt));
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v / 255})` : `rgba(0,0,0,${-v / 255})`;
    const s = r.range(1, 3);
    g.fillRect(r.range(0, w), r.range(0, h), s, s);
  }
}
export function getTex(key: string): THREE.Texture {
  const c0 = texCache.get(key); if (c0) return c0;
  let t: THREE.Texture;
  const W = 128;
  switch (key) {
    case 'slot:seven': case 'slot:star': {
      // Reel symbols need a portrait texture, not the wide sign texture:
      // the latter shrinks a single glyph to an almost invisible hairline.
      const [c,g]=canvas(128,192);
      g.fillStyle='#f8fafc';g.fillRect(0,0,128,192);
      if(key==='slot:seven') {
        g.fillStyle='#b91c1c';g.textAlign='center';g.textBaseline='middle';g.font='900 160px sans-serif';g.fillText('7',64,100);
      } else {
        g.fillStyle='#d97706';g.beginPath();
        for(let i=0;i<10;i++) {
          const a=-Math.PI/2+i*Math.PI/5, r=i%2===0?49:21, x=64+Math.cos(a)*r, y=96+Math.sin(a)*r;
          if(i===0)g.moveTo(x,y);else g.lineTo(x,y);
        }
        g.closePath();g.fill();
      }
      t=toTex(c,false);break;
    }
    case 'road_city': case 'road_city2': case 'road_city3': case 'road_highway': case 'road_highway6': case 'road_village': case 'road_industrial': {
      // высокое разрешение: попиксельная зернистость + разметка в удвоенном масштабе
      const [c, g] = canvas(512, 1024);
      const base = key === 'road_village' ? '#45464a' : key === 'road_city2' ? '#303136' : key === 'road_city3' ? '#46474b' : '#37383c';
      asphalt(g, 512, 1024, base, 31);
      g.save(); g.scale(2, 2); // дальше рисуем в «логических» 256×512
      const r = new RNG(key.length * 7);
      // стыки полотна (сварные швы асфальтоукладчика)
      g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, 254, 256, 2); g.fillRect(0, 126, 256, 1);
      // трещины и заплатки
      g.strokeStyle = 'rgba(15,15,18,0.55)'; g.lineWidth = 1.2;
      for (let i = 0; i < 9; i++) { let x = r.range(20, 236), y = r.range(0, 512); g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += r.range(-10, 10); y += r.range(4, 16); g.lineTo(x, y); } g.stroke(); }
      for (let i = 0; i < 3; i++) { g.fillStyle = `rgba(${r.chance(0.5) ? '20,20,24' : '70,70,74'},0.35)`; g.fillRect(r.range(30, 180), r.range(0, 470), r.range(20, 50), r.range(16, 40)); }
      // колеи (тёмные полосы от шин)
      g.fillStyle = 'rgba(10,10,12,0.18)'; for (const x of [44, 84, 172, 212]) g.fillRect(x, 0, 16, 512);
      const line = (x: number, w: number, color: string, dash = 0, gap = 0) => {
        g.fillStyle = color;
        if (!dash) { g.fillRect(x, 0, w, 512); return; }
        for (let y = 0; y < 512; y += dash + gap) g.fillRect(x, y, w, dash);
      };
      const paint = 'rgba(240,240,236,0.92)', yel = 'rgba(245,197,24,0.95)';
      if (key === 'road_city') { line(8, 5, paint); line(243, 5, paint); line(125, 6, paint, 160, 96); }
      // дизайн 2 — «европейский»: двойная сплошная по центру и строгие кромки
      else if (key === 'road_city2') { line(6, 6, paint); line(244, 6, paint); line(119, 5, paint); line(131, 5, paint); }
      // дизайн 3 — «старый город»: разметка выцвела, две прерывистые полосы и заплатки
      else if (key === 'road_city3') {
        line(10, 5, 'rgba(226,226,220,0.55)', 120, 150); line(241, 5, 'rgba(226,226,220,0.55)', 120, 150);
        line(116, 4, 'rgba(230,230,224,0.5)', 90, 120); line(136, 4, 'rgba(230,230,224,0.5)', 90, 120);
        g.fillStyle = 'rgba(24,24,27,0.4)'; for (let i = 0; i < 7; i++) g.fillRect(r.range(20, 190), r.range(0, 470), r.range(26, 60), r.range(18, 46));
      }
      else if (key === 'road_highway') { line(6, 5, paint); line(245, 5, paint); line(121, 4, yel); line(131, 4, yel); line(63, 4, paint, 120, 136); line(189, 4, paint, 120, 136); }
      else if (key === 'road_highway6') { line(6, 6, paint); line(244, 6, paint); line(120, 5, yel); line(130, 5, yel); for (const x of [84, 170]) line(x, 4, paint, 120, 136); }
      else if (key === 'road_village') { line(126, 4, 'rgba(235,235,230,0.8)', 110, 146); g.fillStyle = 'rgba(110,90,60,0.35)'; g.fillRect(0, 0, 10, 512); g.fillRect(246, 0, 10, 512); }
      // Промзона: видимые края и прерывистое разделение встречных направлений.
      else { line(8, 5, paint); line(243, 5, paint); line(125, 6, paint, 128, 128); }
      // износ разметки и кромки полотна
      g.fillStyle = 'rgba(56,57,61,0.5)'; for (let i = 0; i < 520; i++) g.fillRect(r.range(0, 256), r.range(0, 512), 2, 2);
      const edge = g.createLinearGradient(0, 0, 14, 0);
      edge.addColorStop(0, 'rgba(0,0,0,0.34)'); edge.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = edge; g.fillRect(0, 0, 14, 512);
      const edge2 = g.createLinearGradient(256, 0, 242, 0);
      edge2.addColorStop(0, 'rgba(0,0,0,0.34)'); edge2.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = edge2; g.fillRect(242, 0, 14, 512);
      g.restore();
      t = toTex(c); break;
    }
    case 'road_dirt': {
      // деревенский просёлок: две накатанные колеи, трава по центру и по обочинам,
      // гравий и мелкие камни по краям, лужи в колее
      const [c, g] = canvas(512, 1024);
      noise(g, 512, 1024, '#8a6f4d', 26, 26000, 5);
      const r = new RNG(77);
      g.save(); g.scale(2, 2);                       // дальше рисуем в 256×512
      // обочины: пыль и гравий
      g.fillStyle = 'rgba(150,128,92,0.55)'; g.fillRect(0, 0, 256, 512);
      for (let i = 0; i < 900; i++) {
        g.fillStyle = r.chance(0.5) ? 'rgba(190,175,145,0.5)' : 'rgba(110,90,62,0.55)';
        g.fillRect(r.range(0, 256), r.range(0, 512), r.range(1, 3), r.range(1, 3));
      }
      // трава по обочинам и по центру (там, где не ездят)
      const grassStrip = (x0: number, w: number, alpha: number) => {
        g.fillStyle = `rgba(96,124,58,${alpha})`; g.fillRect(x0, 0, w, 512);
        for (let i = 0; i < 260; i++) {
          g.strokeStyle = r.chance(0.5) ? 'rgba(132,166,78,0.55)' : 'rgba(74,102,44,0.55)';
          g.lineWidth = 1;
          const x = r.range(x0, x0 + w), y = r.range(0, 512);
          g.beginPath(); g.moveTo(x, y); g.lineTo(x + r.range(-2, 2), y - r.range(3, 8)); g.stroke();
        }
      };
      grassStrip(0, 26, 0.6);
      grassStrip(230, 26, 0.6);
      grassStrip(106, 44, 0.5);
      // накатанные колеи: плотная земля, мелкая пыль, следы протектора
      for (const cx of [58, 152]) {
        g.fillStyle = 'rgba(112,90,60,0.85)'; g.fillRect(cx, 0, 46, 512);
        g.fillStyle = 'rgba(136,112,78,0.55)'; g.fillRect(cx + 6, 0, 34, 512);
        g.strokeStyle = 'rgba(74,58,38,0.55)'; g.lineWidth = 2;
        for (let y = 0; y < 512; y += 14) { g.beginPath(); g.moveTo(cx + 4, y); g.lineTo(cx + 42, y + 3); g.stroke(); }
        // мелкая колея и лужи
        for (let i = 0; i < 7; i++) {
          const px = cx + r.range(8, 24), py = r.range(0, 470), w = r.range(10, 22), h = r.range(6, 18);
          g.fillStyle = 'rgba(58,70,74,0.5)'; g.beginPath(); g.ellipse(px, py, w / 1.6, h / 2, 0, 0, 7); g.fill();
          g.fillStyle = 'rgba(150,175,180,0.25)'; g.beginPath(); g.ellipse(px - 1, py - 1, w / 2.4, h / 3, 0, 0, 7); g.fill();
        }
      }
      // камни на просёлке
      for (let i = 0; i < 120; i++) {
        const x = r.range(0, 256), y = r.range(0, 512), s = r.range(1, 3.6);
        g.fillStyle = r.chance(0.5) ? 'rgba(170,160,140,0.75)' : 'rgba(96,88,74,0.75)';
        g.beginPath(); g.ellipse(x, y, s, s * 0.7, r.next() * 3, 0, 7); g.fill();
      }
      g.restore();
      t = toTex(c); break;
    }
    case 'zebra': {
      const [c, g] = canvas(128, 32);
      g.clearRect(0, 0, 128, 32);
      g.fillStyle = '#f0f0f0';
      for (let i = 0; i < 8; i++) g.fillRect(i * 16 + 3, 0, 9, 22);
      g.fillRect(0, 27, 128, 5);
      t = toTex(c, false); break;
    }
    case 'patch': { const [c, g] = canvas(256, 256); asphalt(g, 256, 256, '#38393d', 4); t = toTex(c); break; }
    case 'sidewalk': {
      // тротуары заасфальтированы: тот же реальный асфальт, чуть светлее проезжей части,
      // с поперечными швами и заделанными трещинами
      const [c, g] = canvas(256, 256);
      asphalt(g, 256, 256, '#4a4b4e', 71);
      const r = new RNG(23);
      g.strokeStyle = 'rgba(0,0,0,0.16)'; g.lineWidth = 2;
      for (let i = 0; i <= 4; i++) {
        const q = i * 64;
        g.beginPath(); g.moveTo(q, 0); g.lineTo(q, 256); g.stroke();
        g.beginPath(); g.moveTo(0, q); g.lineTo(256, q); g.stroke();
      }
      for (let i = 0; i < 7; i++) {
        g.fillStyle = `rgba(28,28,32,${0.10 + r.next() * 0.14})`;
        g.fillRect(r.range(0, 210), r.range(0, 210), r.range(10, 46), r.range(7, 26));
      }
      g.strokeStyle = 'rgba(20,20,24,0.45)'; g.lineWidth = 1.1;
      for (let i = 0; i < 6; i++) {
        let x = r.range(0, 256), y = r.range(0, 256);
        g.beginPath(); g.moveTo(x, y);
        for (let k = 0; k < 5; k++) { x += r.range(-12, 12); y += r.range(6, 18); g.lineTo(x, y); }
        g.stroke();
      }
      t = toTex(c); break;
    }
    case 'grass': {
      // газон: сочная зелень с полосами «стрижки», пятнами солнца/тени и густой травой.
      // Важно, чтобы средний цвет был насыщенно-зелёным: иначе издалека газон читается серым.
      const S = 512;
      const [c, g] = canvas(S, S);
      noise(g, S, S, '#3f7a2e', 16, 26000, 9);
      const r = new RNG(19);
      // полосы стрижки (как на ухоженном газоне) — очень мягкие, чтобы не было «зебры»
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 ? 'rgba(126,178,74,0.055)' : 'rgba(22,60,26,0.055)';
        g.fillRect(0, (i * S) / 8, S, S / 8);
      }
      // крупные пятна света и тени, проплешины
      const tones = ['rgba(108,170,64,0.20)', 'rgba(46,102,38,0.20)', 'rgba(140,184,74,0.16)', 'rgba(72,116,44,0.18)', 'rgba(30,74,30,0.20)'];
      for (let i = 0; i < 120; i++) { g.fillStyle = r.pick(tones); g.beginPath(); g.arc(r.range(0, S), r.range(0, S), r.range(12, 66), 0, 7); g.fill(); }
      for (let i = 0; i < 16; i++) { g.fillStyle = 'rgba(118,98,62,0.14)'; g.beginPath(); g.ellipse(r.range(0, S), r.range(0, S), r.range(8, 26), r.range(5, 15), r.range(0, 3), 0, 7); g.fill(); }
      // травинки: тысячи коротких штрихов с тёмным низом и светлым кончиком
      for (let i = 0; i < 5200; i++) {
        const x = r.range(0, S), y = r.range(0, S), len = r.range(2.5, 7), lean = r.range(-1.6, 1.6);
        g.strokeStyle = r.chance(0.55) ? 'rgba(150,198,88,0.40)' : r.chance(0.5) ? 'rgba(58,110,42,0.42)' : 'rgba(96,150,58,0.36)';
        g.lineWidth = r.chance(0.82) ? 1 : 1.7;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + lean, y - len); g.stroke();
      }
      // клевер и мелкие цветы — совсем редко
      for (let i = 0; i < 34; i++) { g.fillStyle = r.pick(['rgba(250,244,150,0.45)', 'rgba(244,246,250,0.40)', 'rgba(214,182,252,0.36)']); g.beginPath(); g.arc(r.range(0, S), r.range(0, S), r.range(1.2, 2.4), 0, 7); g.fill(); }
      for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(120,186,94,0.22)'; g.beginPath(); g.arc(r.range(0, S), r.range(0, S), r.range(2, 5), 0, 7); g.fill(); }
      t = toTex(c); break;
    }
    case 'cloud': {
      const [c, g] = canvas(256, 128); const r = new RNG(31);
      for (let i = 0; i < 26; i++) { const x = r.range(50, 206), y = r.range(45, 85), rad = r.range(18, 44); const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill(); }
      t = toTex(c, false); break;
    }
    case 'blob': {
      const [c, g] = canvas(64, 64); const gr = g.createRadialGradient(32, 32, 4, 32, 32, 32);
      gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      t = toTex(c, false); break;
    }
    case 'glowdisc': {
      const [c, g] = canvas(64, 64); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,220,150,0.9)'); gr.addColorStop(0.5, 'rgba(255,200,120,0.35)'); gr.addColorStop(1, 'rgba(255,190,110,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      t = toTex(c, false); break;
    }
    case 'sand': {
      // сухой песок: ветровые волны-рябь, зерно, ракушки и камешки
      const [c, g] = canvas(512, 512); noise(g, 512, 512, '#e3cf9b', 16, 52000, 11);
      const r = new RNG(41);
      for (let y = 6; y < 512; y += 11) {
        g.strokeStyle = `rgba(178,150,102,${0.08 + r.next() * 0.10})`; g.lineWidth = 1 + r.next() * 1.4;
        g.beginPath(); g.moveTo(0, y);
        for (let x = 0; x <= 512; x += 8) g.lineTo(x, y + Math.sin(x / 26 + y / 17) * 3.2 + Math.sin(x / 7) * 0.8);
        g.stroke();
        g.strokeStyle = 'rgba(255,246,214,0.10)';
        g.beginPath(); g.moveTo(0, y + 1.6);
        for (let x = 0; x <= 512; x += 8) g.lineTo(x, y + 1.6 + Math.sin(x / 26 + y / 17) * 3.2);
        g.stroke();
      }
      for (let i = 0; i < 700; i++) {
        g.fillStyle = r.chance(0.6) ? 'rgba(255,250,232,0.55)' : 'rgba(160,132,88,0.5)';
        g.fillRect(r.range(0, 512), r.range(0, 512), 1.4, 1.4);
      }
      for (let i = 0; i < 40; i++) {                      // ракушки
        const x = r.range(0, 512), y = r.range(0, 512), s = r.range(1.6, 3.4);
        g.fillStyle = 'rgba(255,252,242,0.8)';
        g.beginPath(); g.arc(x, y, s, 0, 7); g.fill();
        g.strokeStyle = 'rgba(206,188,152,0.7)'; g.lineWidth = 0.8;
        g.beginPath(); g.moveTo(x - s, y); g.lineTo(x + s, y); g.stroke();
      }
      t = toTex(c); break;
    }
    case 'sandwet': {
      // мокрый песок у кромки воды: темнее, гладкий, с бликами и следами волн
      const [c, g] = canvas(512, 512); noise(g, 512, 512, '#b9a273', 14, 40000, 61);
      const r = new RNG(43);
      for (let y = 0; y < 512; y += 26) {
        g.strokeStyle = `rgba(146,124,88,${0.10 + r.next() * 0.12})`; g.lineWidth = 3;
        g.beginPath(); g.moveTo(0, y);
        for (let x = 0; x <= 512; x += 10) g.lineTo(x, y + Math.sin(x / 40 + y) * 5);
        g.stroke();
      }
      for (let i = 0; i < 26; i++) {                      // блики воды в песке
        g.fillStyle = `rgba(188,214,224,${0.05 + r.next() * 0.10})`;
        g.beginPath(); g.ellipse(r.range(0, 512), r.range(0, 512), r.range(14, 48), r.range(4, 12), r.next(), 0, 7); g.fill();
      }
      for (let i = 0; i < 120; i++) {                      // галька и ракушки на мокром песке
        g.fillStyle = r.chance(0.5) ? 'rgba(230,224,208,0.55)' : 'rgba(120,104,80,0.5)';
        g.beginPath(); g.ellipse(r.range(0, 512), r.range(0, 512), r.range(1.5, 4), r.range(1, 2.6), r.next() * 3, 0, 7); g.fill();
      }
      t = toTex(c); break;
    }
    case 'pooltile': {
      // плитка бассейна: светлая мозаика 25×25 см со швами и лёгким переливом
      const [c, g] = canvas(256, 256);
      g.fillStyle = '#dfeaf2'; g.fillRect(0, 0, 256, 256);
      const r = new RNG(52);
      const TW = 32;                                     // 8 плиток в тайле
      for (let ty = 0; ty < 256; ty += TW) for (let tx = 0; tx < 256; tx += TW) {
        const k = r.range(0.86, 1);
        const b2 = r.chance(0.18) ? 30 : 0;              // редкие тёмные вставки-мозаика
        g.fillStyle = `rgb(${Math.round((168 - b2) * k)},${Math.round((206 - b2) * k)},${Math.round((224 - b2) * k)})`;
        g.fillRect(tx + 1, ty + 1, TW - 2, TW - 2);
        g.fillStyle = 'rgba(255,255,255,0.35)';
        g.fillRect(tx + 2, ty + 2, TW - 4, 2);
      }
      g.strokeStyle = 'rgba(120,150,168,0.55)'; g.lineWidth = 1.2;
      for (let i = 0; i <= 256; i += TW) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
      t = toTex(c); break;
    }
    case 'riverbed': {
      // дно реки: илистый песок, галька, редкие водоросли — видно сквозь воду
      const [c, g] = canvas(512, 512); noise(g, 512, 512, '#8d8567', 22, 30000, 71);
      const r = new RNG(45);
      for (let i = 0; i < 26; i++) {                       // тёмный ил в ямах
        g.fillStyle = `rgba(52,62,48,${0.10 + r.next() * 0.16})`;
        g.beginPath(); g.ellipse(r.range(0, 512), r.range(0, 512), r.range(20, 70), r.range(12, 40), r.next() * 3, 0, 7); g.fill();
      }
      for (let i = 0; i < 900; i++) {                      // галька
        const x = r.range(0, 512), y = r.range(0, 512), s = r.range(1.6, 5.4);
        const l = r.range(96, 180) | 0;
        g.fillStyle = `rgba(${l},${l - 4},${l - 18},${0.5 + r.next() * 0.4})`;
        g.beginPath(); g.ellipse(x, y, s, s * r.range(0.5, 0.9), r.next() * 3, 0, 7); g.fill();
      }
      for (let i = 0; i < 34; i++) {                       // водоросли
        const x = r.range(0, 512), y = r.range(0, 512);
        g.strokeStyle = `rgba(72,112,74,${0.18 + r.next() * 0.22})`; g.lineWidth = r.range(1.4, 3);
        g.beginPath(); g.moveTo(x, y);
        for (let k = 1; k <= 5; k++) g.lineTo(x + Math.sin(k * 1.7) * 6, y - k * r.range(5, 9));
        g.stroke();
      }
      t = toTex(c); break;
    }
    case 'sandfade': {
      // Sand-coloured grain with a transparent edge. U may repeat along the
      // coast while V is clamped to make a continuous beach-to-grass fade.
      const [c,g] = canvas(256,256);
      noise(g,256,256,'#e3cf9b',15,7000,12);
      const fade=g.createLinearGradient(0,0,0,256);
      fade.addColorStop(0,'rgba(255,255,255,1)');
      fade.addColorStop(.25,'rgba(255,255,255,.92)');
      fade.addColorStop(1,'rgba(255,255,255,0)');
      g.globalCompositeOperation='destination-in';g.fillStyle=fade;g.fillRect(0,0,256,256);
      g.globalCompositeOperation='source-over';
      t=toTex(c,false);t.wrapS=THREE.RepeatWrapping;break;
    }
    case 'pebble': {
      // галечная полоса между песком и променадом
      const [c, g] = canvas(512, 512); noise(g, 512, 512, '#b9b2a2', 20, 26000, 62);
      const r = new RNG(44);
      for (let i = 0; i < 1500; i++) {
        const x = r.range(0, 512), y = r.range(0, 512), s = r.range(2, 6.5);
        const tone = 140 + Math.floor(r.next() * 80);
        g.fillStyle = `rgb(${tone},${tone - 6},${tone - 18})`;
        g.beginPath(); g.ellipse(x, y, s, s * (0.55 + r.next() * 0.3), r.next() * 3, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.16)';
        g.beginPath(); g.ellipse(x - s * 0.25, y - s * 0.25, s * 0.45, s * 0.3, 0, 0, 7); g.fill();
      }
      t = toTex(c); break;
    }
    case 'boardwalk': {
      // деревянный настил променада: доски, стыки, шляпки гвоздей
      const [c, g] = canvas(256, 256);
      g.fillStyle = '#9c7b52'; g.fillRect(0, 0, 256, 256);
      const r = new RNG(45);
      for (let i = 0; i < 8; i++) {                       // доски поперёк
        const y = i * 32, tone = 150 + Math.floor(r.next() * 45);
        g.fillStyle = `rgb(${tone},${Math.round(tone * 0.79)},${Math.round(tone * 0.55)})`;
        g.fillRect(0, y + 1, 256, 30);
        g.strokeStyle = 'rgba(78,56,34,0.45)'; g.lineWidth = 1;
        for (let k = 0; k < 4; k++) {                     // волокна дерева
          const yy = y + 4 + k * 7;
          g.beginPath(); g.moveTo(0, yy);
          for (let x = 0; x <= 256; x += 32) g.lineTo(x, yy + Math.sin(x / 30 + k) * 1.2);
          g.stroke();
        }
        g.fillStyle = 'rgba(40,28,16,0.5)'; g.fillRect(0, y, 256, 2);
        g.fillStyle = 'rgba(60,60,64,0.7)';
        g.fillRect(18, y + 15, 2, 2); g.fillRect(238, y + 15, 2, 2);
      }
      t = toTex(c); break;
    }
    case 'beachwood': {
      const [c, g] = canvas(256, 256); noise(g, 256, 256, '#a97748', 20, 6000, 24);
      g.strokeStyle='rgba(78,45,24,.52)'; g.lineWidth=2;
      for (let x=0;x<=256;x+=64) { g.beginPath(); g.moveTo(x,0); g.lineTo(x,256); g.stroke(); }
      const r=new RNG(512);
      for(let i=0;i<70;i++){const x=r.range(0,256),y=r.range(0,256); g.strokeStyle='rgba(81,49,26,.22)'; g.beginPath();g.moveTo(x,y);g.lineTo(x+r.range(-3,3),y+r.range(12,54));g.stroke();}
      g.fillStyle='rgba(55,50,45,.55)'; for(let x=32;x<256;x+=64)for(const y of [12,244]){g.beginPath();g.arc(x,y,2,0,Math.PI*2);g.fill();}
      t=toTex(c); break;
    }
    case 'marketstone': {
      const [c,g]=canvas(256,256); noise(g,256,256,'#c8c4b7',12,5000,20);
      g.strokeStyle='rgba(78,88,88,.35)'; g.lineWidth=2;
      for(let y=0;y<=256;y+=32){g.beginPath();g.moveTo(0,y);g.lineTo(256,y);g.stroke();
        for(let x=((y/32)%2)*32;x<=256;x+=64){g.beginPath();g.moveTo(x,y);g.lineTo(x,y+32);g.stroke();}}
      t=toTex(c); break;
    }
    case 'soil': {
      const [c, g] = canvas(W, W); noise(g, W, W, '#6b4a2b', 25, 2500, 12);
      t = toTex(c); break;
    }
    case 'wheat': {
      const [c, g] = canvas(64, 64); noise(g, 64, 64, '#d9b44a', 40, 900, 13);
      g.strokeStyle = 'rgba(150,110,30,0.6)'; for (let i = 0; i < 30; i++) { g.beginPath(); const x = (i * 37) % 64; g.moveTo(x, 64); g.lineTo(x + 3, 10); g.stroke(); }
      t = toTex(c); break;
    }
    case 'concrete': {
      const [c, g] = canvas(256, 256); noise(g, 256, 256, '#8f8e89', 16, 8000, 14);
      g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 2; for (let i = 0; i <= 2; i++) { g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, 256); g.stroke(); g.beginPath(); g.moveTo(0, i * 128); g.lineTo(256, i * 128); g.stroke(); }
      const r = new RNG(15); for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(60,55,45,0.12)'; g.beginPath(); g.arc(r.range(0, 256), r.range(0, 256), r.range(8, 30), 0, 7); g.fill(); }
      t = toTex(c); break;
    }
    case 'asphalt': { const [c, g] = canvas(256, 256); asphalt(g, 256, 256, '#3e3f43', 15); t = toTex(c); break; }
    case 'foam': {
      // U crosses the shore; V runs along it. Fade the edge and scatter
      // irregular bubbles instead of a repeated picket-fence of white bars.
      const [c,g]=canvas(256,256);g.clearRect(0,0,256,256);
      const wash=g.createLinearGradient(0,0,256,0);
      wash.addColorStop(0,'rgba(255,255,255,0)');wash.addColorStop(.28,'rgba(255,255,255,0.035)');
      wash.addColorStop(.52,'rgba(255,255,255,0.12)');wash.addColorStop(.78,'rgba(255,255,255,0.045)');wash.addColorStop(1,'rgba(255,255,255,0)');
      g.fillStyle=wash;g.fillRect(0,0,256,256);
      const r=new RNG(77);
      for(let i=0;i<220;i++) {
        const x=r.range(8,248),y=r.range(0,256),rx=r.range(.8,3),ry=r.range(2,7);
        const a=(.12+r.next()*.34)*Math.sin(Math.PI*x/256);
        g.fillStyle=`rgba(255,255,255,${a})`;
        // Draw through both tile boundaries to keep scrolling seamless.
        for(const shift of [-256,0,256]) {g.beginPath();g.ellipse(x,y+shift,rx,ry,0,0,Math.PI*2);g.fill();}
      }
      t=toTex(c);break;
    }
    case 'water': {
      const [c, g] = canvas(W, W); noise(g, W, W, '#2a6f97', 25, 1500, 16);
      g.strokeStyle = 'rgba(255,255,255,0.18)'; for (let i = 0; i < 20; i++) { g.beginPath(); const y = (i * 23) % W; g.moveTo((i * 41) % W, y); g.lineTo(((i * 41) % W) + 20, y + 2); g.stroke(); }
      t = toTex(c); break;
    }
    case 'roof': {
      const [c, g] = canvas(256, 256); noise(g, 256, 256, '#5b5c60', 26, 9000, 17);
      const r = new RNG(18);
      g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 2; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, 256); g.stroke(); }
      for (let i = 0; i < 8; i++) { g.fillStyle = 'rgba(30,30,35,0.25)'; g.beginPath(); g.ellipse(r.range(0, 256), r.range(0, 256), r.range(10, 30), r.range(6, 18), r.next() * 3, 0, 7); g.fill(); }
      t = toTex(c); break;
    }
    case 'tiles': {
      const [c, g] = canvas(64, 64); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 64);
      g.fillStyle = 'rgba(0,0,0,0.25)'; for (let i = 0; i < 4; i++) g.fillRect(0, i * 16, 64, 2);
      for (let r = 0; r < 4; r++) for (let i = 0; i < 3; i++) g.fillRect(i * 22 + (r % 2) * 11, r * 16, 2, 16);
      t = toTex(c); break;
    }
    case 'parquet': {
      const [c, g] = canvas(128, 128);
      // Stagger the boards without leaving transparent strips at the tile
      // edges: those gaps used to render as black rectangles in interiors.
      g.fillStyle = '#754c2b'; g.fillRect(0, 0, 128, 128);
      for (let r = 0; r < 8; r++) for (let i = -1; i < 3; i++) {
        const l = 40 + (((r * 7 + i * 13) % 20) + 20) % 20;
        g.fillStyle = `rgb(${150 + l},${100 + l * 0.6},60)`;
        g.fillRect(i * 64 + (r % 2) * 32, r * 16, 63, 15);
      }
      t = toTex(c); break;
    }
    case 'luxhallfloor': {
      const [c,g]=canvas(128,128);g.fillStyle='#e4dfd4';g.fillRect(0,0,128,128);
      g.fillStyle='#d0c9bd';for(let i=0;i<=128;i+=64){g.fillRect(i,0,2,128);g.fillRect(0,i,128,2);}
      g.fillStyle='rgba(255,255,255,.13)';g.fillRect(4,4,56,56);g.fillRect(68,68,56,56);
      t=toTex(c);break;
    }
    case 'floortile': {
      const [c, g] = canvas(64, 64); g.fillStyle = '#d6d3cd'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#c4c0b8'; g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32);
      t = toTex(c); break;
    }
    case 'wallpaper': {
      const [c, g] = canvas(128, 128);
      g.fillStyle = '#e7dfd1'; g.fillRect(0, 0, 128, 128);
      // вертикальные полосы обоев
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? 'rgba(196,180,150,0.55)' : 'rgba(255,255,255,0.35)'; g.fillRect(i * 16, 0, 8, 128); }
      // мелкий ромбовидный узор
      g.fillStyle = 'rgba(160,138,104,0.35)';
      for (let r = 0; r < 4; r++) for (let i = 0; i < 4; i++) {
        const cx = 8 + i * 32 + (r % 2) * 16, cy = 16 + r * 32;
        g.beginPath(); g.moveTo(cx, cy - 4); g.lineTo(cx + 4, cy); g.lineTo(cx, cy + 4); g.lineTo(cx - 4, cy); g.closePath(); g.fill();
      }
      // бордюр сверху
      g.fillStyle = 'rgba(120,100,70,0.25)'; g.fillRect(0, 0, 128, 7);
      t = toTex(c); break;
    }
    case 'walltile': {
      const [c, g] = canvas(128, 128);
      g.fillStyle = '#dfe7ea'; g.fillRect(0, 0, 128, 128);
      for (let r = 0; r < 8; r++) for (let i = 0; i < 8; i++) {
        const v = 226 + ((i * 7 + r * 13) % 18);
        g.fillStyle = `rgb(${v - 8},${v},${v + 2})`; g.fillRect(i * 16 + 1, r * 16 + 1, 14, 14);
      }
      g.strokeStyle = 'rgba(140,155,160,0.55)'; g.lineWidth = 1;
      for (let k = 0; k <= 8; k++) { g.beginPath(); g.moveTo(k * 16, 0); g.lineTo(k * 16, 128); g.stroke(); g.beginPath(); g.moveTo(0, k * 16); g.lineTo(128, k * 16); g.stroke(); }
      t = toTex(c); break;
    }
    case 'woodpanel': {
      const [c, g] = canvas(128, 128);
      g.fillStyle = '#8b5a2b'; g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 8; i++) {
        const l = 26 + ((i * 37) % 24);
        g.fillStyle = `rgb(${120 + l},${78 + l * 0.6},${40 + l * 0.35})`;
        g.fillRect(i * 16, 0, 14, 128);
        g.strokeStyle = 'rgba(60,34,14,0.55)'; g.lineWidth = 1;
        for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(i * 16 + 2 + k * 3, 0); g.bezierCurveTo(i * 16 + 4 + k * 3, 40, i * 16 + k * 3, 80, i * 16 + 3 + k * 3, 128); g.stroke(); }
        g.fillStyle = 'rgba(40,22,8,0.5)'; g.fillRect(i * 16 + 14, 0, 2, 128);
      }
      t = toTex(c); break;
    }
    case 'brickwall': {
      const [c, g] = canvas(128, 128); g.fillStyle = '#8f8a84'; g.fillRect(0, 0, 128, 128);
      for (let r = 0; r < 16; r++) for (let i = 0; i < 5; i++) { g.fillStyle = `rgb(${150 + ((r * 31 + i * 17) % 30)},${62 + ((r * 7 + i) % 15)},${45})`; g.fillRect(i * 28 + (r % 2) * 14 - 14, r * 8, 26, 7); }
      t = toTex(c); break;
    }
    // ---------- казино: зелёное сукно стола и красный бархатный ковёр ----------
    case 'felt': {
      const [c, g] = canvas(256, 256); noise(g, 256, 256, '#14683d', 10, 9000, 17);
      const r = new RNG(71);
      for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(${r.chance(0.5) ? '16,120,70' : '8,80,46'},0.2)`; g.fillRect(r.range(0, 256), r.range(0, 256), 2, 2); }
      g.strokeStyle = 'rgba(250,204,21,0.5)'; g.lineWidth = 3; g.beginPath(); g.arc(128, 128, 96, 0, 7); g.stroke();
      g.strokeStyle = 'rgba(250,204,21,0.28)'; g.lineWidth = 1.5; g.beginPath(); g.arc(128, 128, 78, 0, 7); g.stroke();
      t = toTex(c); break;
    }
    case 'carpet_red': {
      const [c, g] = canvas(256, 256); noise(g, 256, 256, '#7f1d1d', 14, 8000, 15);
      const r = new RNG(97);
      for (let i = 0; i < 64; i++) { g.fillStyle = 'rgba(60,8,12,0.35)'; g.beginPath(); g.ellipse(r.range(0, 256), r.range(0, 256), r.range(10, 34), r.range(8, 26), r.range(0, 3), 0, 7); g.fill(); }
      for (let y = 16; y < 256; y += 64) for (let x = 16; x < 256; x += 64) { // золотой дамасский узор
        g.fillStyle = 'rgba(251,191,36,0.16)'; g.beginPath(); g.moveTo(x, y - 10); g.quadraticCurveTo(x + 12, y, x, y + 10); g.quadraticCurveTo(x - 12, y, x, y - 10); g.fill();
        g.fillStyle = 'rgba(251,191,36,0.22)'; g.beginPath(); g.arc(x, y, 2.4, 0, 7); g.fill();
      }
      t = toTex(c); break;
    }
    // ---------- шахта «Чёрная Жила»: скальная порода, угольный пласт, щебень ----------
    case 'rockwall': {
      const [c, g] = canvas(256, 256); const _r47 = new RNG(47); const rr = () => _r47.next();
      g.fillStyle = '#3c3a38'; g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 2600; i++) { const v = 46 + Math.floor(rr() * 34); g.fillStyle = `rgba(${v},${v - 3},${v - 6},.5)`; g.fillRect(rr() * 256, rr() * 256, 1 + rr() * 2, 1 + rr() * 2); }
      for (let i = 0; i < 44; i++) { g.strokeStyle = `rgba(20,18,16,${0.25 + rr() * 0.3})`; g.lineWidth = 0.7 + rr() * 1.6; g.beginPath(); let x = rr() * 256, y = rr() * 256; g.moveTo(x, y); for (let s = 0; s < 5; s++) { x += (rr() - 0.5) * 60; y += (rr() - 0.5) * 60; g.lineTo(x, y); } g.stroke(); }
      for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(${90 + rr() * 30},${84 + rr() * 24},${74 + rr() * 18},.28)`; const rx = rr() * 256, ry = rr() * 256; g.beginPath(); g.ellipse(rx, ry, 8 + rr() * 26, 6 + rr() * 18, rr() * 3, 0, 7); g.fill(); }
      for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(176,168,158,${0.05 + rr() * 0.08})`; g.fillRect(rr() * 256, rr() * 256, 2 + rr() * 30, 1); }
      t = toTex(c); break;
    }
    case 'coalseam': {
      const [c, g] = canvas(256, 256); const _r83 = new RNG(83); const rr = () => _r83.next();
      g.fillStyle = '#46433f'; g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 1600; i++) { const v = 54 + Math.floor(rr() * 30); g.fillStyle = `rgba(${v},${v - 4},${v - 8},.5)`; g.fillRect(rr() * 256, rr() * 256, 2, 2); }
      for (let y = 0; y < 256; y += 34 + rr() * 22) { // угольный пласт: чёрные жилы с блеском
        g.fillStyle = '#0e0f11'; g.beginPath(); g.moveTo(0, y + 6);
        for (let x = 0; x <= 256; x += 16) g.lineTo(x, y + Math.sin(x * 0.05 + y) * 5 + (rr() - 0.5) * 6);
        g.lineTo(256, y + 26); for (let x = 256; x >= 0; x -= 16) g.lineTo(x, y + 20 + Math.sin(x * 0.06 + y) * 5);
        g.closePath(); g.fill();
        for (let k = 0; k < 16; k++) { g.fillStyle = `rgba(150,190,210,${0.14 + rr() * 0.2})`; g.fillRect(rr() * 256, y + 4 + rr() * 16, 1.4, 1); }
      }
      t = toTex(c); break;
    }
    case 'gravel': {
      const [c, g] = canvas(256, 256); const _r59 = new RNG(59); const rr = () => _r59.next();
      g.fillStyle = '#5c574e'; g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 2400; i++) { const v = 70 + Math.floor(rr() * 44); g.fillStyle = `rgb(${v},${v - 5},${v - 12})`; const s = 1 + rr() * 3.4; g.beginPath(); g.ellipse(rr() * 256, rr() * 256, s, s * 0.8, rr() * 3, 0, 7); g.fill(); }
      for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(30,28,24,.5)`; g.fillRect(rr() * 256, rr() * 256, 1.5, 1.5); }
      for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(20,22,26,.7)`; const gx = rr() * 256, gy = rr() * 256; g.beginPath(); g.ellipse(gx, gy, 1.6 + rr() * 2.6, 1.3 + rr() * 2, rr() * 3, 0, 7); g.fill(); g.fillStyle = 'rgba(140,170,185,.25)'; g.fillRect(gx - 0.8, gy - 0.8, 1, 1); } // вкрапления угля
      t = toTex(c); break;
    }
    default: {
      if (key.startsWith('wall_')) { t = facadeTex(key.slice(5), false, true); break; }
      if (key.startsWith('facade_')) { t = facadeTex(key.slice(7), false); break; }
      if (key.startsWith('facadeE_')) { t = facadeTex(key.slice(8), true); break; }
      if (key.startsWith('notice_')) { t = noticeTex(key.slice(7)); break; }
      if (key.startsWith('sign_')) { t = signTex(key.slice(5)); break; }
      if (key.startsWith('face_')) { t = faceTex(key.slice(5)); break; }
      const [c, g] = canvas(4, 4); g.fillStyle = '#ff00ff'; g.fillRect(0, 0, 4, 4); t = toTex(c);
    }
  }
  texCache.set(key, t);
  return t;
}

/** фасады: 1 тайл = 4x4 окна, 16м x 12.8м */
export const FACADE_TILE = { w: 16, h: 12.8 };
function facadeTex(kind: string, emissive: boolean, wallOnly = false): THREE.Texture {
  const S = 512, cols = 4, rows = 4, cw = S / cols, rh = S / rows;
  const [c, g] = canvas(S, S);
  const r = new RNG(kind.length * 977 + (emissive ? 3 : 0) + kind.charCodeAt(0));
  const base: Record<string, string> = { glass: '#2f4a63', office: '#c4beb4', brick: '#9a4c38', plaster: '#ddd0b0', panel: '#cfccc5', luxres: '#ece6da', civic: '#d8c9a5', shop: '#cfc8bd', mall: '#aab6c3', factory: '#8a8e93', wood: '#86562f', kiosk: '#d8d8d8' };
  if (emissive) { g.fillStyle = '#000'; g.fillRect(0, 0, S, S); }
  else if (kind === 'brick') {
    g.fillStyle = '#7f7a74'; g.fillRect(0, 0, S, S);
    for (let y = 0; y < S / 8; y++) for (let x = -1; x < S / 24 + 1; x++) {
      const l = r.int(-18, 14); g.fillStyle = `rgb(${150 + l},${72 + (l >> 1)},${52 + (l >> 2)})`;
      g.fillRect(x * 24 + (y % 2) * 12 + 1, y * 8 + 1, 22, 6);
    }
  } else if (kind === 'wood') {
    g.fillStyle = base.wood; g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 16) { const l = r.int(-12, 12); g.fillStyle = `rgb(${134 + l},${86 + l},${47 + l})`; g.fillRect(0, y, S, 14); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, y + 14, S, 2); }
  } else if (kind === 'panel') {
    noise(g, S, S, base.panel, 10, 6000, 22);
    g.fillStyle = 'rgba(0,0,0,0.16)'; for (let i = 0; i <= cols; i++) g.fillRect(i * cw - 1, 0, 2, S); for (let i = 0; i <= rows; i++) g.fillRect(0, i * rh - 1, S, 2);
  } else if (kind === 'glass') {
    const gr = g.createLinearGradient(0, 0, S, S); gr.addColorStop(0, '#5f87ad'); gr.addColorStop(0.5, '#2c4864'); gr.addColorStop(1, '#456a8d');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
  } else noise(g, S, S, base[kind] ?? '#bbb', 12, 7000, 22);
  // межэтажные пояса
  if (!emissive && kind !== 'glass' && kind !== 'factory') { g.fillStyle = 'rgba(0,0,0,0.10)'; for (let y = 0; y < rows; y++) g.fillRect(0, y * rh + rh - 6, S, 6); g.fillStyle = 'rgba(255,255,255,0.12)'; for (let y = 0; y < rows; y++) g.fillRect(0, y * rh + rh - 8, S, 2); }
  // Window openings are geometry on building shells. Retain this legacy
  // texture for small props, but do not paint duplicate windows on new walls.
  if (wallOnly) {
    // Keep the released wall finish (weathering, seams and brick/wood), but
    // leave the window pixels to the real recessed window geometry.
    if (kind === 'glass') { g.fillStyle = 'rgba(20,26,34,0.95)'; for (let y = 0; y <= rows; y++) g.fillRect(0, y * rh - 3, S, 6); for (let x = 0; x <= cols; x++) g.fillRect(x * cw - 2, 0, 4, S); }
    const gr = g.createLinearGradient(0, S - 60, 0, S); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(30,25,20,0.18)'); g.fillStyle = gr; g.fillRect(0, S - 60, S, 60);
    for (let i = 0; i < 10; i++) { g.fillStyle = 'rgba(0,0,0,0.04)'; g.fillRect(r.range(0, S), 0, r.range(3, 10), S); }
    const tx = toTex(c); tx.anisotropy = 8; return tx;
  }
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    let wx = x * cw + cw * 0.2, wy = y * rh + rh * 0.2, ww = cw * 0.6, wh = rh * 0.56;
    if (kind === 'glass') { wx = x * cw + 3; ww = cw - 6; wy = y * rh + 4; wh = rh - 8; }
    if (kind === 'office') { wx = x * cw + 8; ww = cw - 16; }
    if (kind === 'factory') { wy = y * rh + rh * 0.12; wh = rh * 0.3; if (y > 1) continue; }
    if ((kind === 'kiosk' || kind === 'shop' || kind === 'mall') && y === 3) continue;
    if (emissive) {
      const lit = r.chance(kind === 'glass' || kind === 'office' ? 0.45 : 0.38);
      if (!lit) continue;
      const warm = r.chance(0.72);
      const gr = g.createLinearGradient(0, wy, 0, wy + wh); gr.addColorStop(0, warm ? '#ffe2a6' : '#d9ecff'); gr.addColorStop(1, warm ? '#f4b862' : '#9cc6f0');
      g.fillStyle = gr; g.fillRect(wx, wy, ww, wh);
      if (r.chance(0.5)) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(wx + ww * r.range(0.1, 0.6), wy + wh * 0.25, ww * 0.25, wh * 0.75); } // силуэт штор/мебели
      continue;
    }
    // проём: тень, стекло с отражением неба, рама, импост, подоконник
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
    const sky = g.createLinearGradient(wx, wy, wx + ww * 0.6, wy + wh);
    if (kind === 'glass') { sky.addColorStop(0, '#a9cbe8'); sky.addColorStop(0.45, '#557c9f'); sky.addColorStop(1, '#2a425a'); }
    else { sky.addColorStop(0, '#8fb3cf'); sky.addColorStop(0.5, '#3e5870'); sky.addColorStop(1, '#253545'); }
    g.fillStyle = sky; g.fillRect(wx, wy, ww, wh);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.moveTo(wx, wy + wh * 0.7); g.lineTo(wx + ww * 0.45, wy); g.lineTo(wx + ww * 0.6, wy); g.lineTo(wx, wy + wh); g.closePath(); g.fill();
    if (r.chance(0.35) && kind !== 'glass') { g.fillStyle = r.chance(0.5) ? 'rgba(240,235,220,0.75)' : 'rgba(180,160,130,0.7)'; g.fillRect(wx + 2, wy + 2, ww * r.range(0.2, 0.45), wh - 4); } // шторы
    const frame = kind === 'glass' ? 'rgba(25,32,42,0.9)' : kind === 'wood' ? '#f3ead8' : '#eeece6';
    g.strokeStyle = frame; g.lineWidth = kind === 'glass' ? 3 : 4; g.strokeRect(wx, wy, ww, wh);
    g.fillStyle = frame; g.fillRect(wx + ww / 2 - 1.5, wy, 3, wh); if (kind !== 'glass') g.fillRect(wx, wy + wh * 0.32, ww, 3);
    if (kind !== 'glass') { g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillRect(wx - 6, wy + wh + 2, ww + 12, 5); g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(wx - 6, wy + wh + 7, ww + 12, 3); }
    if (kind === 'brick' || kind === 'civic') { g.fillStyle = 'rgba(235,225,205,0.8)'; g.fillRect(wx - 5, wy - 9, ww + 10, 6); }
  }
  if (!emissive && kind === 'glass') { g.fillStyle = 'rgba(20,26,34,0.95)'; for (let y = 0; y <= rows; y++) g.fillRect(0, y * rh - 3, S, 6); for (let x = 0; x <= cols; x++) g.fillRect(x * cw - 2, 0, 4, S); }
  // грязь у низа и вертикальные потёки
  if (!emissive) { const gr = g.createLinearGradient(0, S - 60, 0, S); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(30,25,20,0.18)'); g.fillStyle = gr; g.fillRect(0, S - 60, S, 60); for (let i = 0; i < 10; i++) { g.fillStyle = 'rgba(0,0,0,0.04)'; g.fillRect(r.range(0, S), 0, r.range(3, 10), S); } }
  const tx = toTex(c); tx.anisotropy = 8; return tx;
}
// A small printed sheet, not a glossy coloured sign.
function noticeTex(text: string): THREE.Texture {
  const [c,g]=canvas(256,320);
  g.fillStyle='#f6f2e8';g.fillRect(0,0,256,320);
  g.fillStyle='#55534f';g.textAlign='center';g.font='bold 25px sans-serif';g.fillText(text,128,48,228);
  g.fillStyle='#77746c';
  for(let y=78;y<240;y+=18)g.fillRect(25,y,200-(y%3)*12,3);
  g.fillStyle='#aaa69a';g.fillRect(25,268,118,3);
  return toTex(c,false);
}
function signTex(text: string): THREE.Texture {
  const [c, g] = canvas(512, 96);
  const [label, color] = text.split('|');
  g.fillStyle = color || '#1e3a8a'; g.fillRect(0, 0, 512, 96);
  const sheen = g.createLinearGradient(0, 0, 0, 96);
  sheen.addColorStop(0, 'rgba(255,255,255,.22)'); sheen.addColorStop(.48, 'rgba(255,255,255,.02)'); sheen.addColorStop(1, 'rgba(0,0,0,.22)');
  g.fillStyle = sheen; g.fillRect(0, 0, 512, 96);
  g.strokeStyle = 'rgba(255,255,255,.66)'; g.lineWidth = 2; g.strokeRect(5, 5, 502, 86);
  g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(18, 79, 476, 2);
  g.fillStyle = '#fff'; g.font = 'bold 44px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let fs = 44; while (g.measureText(label).width > 468 && fs > 16) { fs -= 2; g.font = `bold ${fs}px system-ui, sans-serif`; }
  g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 3; g.shadowOffsetY = 2;
  g.fillText(label, 256, 47);
  const t = toTex(c, false); return t;
}
/** Released 0.6.50 face artwork, with retired choices fixed to defaults by faceMat. */
function faceTex(spec: string): THREE.Texture {
  const [gender = 'm', skin = '#f1c9a5', eye = '#3b6ea5', brows = 'straight', browColor = '#3a2a1a', nose = 'straight', lips = 'full', lipColor = '',
    face = 'oval', eyeShape = 'almond', lashes = 'none', marks = 'none', cheeks = 'flat'] = spec.split('_');
  const [c, g] = canvas(128, 128);
  const K = 2;                                        // всё рисуем в 2× масштабе для чёткости
  g.scale(K, K);
  g.fillStyle = skin || '#f1c9a5'; g.fillRect(0, 0, 64, 64);
  const f = gender === 'f';
  // ---- форма лица: светотень и сужение/расширение овала ----
  const faceShade = (x0: number, y0: number, x1: number, y1: number) => { g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(x0, y0, x1, y1); };
  if (face === 'round' || face === 'wide') { faceShade(0, 0, 6, 64); faceShade(58, 0, 6, 64); }
  else if (face === 'square') { faceShade(0, 30, 5, 34); faceShade(59, 30, 5, 34); g.fillStyle = 'rgba(0,0,0,0.07)'; g.fillRect(4, 50, 56, 4); }
  else if (face === 'heart') { faceShade(0, 44, 9, 20); faceShade(55, 44, 9, 20); }
  else if (face === 'long') { faceShade(0, 52, 64, 12); }
  // лёгкая тень по контуру и блик на лбу
  const shade = g.createLinearGradient(0, 10, 0, 64);
  shade.addColorStop(0, 'rgba(255,255,255,0.12)'); shade.addColorStop(0.5, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,0.18)');
  g.fillStyle = shade; g.fillRect(0, 0, 64, 64);
  const silhouette = () => {
    const gr = g.createRadialGradient(32, 30, 14, 32, 34, 34);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.14)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  };
  silhouette();
  // ---- румянец / скулы ----
  const blush = cheeks === 'high' ? 0.26 : cheeks === 'soft' ? 0.2 : 0.12;
  g.fillStyle = `rgba(205,110,105,${blush})`;
  g.beginPath(); g.ellipse(12, 41, 9, 5.5, 0, 0, 7); g.ellipse(52, 41, 9, 5.5, 0, 0, 7); g.fill();
  if (cheeks === 'high') { g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(10, 33, 12, 3); g.fillRect(42, 33, 12, 3); }
  // ---- брови ----
  g.fillStyle = browColor;
  if (brows !== 'none') {
    if (brows === 'arched') { g.beginPath(); g.moveTo(13, 21); g.quadraticCurveTo(20, 16, 27, 21); g.lineTo(27, 23); g.quadraticCurveTo(20, 18.5, 13, 23); g.fill();
      g.beginPath(); g.moveTo(37, 21); g.quadraticCurveTo(44, 16, 51, 21); g.lineTo(51, 23); g.quadraticCurveTo(44, 18.5, 37, 23); g.fill(); }
    else if (brows === 'thin') { g.fillRect(14, 20, 13, f ? 1.2 : 1.8); g.fillRect(37, 20, 13, f ? 1.2 : 1.8); }
    else if (brows === 'thick') { g.fillRect(12.5, 17.5, 15.5, 4.8); g.fillRect(36, 17.5, 15.5, 4.8); }
    else if (brows === 'angry') { g.save(); g.translate(20, 21); g.rotate(0.18); g.fillRect(-7, -2, 14, 3.6); g.restore(); g.save(); g.translate(44, 21); g.rotate(-0.18); g.fillRect(-7, -2, 14, 3.6); g.restore(); }
    else { g.fillRect(14, 20, 13, f ? 2 : 3.2); g.fillRect(37, 20, 13, f ? 2 : 3.2); }
  }
  // ---- глаза: форма, белок, радужка, зрачок, блик, веки ----
  const eyeBox = (cx: number, cy: number, w: number, h: number) => {
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(cx, cy, w / 2, h / 2, 0, 0, 7); g.fill();
    g.fillStyle = eye; g.beginPath(); g.ellipse(cx, cy, w * 0.24, h * 0.42, 0, 0, 7); g.fill();
    g.fillStyle = '#0b0b0b'; g.beginPath(); g.ellipse(cx, cy, w * 0.12, h * 0.26, 0, 0, 7); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.92)'; g.fillRect(cx - w * 0.13, cy - h * 0.24, 1.1, 1.1);
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 0.7; g.beginPath(); g.ellipse(cx, cy, w / 2, h / 2, 0, 0, 7); g.stroke();
  };
  const EW: Record<string, [number, number, number]> = { round: [11, 8, 0], almond: [11.5, 6.2, 0.15], narrow: [11, 4.2, 0.1], wide: [12, 9, 0], sleepy: [11, 5, 0.55], cat: [12, 6.4, 0.3] };
  const [ew, eh, tilt] = EW[eyeShape] ?? EW.almond;
  for (const cx of [20.5, 43.5]) {
    const s = cx < 32 ? 1 : -1;
    g.save(); g.translate(cx, 29); g.rotate(s * tilt * 0.12); eyeBox(0, 0, ew, eh); g.restore();
    // верхнее веко / складка
    g.strokeStyle = 'rgba(60,35,25,0.45)'; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(cx - ew / 2, 29 - eh * 0.3); g.quadraticCurveTo(cx, 29 - eh * 0.62, cx + ew / 2, 29 - eh * 0.3); g.stroke();
    if (eyeShape === 'sleepy') { g.fillStyle = skin; g.fillRect(cx - ew / 2 - 0.5, 29 - eh / 2 - 0.6, ew + 1, eh * 0.42); }
    if (eyeShape === 'cat') { g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 1; g.beginPath(); g.moveTo(cx + s * ew / 2, 29 - eh * 0.2); g.lineTo(cx + s * (ew / 2 + 2), 29 - eh * 0.7); g.stroke(); }
    // лоб: низкая/высокая посадка бровей уже учтена в рисунке бровей
  }
  // ---- мешки под глазами и морщинки у глаз ----
  g.fillStyle = 'rgba(120,80,70,0.16)'; g.fillRect(15, 33.6, 11, 1.6); g.fillRect(38, 33.6, 11, 1.6);
  if (marks === 'wrinkles' || gender === 'm') { g.fillStyle = 'rgba(120,80,70,0.18)'; g.fillRect(14, 37.5, 5, 0.8); g.fillRect(45, 37.5, 5, 0.8); }
  // ---- ресницы ----
  if (lashes !== 'none') {
    g.strokeStyle = '#1a1414'; g.lineWidth = lashes === 'dramatic' ? 1.3 : lashes === 'long' ? 1 : 0.7;
    const len = lashes === 'dramatic' ? 3.2 : lashes === 'long' ? 2.2 : 1.2;
    for (const cx of [20.5, 43.5]) {
      const s = cx < 32 ? 1 : -1;
      for (let i = -2; i <= 2; i++) {
        const bx0 = cx + i * (ew / 5);
        g.beginPath(); g.moveTo(bx0, 29 - eh * 0.42); g.lineTo(bx0 + s * 0.6, 29 - eh * 0.42 - len); g.stroke();
      }
      if (lashes === 'dramatic') { g.beginPath(); g.moveTo(cx + s * ew / 2, 29 - eh * 0.2); g.lineTo(cx + s * (ew / 2 + 2.4), 29 - eh * 0.75); g.stroke(); }
    }
    if (lashes === 'lower' || lashes === 'dramatic') {
      g.lineWidth = 0.6;
      for (const cx of [20.5, 43.5]) for (let i = -1; i <= 1; i++) { const bx0 = cx + i * (ew / 4); g.beginPath(); g.moveTo(bx0, 29 + eh * 0.42); g.lineTo(bx0, 29 + eh * 0.42 + 1.1); g.stroke(); }
    }
  }
  // ---- нос ----
  if (nose === 'wide') { g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(27, 32, 10, 7); g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(25, 39, 4, 2); g.fillRect(35, 39, 4, 2); }
  else if (nose === 'small') { g.fillStyle = 'rgba(0,0,0,0.13)'; g.fillRect(30, 34, 4, 4); }
  else if (nose === 'hooked') { g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(30, 30, 5, 9); g.fillRect(29, 39, 8, 2.4); }
  else if (nose === 'long') { g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(29, 30, 7, 11); g.fillRect(27, 40, 4, 2); g.fillRect(34, 40, 4, 2); }
  else { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(30, 33, 5, 5); g.fillRect(28, 38.5, 3, 1.6); g.fillRect(34, 38.5, 3, 1.6); }
  g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(31.5, 33.5, 1.6, 6);
  // ---- рот: линия губ и тень под нижней губой ----
  const lc = lipColor || (f ? '#c2185b' : '#8a4a3a');
  g.fillStyle = lc;
  if (lips === 'thin') { g.fillRect(25, 47, 14, 2.2); }
  else if (lips === 'wide') { g.fillRect(20.5, 46.5, 23, 3.6); }
  else if (lips === 'bow') { g.beginPath(); g.moveTo(23, 48); g.quadraticCurveTo(29, 43.5, 32, 47); g.quadraticCurveTo(35, 43.5, 41, 48); g.quadraticCurveTo(32, 53, 23, 48); g.fill(); }
  else { g.beginPath(); g.ellipse(32, 47, 8.8, 3.8, 0, 0, 7); g.fill(); }
  g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(25, 47.4, 14, 0.7);
  g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(28, 45.6, 5, 0.7);
  g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(26, 51.5, 12, 1.2);
  // подбородок и ямочка
  g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(28, 56, 8, 3);
  // ---- особые приметы ----
  if (marks === 'freckles') {
    g.fillStyle = 'rgba(140,85,55,0.55)';
    for (let i = 0; i < 34; i++) { const x = 16 + (i * 37) % 34, y = 33 + ((i * 23) % 12); g.fillRect(x, y, 0.9, 0.9); }
  } else if (marks === 'mole') { g.fillStyle = '#4b2a1b'; g.beginPath(); g.arc(40, 44, 1.1, 0, 7); g.fill(); }
  else if (marks === 'beauty') { g.fillStyle = '#2b1a12'; g.beginPath(); g.arc(45, 43.5, 1.4, 0, 7); g.fill(); }
  else if (marks === 'scar') { g.strokeStyle = 'rgba(190,130,120,0.9)'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(44, 18); g.lineTo(47.5, 30); g.stroke(); g.strokeStyle = 'rgba(255,255,255,0.3)'; g.lineWidth = 0.5; g.beginPath(); g.moveTo(44.5, 18.5); g.lineTo(47, 29); g.stroke(); }
  else if (marks === 'acne') { g.fillStyle = 'rgba(200,90,90,0.45)'; for (let i = 0; i < 12; i++) { const x = 18 + (i * 41) % 28, y = 34 + ((i * 17) % 10); g.beginPath(); g.arc(x, y, 0.9, 0, 7); g.fill(); } }
  else if (marks === 'wrinkles') { g.fillStyle = 'rgba(120,80,70,0.3)'; g.fillRect(24, 16, 16, 0.8); g.fillRect(25, 54, 14, 0.8); g.fillRect(12, 40, 3, 0.7); g.fillRect(49, 40, 3, 0.7); }
  else if (marks === 'tattoo') { g.strokeStyle = '#1e293b'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(46, 20); g.lineTo(52, 22); g.lineTo(48, 26); g.lineTo(53, 29); g.stroke(); }
  // щетина/тень бороды
  if (!f) { g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(12, 44, 40, 16); g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(16, 24, 32, 2); }
  const t = toTex(c, false); t.magFilter = THREE.NearestFilter; return t;
}

// ---------- материалы ----------
export function mat(key: string): THREE.Material {
  const m0 = matCache.get(key); if (m0) return m0;
  let m: THREE.Material;
  const L = (p: THREE.MeshLambertMaterialParameters) => new THREE.MeshLambertMaterial(p);
  if (key.startsWith('c:')) m = L({ color: key.slice(2) });
  else if (key === 'roofLetters') m = L({ color: 0xffffff, emissive: 0x2b2b2b });
  else if (key.startsWith('paint:')) m = GFX.pbr ? new THREE.MeshStandardMaterial({ color: key.slice(6), metalness: 0.45, roughness: 0.3 }) : new THREE.MeshPhongMaterial({ color: key.slice(6), shininess: 90, specular: 0x666666 });
  else if (key.startsWith('chrome')) m = GFX.pbr ? new THREE.MeshStandardMaterial({ color: 0xf0f0f0, metalness: 1, roughness: 0.12 }) : new THREE.MeshPhongMaterial({ color: 0xdddddd, shininess: 120, specular: 0xffffff });
  else if (key === 'blob') m = new THREE.MeshBasicMaterial({ map: getTex('blob'), transparent: true, depthWrite: false, opacity: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  else if (key === 'lampcone') { m = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }); m.userData.cone = true; }
  else if (key === 'lamppool') { m = new THREE.MeshBasicMaterial({ map: getTex('glowdisc'), transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); m.userData.pool = true; }
  else if (key === 'vehicle:rainbow-head') m = new THREE.MeshBasicMaterial({ color: '#ff00e5' });
  else if (key === 'vehicle:hazard') m = new THREE.MeshBasicMaterial({ color: '#f59e0b' });
  else if (key.startsWith('glow:')) m = new THREE.MeshBasicMaterial({ color: key.slice(5) });
  else if (key.startsWith('glass:')) m = GFX.pbr
    ? new THREE.MeshStandardMaterial({ color: 0x1c2a38, transparent: true, opacity: Math.min(0.95, parseFloat(key.slice(6)) + 0.1), metalness: 0.3, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide })
    : new THREE.MeshPhongMaterial({ color: 0x223344, transparent: true, opacity: parseFloat(key.slice(6)), shininess: 100, depthWrite: false, side: THREE.DoubleSide });
  else if (key.startsWith('notice:')) m = L({map:getTex('notice_'+key.slice(7)), side:THREE.DoubleSide});
  else if (key.startsWith('wall:')) {
    const [k, tint] = key.slice(5).split(':');
    const p = { map: getTex('wall_' + k), color: new THREE.Color(tint || '#ffffff') };
    m = GFX.pbr && (k === 'glass' || k === 'luxres') ? new THREE.MeshStandardMaterial({ ...p, metalness: k === 'glass' ? .55 : .1, roughness: k === 'glass' ? .18 : .75 }) : L(p);
  } else if (key === 'window:frame') m = L({ color: '#c4c9c9', side: THREE.DoubleSide });
  else if (key === 'window:dark') m = new THREE.MeshPhongMaterial({ color: '#7798ad', specular: '#9dbccd', shininess: 70, side: THREE.DoubleSide });
  else if (key === 'window:lit') {
    m = new THREE.MeshPhongMaterial({ color: '#7798ad', specular: '#9dbccd', shininess: 70, emissive: 0xffc675, emissiveIntensity: 0, side: THREE.DoubleSide });
    m.userData.night = true;
  }
  else if (key.startsWith('facade:')) {
    const [k, tint] = key.slice(7).split(':');
    const p = { map: getTex('facade_' + k), emissiveMap: getTex('facadeE_' + k), emissive: new THREE.Color(0xffffff), emissiveIntensity: 0, color: new THREE.Color(tint || '#ffffff') };
    m = GFX.pbr && (k === 'glass' || k === 'luxres') ? new THREE.MeshStandardMaterial({ ...p, metalness: k === 'glass' ? 0.55 : 0.1, roughness: k === 'glass' ? 0.18 : 0.75 }) : L(p);
    m.userData.night = true;
  } else if (key === 'lamp') {
    m = L({ color: 0xf5f5f0, emissive: new THREE.Color(0xffe2a0), emissiveIntensity: 0 });
    (m as THREE.MeshLambertMaterial).userData.night = true;
  } else if (key === 'pc:desktop') {
    // Локальный файл в public: относительный путь работает и на GitHub Pages.
    // Холст хранит исходное соотношение сторон; при ошибке остаётся тёмный экран.
    const [c, g] = canvas(878, 513);
    g.fillStyle = '#102748'; g.fillRect(0, 0, c.width, c.height);
    const texture = toTex(c, false); texCache.set(key, texture);
    if (typeof Image !== 'undefined') {
      const image = new Image();
      image.onload = () => { g.drawImage(image, 0, 0, c.width, c.height); texture.needsUpdate = true; };
      image.src = './media/monitor-desktop.png';
    }
    m = new THREE.MeshBasicMaterial({map:texture});
  } else if (key.startsWith('meme:')) {
    const index=Number(key.slice(5));
    if (!Number.isInteger(index) || index < 0 || index >= MEME_PICTURES.length) m=L({color:0x555555});
    else {
      // Fit the entire image on a square canvas without distorting it. Cached
      // materials share one texture; a failed load leaves a neutral background.
      const [c,g]=canvas(512,512);g.fillStyle='#e7e1d5';g.fillRect(0,0,512,512);
      const texture=toTex(c,false); texCache.set(key,texture);
      if (typeof Image !== 'undefined') {
        const image=new Image();
        image.onload=()=>{const scale=Math.min(512/image.naturalWidth,512/image.naturalHeight);
          const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
          g.drawImage(image,(512-w)/2,(512-h)/2,w,h);texture.needsUpdate=true;};
        image.src=memeUrl(index);
      }
      m=new THREE.MeshBasicMaterial({map:texture});
    }
  } else if (key.startsWith('sign:')) m = new THREE.MeshBasicMaterial({ map: getTex('sign_' + key.slice(5)) });
  else if (key === 'slot:seven' || key === 'slot:star') m = new THREE.MeshBasicMaterial({ map: getTex(key) });
  else if (key === 'beachfade') m = L({ map:getTex('sandfade'), transparent:true, depthWrite:false });
  else if (key.startsWith('tex:')) {
    const k = key.slice(4);
    m = L({ map: getTex(k) });
  } else if (key.startsWith('roadmark:')) {
    // Keep thin paint over the road's own polygon offset, including at a low
    // camera angle, without lifting the markings visibly above the asphalt.
    m = L({ color: key.slice(9), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  } else if (key.startsWith('road:')) {
    const k = key.slice(5);
    // асфальт с процедурной картой: при PBR добавляем шероховатость для отблесков на солнце
    m = GFX.pbr && !k.includes('dirt')
      ? new THREE.MeshStandardMaterial({ map: getTex(k), roughness: 0.94, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
      : L({ map: getTex(k), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  } else if (key === 'foam') m = L({ map: getTex('foam'), transparent: true, depthWrite: false });
  else if (key === 'zebra') m = L({ map: getTex('zebra'), transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false });
  else if (key === 'poolWater') m = GFX.pbr
    ? new THREE.MeshStandardMaterial({ map: getTex('water'), color: 0x75cfe2, emissive: 0x164a58, emissiveIntensity: 0.25, transparent: true, opacity: 0.58, metalness: 0.15, roughness: 0.22, depthWrite: false, side: THREE.DoubleSide })
    : new THREE.MeshPhongMaterial({ map: getTex('water'), color: 0x83d5e5, emissive: 0x10333a, transparent: true, opacity: 0.56, shininess: 90, depthWrite: false, side: THREE.DoubleSide });
  else if (key === 'waterShallow') m = GFX.pbr
    ? new THREE.MeshStandardMaterial({ map: getTex('water'), color: 0x9fd4e0, transparent: true, opacity: 0.30, metalness: 0.2, roughness: 0.2, depthWrite: false })
    : new THREE.MeshPhongMaterial({ map: getTex('water'), color: 0xa8dbe4, transparent: true, opacity: 0.32, shininess: 70, depthWrite: false });
  else if (key === 'waterMid') m = GFX.pbr
    ? new THREE.MeshStandardMaterial({ map: getTex('water'), color: 0x4fa3c4, transparent: true, opacity: 0.55, metalness: 0.3, roughness: 0.14, depthWrite: false })
    : new THREE.MeshPhongMaterial({ map: getTex('water'), color: 0x5aa9c8, transparent: true, opacity: 0.56, shininess: 90, depthWrite: false });
  else if (key === 'waterDeep') m = GFX.pbr
    ? new THREE.MeshStandardMaterial({ map: getTex('water'), color: 0x1d6b93, transparent: true, opacity: 0.84, metalness: 0.4, roughness: 0.08, depthWrite: false })
    : new THREE.MeshPhongMaterial({ map: getTex('water'), color: 0x266f96, transparent: true, opacity: 0.86, shininess: 110, depthWrite: false });
  else if (key === 'water') m = GFX.pbr ? new THREE.MeshStandardMaterial({ map: getTex('water'), color: 0x7fb6d8, transparent: true, opacity: 0.9, metalness: 0.35, roughness: 0.12 }) : new THREE.MeshPhongMaterial({ map: getTex('water'), color: 0x88bbdd, transparent: true, opacity: 0.88, shininess: 80 });
  else m = L({ color: 0xff00ff });
  matCache.set(key, m);
  return m;
}
export function allMaterials() { return matCache; }
export function disposeTextures() {
  texCache.forEach((t) => t.dispose()); texCache.clear();
  matCache.forEach((m) => m.dispose()); matCache.clear();
}
