import * as THREE from 'three';
import { makeNoise, mulberry32, clamp } from './util.js';

const noiseA = makeNoise(7);
const noiseB = makeNoise(99);
let maxAniso = 8;
export function setAniso(a) { maxAniso = a; }

export function cnv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
export function toTex(c, { repeat = [1, 1], srgb = true, clampEdge = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  t.needsUpdate = true;
  return t;
}

// Fill canvas per pixel: fn(x,y,out) -> out=[r,g,b,height]
function pixels(w, h, fn) {
  const c = cnv(w, h), ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const hc = cnv(w, h), hctx = hc.getContext('2d');
  const himg = hctx.createImageData(w, h);
  const out = [0, 0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    out[3] = 128;
    fn(x, y, out);
    const i = (y * w + x) * 4;
    img.data[i] = out[0]; img.data[i + 1] = out[1]; img.data[i + 2] = out[2]; img.data[i + 3] = 255;
    himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = out[3]; himg.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0); hctx.putImageData(himg, 0, 0);
  return { c, hc };
}

export function normalFromHeight(hc, strength = 2) {
  const w = hc.width, h = hc.height;
  const src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const c = cnv(w, h), ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
    const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    const i = (y * w + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function pair(res, repeat, nStrength) {
  return {
    map: toTex(res.c, { repeat }),
    normalMap: toTex(normalFromHeight(res.hc, nStrength), { repeat, srgb: false }),
  };
}

// ------------------------------------------------------------------
// Surface textures
// ------------------------------------------------------------------
export function concreteTiles() {
  // 512px = 2m, tiles 50cm (128px) with joints, light snow dusting
  const rand = mulberry32(5);
  const tileShade = [];
  for (let i = 0; i < 16; i++) tileShade.push(0.85 + rand() * 0.25);
  const r = pixels(512, 512, (x, y, o) => {
    const tx = Math.floor(x / 128), ty = Math.floor(y / 128);
    const lx = x % 128, ly = y % 128;
    const joint = lx < 3 || ly < 3;
    const n = noiseA.fbm(x / 32, y / 32, 16, 5);
    const fine = noiseB.noise(x / 2, y / 2, 256);
    const shade = tileShade[(tx + ty * 4) & 15];
    let v = (120 + n * 70 + fine * 22) * shade;
    const snow = noiseB.fbm(x / 64, y / 64, 8, 4);
    let s = clamp((snow - 0.52) * 4, 0, 1) * 0.55;
    if (joint) { v *= 0.55; s = Math.max(s, 0.6); }
    const g = v * (1 - s) + 235 * s;
    o[0] = g * 0.98; o[1] = g; o[2] = g * 1.03 + s * 10;
    o[3] = joint ? 40 : 150 + fine * 40 + n * 20;
  });
  return pair(r, [1, 1], 3);
}

export function brick() {
  // 512x256 px = 2m x 1m, bricks 25x6.5cm + mortar
  const rand = mulberry32(21);
  const cols = [];
  for (let i = 0; i < 400; i++) {
    const t = rand();
    cols.push([150 + rand() * 50 - (t < 0.1 ? 40 : 0), 55 + rand() * 25, 40 + rand() * 20]);
  }
  const bw = 64, bh = 16;
  const r = pixels(512, 256, (x, y, o) => {
    const row = Math.floor(y / bh);
    const off = (row % 2) * (bw / 2);
    const col = Math.floor((x + off) / bw);
    const lx = (x + off) % bw, ly = y % bh;
    const mortar = lx < 3 || ly < 3;
    const n = noiseA.fbm(x / 16, y / 16, 32, 4);
    const fine = noiseB.noise(x * 0.75, y * 0.75, 384);
    if (mortar) {
      const m = 150 + n * 40;
      o[0] = m; o[1] = m * 0.97; o[2] = m * 0.9; o[3] = 30;
    } else {
      const c = cols[(col * 7 + row * 13) % 400];
      const k = 0.8 + n * 0.35 + fine * 0.15;
      o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k;
      o[3] = 170 + fine * 50;
    }
  });
  return pair(r, [1, 1], 4);
}

export function plaster(base = [226, 214, 180]) {
  const r = pixels(256, 256, (x, y, o) => {
    const n = noiseA.fbm(x / 16, y / 16, 16, 5);
    const f = noiseB.noise(x, y, 256);
    const k = 0.82 + n * 0.25 + f * 0.06;
    o[0] = base[0] * k; o[1] = base[1] * k; o[2] = base[2] * k; o[3] = 128 + n * 60 + f * 30;
  });
  return pair(r, [1, 1], 1.5);
}

export function ballast() {
  const W = 512;
  const c = cnv(W, W), ctx = c.getContext('2d');
  const hc = cnv(W, W), hctx = hc.getContext('2d');
  ctx.fillStyle = '#3a3836'; ctx.fillRect(0, 0, W, W);
  hctx.fillStyle = '#000'; hctx.fillRect(0, 0, W, W);
  const rand = mulberry32(3);
  for (let i = 0; i < 4200; i++) {
    const x = rand() * W, y = rand() * W, s = 3 + rand() * 7;
    const g = 70 + rand() * 80;
    const tint = rand() < 0.3 ? [g * 1.05, g * 0.95, g * 0.85] : [g, g, g * 1.02];
    const sy = s * (0.6 + rand() * 0.3), rot = rand() * 3;
    for (const ox of [-W, 0, W]) for (const oy of [-W, 0, W]) {
      const px = x + ox, py = y + oy;
      if (px < -12 || px > W + 12 || py < -12 || py > W + 12) continue;
      ctx.fillStyle = `rgb(${tint[0] | 0},${tint[1] | 0},${tint[2] | 0})`;
      ctx.beginPath(); ctx.ellipse(px, py, s, sy, rot, 0, 7); ctx.fill();
      const hg = hctx.createRadialGradient(px, py, 0, px, py, s);
      hg.addColorStop(0, '#fff'); hg.addColorStop(1, '#000');
      hctx.fillStyle = hg; hctx.beginPath(); hctx.arc(px, py, s, 0, 7); hctx.fill();
    }
  }
  const img = ctx.getImageData(0, 0, W, W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const s = clamp((noiseB.fbm(x / 64, y / 64, 8, 5) - 0.5) * 3.2, 0, 0.85);
    const i = (y * W + x) * 4;
    img.data[i] = img.data[i] * (1 - s) + 230 * s;
    img.data[i + 1] = img.data[i + 1] * (1 - s) + 236 * s;
    img.data[i + 2] = img.data[i + 2] * (1 - s) + 245 * s;
  }
  ctx.putImageData(img, 0, 0);
  return { map: toTex(c), normalMap: toTex(normalFromHeight(hc, 5), { srgb: false }) };
}

export function snow() {
  const r = pixels(512, 512, (x, y, o) => {
    const n = noiseA.fbm(x / 64, y / 64, 8, 6);
    const f = noiseB.noise(x / 2, y / 2, 256);
    const v = 222 + n * 30 + f * 6;
    o[0] = v * 0.97; o[1] = v * 0.985; o[2] = Math.min(255, v * 1.03);
    o[3] = n * 200 + f * 20;
  });
  return pair(r, [1, 1], 2);
}

export function wood(base = [120, 78, 45], planks = 4, vertical = false) {
  const rand = mulberry32(11);
  const shades = Array.from({ length: planks }, () => 0.8 + rand() * 0.35);
  const r = pixels(256, 256, (x, y, o) => {
    const a = vertical ? x : y, b = vertical ? y : x;
    const p = Math.floor(a / (256 / planks));
    const la = a % (256 / planks);
    const gap = la < 2;
    const grain = noiseA.noise(b / 32, a / 2 + p * 13, 8) * 0.6 + noiseB.noise(b / 8, a / 1.2, 32) * 0.4;
    const k = shades[p] * (0.75 + grain * 0.45) * (gap ? 0.35 : 1);
    o[0] = base[0] * k; o[1] = base[1] * k; o[2] = base[2] * k; o[3] = gap ? 0 : 120 + grain * 80;
  });
  return pair(r, [1, 1], 2);
}

export function corrugated(color = [80, 90, 85]) {
  const r = pixels(256, 256, (x, y, o) => {
    const wave = Math.sin(x / 256 * Math.PI * 2 * 16) * 0.5 + 0.5;
    const n = noiseA.fbm(x / 32, y / 32, 8, 4);
    const rust = clamp((noiseB.fbm(x / 51.2, y / 25.6, 5, 4) - 0.55) * 4, 0, 1);
    const k = 0.7 + wave * 0.35 + n * 0.15;
    o[0] = (color[0] * (1 - rust) + 120 * rust) * k; o[1] = (color[1] * (1 - rust) + 60 * rust) * k; o[2] = (color[2] * (1 - rust) + 35 * rust) * k;
    o[3] = wave * 255;
  });
  return pair(r, [1, 1], 3);
}

export function snowyRoof() {
  const r = pixels(512, 512, (x, y, o) => {
    const row = Math.floor(y / 32); const off = (row % 2) * 16;
    const lx = (x + off) % 32, ly = y % 32;
    const edge = ly > 28 || lx < 2;
    const n = noiseA.fbm(x / 64, y / 64, 8, 5);
    const slate = (55 + n * 30) * (edge ? 0.6 : 1);
    const s = clamp((noiseB.fbm(x / 128, y / 128, 4, 5) - 0.36) * 3.5, 0, 1);
    const sv = 225 + n * 25;
    o[0] = slate * (1 - s) + sv * s * 0.97; o[1] = slate * 1.05 * (1 - s) + sv * s * 0.985; o[2] = slate * 1.15 * (1 - s) + sv * s;
    o[3] = (edge ? 60 : 140) * (1 - s) + (180 + n * 60) * s;
  });
  return pair(r, [1, 1], 3);
}

export function concreteFence() {
  // Classic Polish concrete panel fence: 512x512 = 2m x 2m (4 panels of 0.5m)
  const r = pixels(512, 512, (x, y, o) => {
    const py = y % 128, px = x;
    const inBorder = py < 10 || py > 118 || px < 10 || px > 502;
    const cx = (px - 10) % 41, cy = (py - 10) % 27;
    const raised = !inBorder && cx > 4 && cx < 37 && cy > 4 && cy < 23;
    const n = noiseA.fbm(x / 32, y / 32, 16, 5);
    const stain = clamp((noiseB.fbm(x / 85.33, y / 128, 6, 4) - 0.45) * 2.5, 0, 1);
    let v = (140 + n * 50) * (raised ? 1.05 : 0.9) * (1 - stain * 0.35);
    if (py < 3 || py > 125) v *= 0.4;
    o[0] = v; o[1] = v * 0.99; o[2] = v * 0.95;
    o[3] = raised ? 200 : (inBorder ? 150 : 60);
  });
  return pair(r, [1, 1], 3);
}

export function graffitiTex(text, fill, stroke, seed = 1) {
  const c = cnv(512, 256), ctx = c.getContext('2d');
  const rand = mulberry32(seed);
  ctx.translate(256, 140); ctx.rotate((rand() - 0.5) * 0.15);
  ctx.font = 'italic 900 92px Impact, "Arial Black", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 22; ctx.strokeStyle = '#101010'; ctx.strokeText(text, 0, 0);
  ctx.lineWidth = 9; ctx.strokeStyle = stroke; ctx.strokeText(text, 0, 0);
  const g = ctx.createLinearGradient(0, -50, 0, 50); g.addColorStop(0, fill); g.addColorStop(1, '#222');
  ctx.fillStyle = g; ctx.fillText(text, 0, 0);
  for (let i = 0; i < 40; i++) { ctx.fillStyle = `rgba(255,255,255,${rand() * 0.6})`; ctx.fillRect((rand() - 0.5) * 420, (rand() - 0.5) * 120, 2, 2); }
  return toTex(c, { clampEdge: true });
}

export function radialGlow(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.25)', size = 256) {
  const c = cnv(size, size), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner); g.addColorStop(0.25, mid); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  return toTex(c, { clampEdge: true });
}

export function flareTex() {
  const s = 256, c = cnv(s, s), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.08, 'rgba(255,250,235,0.9)');
  g.addColorStop(0.25, 'rgba(255,230,180,0.18)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
  ctx.globalCompositeOperation = 'lighter';
  const hg = ctx.createLinearGradient(0, 0, s, 0);
  hg.addColorStop(0, 'rgba(255,255,255,0)'); hg.addColorStop(0.5, 'rgba(255,240,220,0.35)'); hg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hg; ctx.fillRect(0, s / 2 - 2, s, 4);
  return toTex(c, { clampEdge: true });
}

// ------------------------------------------------------------------
// Signs & graphics
// ------------------------------------------------------------------
export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export function stationSign(name = 'NOWY SĄCZ', w = 1024, h = 192) {
  const c = cnv(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = '#0f2a5c'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 10; ctx.strokeRect(14, 14, w - 28, h - 28);
  ctx.fillStyle = '#fff'; ctx.font = `bold ${h * 0.5}px "Segoe UI", Arial, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(name, w / 2, h / 2 + 4);
  return toTex(c, { clampEdge: true });
}

export function buildingLetters(name = 'NOWY SĄCZ') {
  const w = 1024, h = 128, c = cnv(w, h), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.font = 'bold 96px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff4d6'; ctx.fillText(name.split('').join(String.fromCharCode(8202)), w / 2, h / 2 + 6);
  return toTex(c, { clampEdge: true });
}

export function peronSign(peron, tor) {
  const w = 512, h = 256, c = cnv(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = '#0f2a5c'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = 'bold 150px "Segoe UI", Arial'; ctx.fillText(peron, 130, 145);
  ctx.font = '600 44px "Segoe UI", Arial'; ctx.fillText('peron', 130, 45);
  ctx.fillRect(255, 30, 4, 196);
  ctx.font = '600 44px "Segoe UI", Arial'; ctx.fillText('tor', 385, 45);
  ctx.font = 'bold 150px "Segoe UI", Arial'; ctx.fillText(tor, 385, 145);
  return toTex(c, { clampEdge: true });
}

export function infoSign(text, sub, icon = '→', bg = '#0f2a5c') {
  const w = 512, h = 128, c = cnv(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
  ctx.font = 'bold 72px "Segoe UI", Arial'; ctx.textAlign = 'center'; ctx.fillText(icon, 64, 66);
  ctx.textAlign = 'left'; ctx.font = 'bold 46px "Segoe UI", Arial'; ctx.fillText(text, 125, sub ? 48 : 66);
  if (sub) { ctx.font = 'italic 30px "Segoe UI", Arial'; ctx.fillStyle = '#c8d4ee'; ctx.fillText(sub, 127, 96); }
  return toTex(c, { clampEdge: true });
}

export function warningSign() {
  // W6-like whistle sign: black/white
  const w = 128, h = 128, c = cnv(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#111'; ctx.lineWidth = 10; ctx.strokeRect(5, 5, w - 10, h - 10);
  ctx.fillStyle = '#111'; ctx.font = 'bold 90px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('W', w / 2, h / 2 + 4);
  return toTex(c, { clampEdge: true });
}

export function clockFace() {
  const s = 512, c = cnv(s, s), ctx = c.getContext('2d');
  ctx.fillStyle = '#f6f1e4'; ctx.beginPath(); ctx.arc(s / 2, s / 2, s / 2, 0, 7); ctx.fill();
  ctx.lineWidth = 18; ctx.strokeStyle = '#222'; ctx.beginPath(); ctx.arc(s / 2, s / 2, s / 2 - 10, 0, 7); ctx.stroke();
  ctx.fillStyle = '#111';
  for (let i = 0; i < 60; i++) {
    const a = i / 60 * Math.PI * 2, big = i % 5 === 0;
    ctx.save(); ctx.translate(s / 2, s / 2); ctx.rotate(a);
    ctx.fillRect(-(big ? 7 : 2.5), -s / 2 + 28, big ? 14 : 5, big ? 40 : 16);
    ctx.restore();
  }
  ctx.font = 'bold 54px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const rom = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    ctx.fillText(rom[i], s / 2 + Math.sin(a) * 168, s / 2 - Math.cos(a) * 168);
  }
  ctx.font = 'italic 22px Georgia'; ctx.fillText('PKP', s / 2, s / 2 + 90);
  return toTex(c, { clampEdge: true });
}

const archPath = (ctx, w, h, inset) => {
  ctx.beginPath(); ctx.moveTo(inset, h - 6); ctx.lineTo(inset, w / 2);
  ctx.arc(w / 2, w / 2, w / 2 - inset, Math.PI, 0); ctx.lineTo(w - inset, h - 6); ctx.closePath();
};

export function archWindow(lit = true, seed = 1) {
  const w = 128, h = 256, c = cnv(w, h), ctx = c.getContext('2d');
  const rand = mulberry32(seed);
  // stone surround (alpha outside the arch)
  ctx.fillStyle = '#d9cba2'; ctx.beginPath(); ctx.moveTo(0, h); ctx.lineTo(0, w / 2); ctx.arc(w / 2, w / 2, w / 2, Math.PI, 0); ctx.lineTo(w, h); ctx.fill();
  ctx.fillStyle = '#c4b285'; ctx.fillRect(w / 2 - 10, 0, 20, 20);
  ctx.save(); archPath(ctx, w, h, 9); ctx.clip();
  if (lit) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    const warm = rand() < 0.5;
    g.addColorStop(0, warm ? '#ffd690' : '#ffe8b8'); g.addColorStop(1, warm ? '#e8902e' : '#f2b25a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(120,50,15,0.45)';
    if (rand() < 0.7) { ctx.fillRect(0, 40, 24, h); ctx.fillRect(w - 24, 40, 24, h); }
    ctx.fillStyle = 'rgba(60,30,10,0.45)';
    if (rand() < 0.5) ctx.fillRect(28, 175, 72, 80);
    if (rand() < 0.3) { ctx.beginPath(); ctx.arc(70, 150, 14, 0, 7); ctx.fill(); ctx.fillRect(56, 162, 28, 90); }
    ctx.fillStyle = 'rgba(255,255,235,0.95)'; ctx.beginPath(); ctx.arc(w / 2, 50, 8, 0, 7); ctx.fill();
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#1b2333'); g.addColorStop(1, '#0d1018');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(140,170,220,0.15)'; ctx.beginPath(); ctx.moveTo(20, h); ctx.lineTo(70, 40); ctx.lineTo(90, 40); ctx.lineTo(40, h); ctx.fill();
  }
  ctx.restore();
  ctx.strokeStyle = '#3a2a1c'; ctx.lineWidth = 6; archPath(ctx, w, h, 9); ctx.stroke();
  ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(w / 2, 12); ctx.lineTo(w / 2, h - 6);
  ctx.moveTo(9, 64); ctx.lineTo(w - 9, 64); ctx.moveTo(9, 160); ctx.lineTo(w - 9, 160); ctx.stroke();
  ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(9, 112); ctx.lineTo(w - 9, 112); ctx.moveTo(9, 210); ctx.lineTo(w - 9, 210); ctx.stroke();
  ctx.fillStyle = '#c9b88a'; ctx.fillRect(0, h - 8, w, 8);
  const map = toTex(c, { clampEdge: true });
  const em = cnv(w, h), e = em.getContext('2d');
  e.fillStyle = '#000'; e.fillRect(0, 0, w, h);
  if (lit) {
    e.save(); archPath(e, w, h, 12); e.clip(); e.drawImage(c, 0, 0); e.restore();
  }
  return { map, emissiveMap: toTex(em, { clampEdge: true }) };
}

export function doorTex() {
  const w = 256, h = 512, c = cnv(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = '#d9cba2'; ctx.fillRect(0, 0, w, h);
  const doorPath = () => { ctx.beginPath(); ctx.moveTo(14, h); ctx.lineTo(14, 128); ctx.arc(w / 2, 128, w / 2 - 14, Math.PI, 0); ctx.lineTo(w - 14, h); ctx.closePath(); };
  doorPath(); ctx.fillStyle = '#4a2c18'; ctx.fill();
  ctx.save(); doorPath(); ctx.clip();
  const g = ctx.createLinearGradient(0, 0, 0, 200); g.addColorStop(0, '#ffd27a'); g.addColorStop(1, '#f0a040');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, 200);
  ctx.strokeStyle = '#4a2c18'; ctx.lineWidth = 5;
  for (let i = 0; i < 7; i++) { const a = Math.PI + i / 6 * Math.PI; ctx.beginPath(); ctx.moveTo(w / 2, 200); ctx.lineTo(w / 2 + Math.cos(a) * 200, 200 + Math.sin(a) * 200); ctx.stroke(); }
  ctx.fillStyle = '#4a2c18'; ctx.fillRect(0, 196, w, 14);
  for (const x of [24, 132]) {
    ctx.fillStyle = '#5b3720'; ctx.fillRect(x, 214, 100, 290);
    ctx.fillStyle = '#ffcf80'; ctx.fillRect(x + 14, 230, 72, 150);
    ctx.strokeStyle = '#5b3720'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x + 50, 230); ctx.lineTo(x + 50, 380); ctx.stroke();
    ctx.strokeStyle = '#3d2414'; ctx.strokeRect(x + 14, 400, 72, 90);
    ctx.fillStyle = '#c9a54a'; ctx.fillRect(x + (x < 100 ? 88 : 6), 380, 6, 30);
  }
  ctx.restore();
  const map = toTex(c, { clampEdge: true });
  const e = cnv(w, h), ectx = e.getContext('2d');
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, w, h);
  ectx.save(); ectx.beginPath(); ectx.moveTo(14, 196); ectx.lineTo(14, 128); ectx.arc(w / 2, 128, w / 2 - 14, Math.PI, 0); ectx.lineTo(w - 14, 196); ectx.closePath(); ectx.clip();
  ectx.drawImage(c, 0, 0); ectx.restore();
  for (const x of [24, 132]) { ectx.fillStyle = '#c08040'; ectx.fillRect(x + 14, 230, 72, 150); }
  return { map, emissiveMap: toTex(e, { clampEdge: true }) };
}

export function valanceTex() {
  // decorative wooden fretwork ("lambrekin"), alpha cutout
  const w = 256, h = 128, c = cnv(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = '#e8dfc6';
  const boardW = 32;
  for (let i = 0; i < w / boardW; i++) {
    const x = i * boardW;
    ctx.beginPath();
    ctx.moveTo(x, 0); ctx.lineTo(x + boardW, 0); ctx.lineTo(x + boardW, 70);
    ctx.quadraticCurveTo(x + boardW, 100, x + boardW / 2, 124);
    ctx.quadraticCurveTo(x, 100, x, 70); ctx.closePath(); ctx.fill();
  }
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < w / boardW; i++) {
    const x = i * boardW + boardW / 2;
    ctx.beginPath(); ctx.arc(x, 58, 7, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x, 78); ctx.lineTo(x + 5, 90); ctx.lineTo(x, 102); ctx.lineTo(x - 5, 90); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#2f5a3a'; ctx.fillRect(0, 0, w, 16);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let i = 0; i < w / boardW; i++) ctx.fillRect(i * boardW, 16, 2, 90);
  return toTex(c);
}

export function poster(kind) {
  const w = 256, h = 384, c = cnv(w, h), ctx = c.getContext('2d');
  ctx.textAlign = 'center';
  if (kind === 0) {
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#1d3f7a'); g.addColorStop(0.6, '#8fb4e6'); g.addColorStop(1, '#ffffff');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f4f7ff'; ctx.beginPath(); ctx.moveTo(0, 270); ctx.lineTo(70, 170); ctx.lineTo(120, 220); ctx.lineTo(180, 130); ctx.lineTo(256, 240); ctx.lineTo(256, 384); ctx.lineTo(0, 384); ctx.fill();
    ctx.fillStyle = '#1f4a2c';
    for (let i = 0; i < 9; i++) { const x = 15 + i * 28, y = 300 + (i % 3) * 12; ctx.beginPath(); ctx.moveTo(x, y - 50); ctx.lineTo(x + 14, y); ctx.lineTo(x - 14, y); ctx.fill(); }
    ctx.fillStyle = '#fff'; ctx.font = 'bold 34px Georgia'; ctx.fillText('KRYNICA', w / 2, 60); ctx.fillText('ZDRÓJ', w / 2, 98);
    ctx.font = 'italic 18px Georgia'; ctx.fillText('perła polskich uzdrowisk', w / 2, 125);
    ctx.fillStyle = '#c4122f'; ctx.fillRect(0, h - 40, w, 40); ctx.fillStyle = '#fff'; ctx.font = 'bold 16px Arial'; ctx.fillText('Pociągiem w góry — taniej!', w / 2, h - 15);
  } else if (kind === 1) {
    ctx.fillStyle = '#16120f'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d8b46a'; ctx.font = 'italic 22px Georgia'; ctx.fillText('Filharmonia', w / 2, 40);
    ctx.font = 'bold 44px Georgia'; ctx.fillText('CHOPIN', w / 2, 92);
    ctx.font = '18px Georgia'; ctx.fillText('Preludia · Nokturny · Mazurki', w / 2, 122);
    for (let i = 0; i < 14; i++) { ctx.fillStyle = '#f2ecdc'; ctx.fillRect(18 + i * 16, 180, 14, 120); }
    for (const i of [0, 1, 3, 4, 5, 7, 8, 10, 11, 12]) { ctx.fillStyle = '#111'; ctx.fillRect(18 + i * 16 + 10, 180, 10, 72); }
    ctx.fillStyle = '#d8b46a'; ctx.font = 'bold 20px Georgia'; ctx.fillText('19 GRUDNIA · 19:00', w / 2, 340);
    ctx.font = '14px Georgia'; ctx.fillText('Bilety w kasie dworca', w / 2, 362);
  } else if (kind === 2) {
    const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#ffb000'); g.addColorStop(1, '#e2361b');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 40px Arial'; ctx.fillText('ŚWIĘTA', w / 2, 70); ctx.fillText('W DOMU', w / 2, 115);
    ctx.font = '20px Arial'; ctx.fillText('Bilet rodzinny -30%', w / 2, 150);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(20, 300); ctx.lineTo(236, 300); ctx.stroke();
    ctx.fillStyle = '#fff'; roundRect(ctx, 40, 230, 176, 60, 14); ctx.fill();
    ctx.fillStyle = '#e2361b'; for (let i = 0; i < 5; i++) ctx.fillRect(56 + i * 32, 242, 22, 20);
    ctx.fillStyle = '#333'; for (const x of [70, 110, 150, 190]) { ctx.beginPath(); ctx.arc(x, 294, 9, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#fff'; for (let i = 0; i < 30; i++) { ctx.beginPath(); ctx.arc((i * 73) % w, (i * 151) % 210 + 160, 2.5, 0, 7); ctx.fill(); }
    ctx.font = 'bold 18px Arial'; ctx.fillText('KOLEJ NA ŚWIĘTA', w / 2, 350);
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#f6c08b'); g.addColorStop(0.5, '#c9649a'); g.addColorStop(1, '#2b2a5c');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#3a2f6b'; ctx.beginPath(); ctx.moveTo(0, 300); ctx.lineTo(60, 200); ctx.lineTo(100, 240); ctx.lineTo(160, 150); ctx.lineTo(210, 230); ctx.lineTo(256, 190); ctx.lineTo(256, 384); ctx.lineTo(0, 384); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(160, 150); ctx.lineTo(178, 178); ctx.lineTo(160, 172); ctx.lineTo(145, 175); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 46px Georgia'; ctx.fillText('TATRY', w / 2, 80);
    ctx.font = 'italic 18px Georgia'; ctx.fillText('zimowa przygoda', w / 2, 108);
    ctx.font = 'bold 16px Arial'; ctx.fillText('Nowy Sącz → Zakopane', w / 2, 350);
  }
  return toTex(c, { clampEdge: true });
}

export function kioskTex() {
  const w = 512, h = 128, c = cnv(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = '#1b3f8f'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 86px "Arial Black", Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('RUCH', w / 2, h / 2 + 4);
  ctx.fillStyle = '#e6252e'; ctx.fillRect(0, h - 14, w, 14);
  return toTex(c, { clampEdge: true });
}

export function kioskWindow() {
  const w = 256, h = 256, c = cnv(w, h), ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#fff2cf'); g.addColorStop(1, '#f2c27a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  const rand = mulberry32(42);
  const cols = ['#c4122f', '#1b3f8f', '#f2d200', '#2a8a3a', '#ffffff', '#ff7a00', '#7a2a8a'];
  for (let r = 0; r < 3; r++) for (let i = 0; i < 6; i++) {
    const x = 6 + i * 41, y = 10 + r * 80;
    ctx.fillStyle = cols[Math.floor(rand() * cols.length)]; ctx.fillRect(x, y, 36, 52);
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x + 3, y + 4, 30, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillRect(x + 4, y + 18, 20, 18);
  }
  ctx.strokeStyle = '#333'; ctx.lineWidth = 6; ctx.strokeRect(0, 0, w, h); ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke();
  return toTex(c, { clampEdge: true });
}

// ------------------------------------------------------------------
// Departure board (LED, updated live)
// ------------------------------------------------------------------
export class DepartureBoard {
  constructor() {
    this.c = cnv(1024, 320);
    this.ctx = this.c.getContext('2d');
    this.tex = toTex(this.c, { clampEdge: true });
    this.dot = cnv(4, 4);
    const d = this.dot.getContext('2d'); d.fillStyle = 'rgba(0,0,0,0.55)'; d.fillRect(0, 0, 4, 4); d.clearRect(0, 0, 3, 3);
    this.dotPat = null;
    this.rows = [];
    this.scroll = 0;
  }
  setRows(rows) { this.rows = rows; }
  draw(now, info = '') {
    const ctx = this.ctx, W = 1024, H = 320;
    ctx.fillStyle = '#050505'; ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 36px Consolas, "Courier New", monospace';
    ctx.textAlign = 'left'; ctx.fillText('ODJAZDY', 20, 30);
    ctx.fillStyle = '#9aa6ff'; ctx.font = 'italic 24px Consolas, monospace'; ctx.fillText('Departures', 190, 32);
    const t = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    ctx.textAlign = 'right'; ctx.fillStyle = '#ffffff'; ctx.font = 'bold 36px Consolas, monospace'; ctx.fillText(t, W - 20, 30);
    ctx.fillStyle = '#2a2a2a'; ctx.fillRect(10, 58, W - 20, 2);
    ctx.font = '20px Consolas, monospace'; ctx.fillStyle = '#888'; ctx.textAlign = 'left';
    ctx.fillText('godz.', 20, 76); ctx.fillText('pociąg', 120, 76); ctx.fillText('do / destination', 290, 76); ctx.fillText('tor', 760, 76); ctx.fillText('uwagi', 840, 76);
    ctx.font = 'bold 30px Consolas, monospace';
    this.rows.slice(0, 4).forEach((r, i) => {
      const y = 112 + i * 44;
      ctx.fillStyle = '#ffb000';
      ctx.fillText(r.time, 20, y); ctx.fillText(r.train, 120, y); ctx.fillText(r.dest, 290, y); ctx.fillText(r.track, 770, y);
      if (r.note) { ctx.fillStyle = r.noteColor || '#ff5040'; if (!r.blink || now.getMilliseconds() < 600) ctx.fillText(r.note, 840, y); }
    });
    ctx.fillStyle = '#1a0f00'; ctx.fillRect(10, 284, W - 20, 30);
    ctx.save(); ctx.beginPath(); ctx.rect(10, 284, W - 20, 30); ctx.clip();
    ctx.fillStyle = '#ffb000'; ctx.font = '24px Consolas, monospace'; ctx.textAlign = 'left';
    const msg = info || 'Prosimy nie pozostawiać bagażu bez opieki  •  Please do not leave luggage unattended  •  Wesołych Świąt!  •  ';
    const mw = ctx.measureText(msg).width;
    this.scroll = (this.scroll + 3) % mw;
    ctx.fillText(msg, 10 - this.scroll, 300); ctx.fillText(msg, 10 - this.scroll + mw, 300);
    ctx.restore();
    if (!this.dotPat) this.dotPat = ctx.createPattern(this.dot, 'repeat');
    ctx.fillStyle = this.dotPat; ctx.fillRect(0, 0, W, H);
    this.tex.needsUpdate = true;
  }
}

// ------------------------------------------------------------------
// Vending machine graphics
// ------------------------------------------------------------------
export function vendingHeader(title, sub, c1, c2) {
  const w = 512, h = 128, c = cnv(w, h), ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, w, 0); g.addColorStop(0, c1); g.addColorStop(1, c2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.beginPath(); ctx.ellipse(w * 0.8, -20, 200, 90, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = 'bold 64px "Segoe UI", Arial'; ctx.fillText(title, w / 2, 54);
  ctx.font = 'italic 26px "Segoe UI", Arial'; ctx.fillText(sub, w / 2, 102);
  return toTex(c, { clampEdge: true });
}

export function vendingSide(kind) {
  const w = 256, h = 512, c = cnv(w, h), ctx = c.getContext('2d');
  ctx.textAlign = 'center';
  if (kind === 'drinks') {
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0a6ab8'); g.addColorStop(1, '#03315e');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 40; i++) { ctx.fillStyle = `rgba(255,255,255,${0.05 + (i % 5) * 0.03})`; ctx.beginPath(); ctx.arc((i * 61) % w, (i * 97) % h, 4 + (i % 7) * 3, 0, 7); ctx.fill(); }
    ctx.save(); ctx.translate(140, 330); ctx.rotate(-0.2);
    ctx.fillStyle = 'rgba(220,240,255,0.9)'; roundRect(ctx, -30, -150, 60, 230, 20); ctx.fill();
    ctx.fillStyle = '#0a6ab8'; ctx.fillRect(-30, -60, 60, 50); ctx.fillStyle = '#fff'; ctx.font = 'bold 14px Arial'; ctx.fillText('GÓRSKA', 0, -40); ctx.fillText('WODA', 0, -22);
    ctx.fillStyle = '#e8352d'; ctx.fillRect(-14, -175, 28, 26);
    ctx.restore();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 40px "Segoe UI"'; ctx.fillText('Orzeźwienie', w / 2, 70); ctx.font = '26px "Segoe UI"'; ctx.fillText('prosto z gór', w / 2, 104);
  } else if (kind === 'snack') {
    ctx.fillStyle = '#e8a10f'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#6b3410';
    for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.ellipse(70 + (i % 2) * 110, 170 + i * 55, 40, 22, 0.4, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#fff'; ctx.font = 'bold 44px "Segoe UI"'; ctx.fillText('Mniam!', w / 2, 80);
    ctx.font = '22px "Segoe UI"'; ctx.fillText('wafelki · batony · chipsy', w / 2, 112);
  } else if (kind === 'coffee') {
    ctx.fillStyle = '#2b1810'; ctx.fillRect(0, 0, w, h);
    const g = ctx.createRadialGradient(128, 300, 10, 128, 300, 200); g.addColorStop(0, '#8a4a20'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f4e7d0'; ctx.font = 'italic bold 44px Georgia'; ctx.fillText('Kawa', w / 2, 90); ctx.font = 'italic 24px Georgia'; ctx.fillText('na dobry początek', w / 2, 124);
  } else {
    ctx.fillStyle = '#e5e8ec'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#c4122f'; ctx.fillRect(0, 0, w, 90);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 40px "Segoe UI"'; ctx.fillText('BILETY', w / 2, 58);
    ctx.fillStyle = '#1b3f8f'; ctx.font = 'bold 22px "Segoe UI"'; ctx.fillText('Kupuj bez kolejki', w / 2, 140);
    ctx.font = '18px "Segoe UI"'; ctx.fillStyle = '#333'; ctx.fillText('karta · BLIK · gotówka', w / 2, 170);
  }
  return toTex(c, { clampEdge: true });
}

export function coffeePanel() {
  const w = 512, h = 1024, c = cnv(w, h), ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#3b2316'); g.addColorStop(1, '#120a06');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.save(); ctx.translate(256, 330);
  const cg = ctx.createRadialGradient(0, -40, 10, 0, 0, 260); cg.addColorStop(0, 'rgba(255,190,110,0.5)'); cg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = cg; ctx.fillRect(-256, -300, 512, 600);
  ctx.fillStyle = '#f6f0e6'; ctx.beginPath(); ctx.moveTo(-110, -40); ctx.lineTo(110, -40); ctx.lineTo(85, 110); ctx.quadraticCurveTo(0, 140, -85, 110); ctx.closePath(); ctx.fill();
  ctx.lineWidth = 18; ctx.strokeStyle = '#f6f0e6'; ctx.beginPath(); ctx.arc(118, 20, 34, -1.2, 1.4); ctx.stroke();
  ctx.fillStyle = '#6b3a1c'; ctx.beginPath(); ctx.ellipse(0, -40, 110, 22, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#c8935a'; ctx.beginPath(); ctx.ellipse(0, -40, 70, 12, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  for (const x of [-40, 0, 40]) { ctx.beginPath(); ctx.moveTo(x, -80); ctx.bezierCurveTo(x - 30, -120, x + 30, -150, x, -200); ctx.stroke(); }
  ctx.fillStyle = '#e8ddc8'; ctx.beginPath(); ctx.ellipse(0, 128, 160, 22, 0, 0, 7); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#f4e7d0'; ctx.textAlign = 'center'; ctx.font = 'bold 96px Georgia'; ctx.fillText('KAWA', 256, 100);
  ctx.font = 'italic 34px Georgia'; ctx.fillText('gorąca · świeżo mielona', 256, 145);
  const items = [['Espresso', '5,00 zł'], ['Kawa czarna', '4,50 zł'], ['Cappuccino', '6,00 zł'], ['Latte', '6,50 zł'], ['Czekolada', '5,50 zł'], ['Herbata', '3,50 zł']];
  items.forEach(([n, p], i) => {
    const y = 560 + i * 62;
    ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.fillRect(30, y - 30, 452, 54);
    ctx.fillStyle = '#ffd27a'; ctx.beginPath(); ctx.arc(60, y - 3, 14, 0, 7); ctx.fill();
    ctx.fillStyle = '#3b2316'; ctx.font = 'bold 18px Arial'; ctx.textAlign = 'center'; ctx.fillText(String(i + 1), 60, y + 3);
    ctx.font = '34px "Segoe UI", Arial'; ctx.textAlign = 'left'; ctx.fillStyle = '#f4e7d0'; ctx.fillText(n, 90, y + 8);
    ctx.textAlign = 'right'; ctx.fillStyle = '#ffd27a'; ctx.fillText(p, 470, y + 8);
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = '#111'; roundRect(ctx, 130, 945, 252, 60, 8); ctx.fill();
  ctx.fillStyle = '#39ff7a'; ctx.font = '28px Consolas, monospace'; ctx.fillText('WYBIERZ NAPÓJ', 256, 985);
  return toTex(c, { clampEdge: true });
}

export function ticketScreen(state = 0) {
  const w = 256, h = 192, c = cnv(w, h);
  drawTicketScreen(c, state);
  return c;
}
export function drawTicketScreen(c, state = 0) {
  const w = c.width, h = c.height, ctx = c.getContext('2d');
  ctx.fillStyle = '#f2f4f8'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#c4122f'; ctx.fillRect(0, 0, w, 28);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 16px "Segoe UI"'; ctx.textAlign = 'left'; ctx.fillText('Biletomat', 8, 19);
  ctx.textAlign = 'right'; ctx.font = '13px "Segoe UI"'; ctx.fillText('PL | EN | DE', w - 8, 19);
  ctx.textAlign = 'center'; ctx.fillStyle = '#1b3f8f';
  if (state === 0) {
    ctx.font = 'bold 17px "Segoe UI"'; ctx.fillText('Wybierz stację docelową', w / 2, 52);
    const st = ['Kraków Gł.', 'Krynica-Zdrój', 'Tarnów', 'Muszyna'];
    st.forEach((s, i) => {
      const x = 10 + (i % 2) * 122, y = 66 + Math.floor(i / 2) * 50;
      ctx.fillStyle = '#1b3f8f'; roundRect(ctx, x, y, 114, 42, 6); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 14px "Segoe UI"'; ctx.fillText(s, x + 57, y + 26);
    });
    ctx.fillStyle = '#555'; ctx.font = '12px "Segoe UI"'; ctx.fillText('Dotknij ekranu, aby rozpocząć', w / 2, 182);
  } else {
    ctx.font = 'bold 18px "Segoe UI"'; ctx.fillText(state >= 1 ? 'Odbierz bilet' : 'Drukowanie biletu…', w / 2, 80);
    ctx.fillStyle = '#ddd'; ctx.fillRect(30, 110, 196, 16); ctx.fillStyle = '#2a8a3a'; ctx.fillRect(30, 110, 196 * Math.min(1, state), 16);
    ctx.fillStyle = '#333'; ctx.font = '13px "Segoe UI"'; ctx.fillText('Nowy Sącz → Krynica-Zdrój', w / 2, 155);
    ctx.fillText('Bilet normalny · 14,20 zł', w / 2, 174);
  }
}

export function snackAtlas() {
  const w = 512, h = 128, c = cnv(w, h), ctx = c.getContext('2d');
  const prods = [['#c4122f', '#fff', 'PRINCE'], ['#f2d200', '#3a1d00', 'WAFLE'], ['#1b3f8f', '#fff', 'CHIPSY'], ['#5a2a10', '#ffd27a', 'BATON'],
    ['#2a8a3a', '#fff', 'PALUSZKI'], ['#ff7a00', '#fff', 'KRAKERSY'], ['#7a2a8a', '#fff', 'ŻELKI'], ['#e8e2d0', '#a01010', 'PIERNIK']];
  prods.forEach(([bg, fg, t], i) => {
    const x = i * 64;
    ctx.fillStyle = bg; ctx.fillRect(x, 0, 64, h);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(x, 0, 64, 18);
    ctx.save(); ctx.translate(x + 32, h / 2 + 8);
    ctx.fillStyle = fg; ctx.font = 'bold 13px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, 0, 0);
    ctx.restore();
  });
  return toTex(c, { clampEdge: true });
}

// ------------------------------------------------------------------
// Train (EN57) livery
// ------------------------------------------------------------------
export const CAR_L = 21.0;
export const SIDE_H = 2.45;
export const DOOR_X = [-5.6, 5.6];
export const DOOR_W = 1.4;
export const WIN_BOTTOM = 1.15, WIN_TOP = 2.05;

export function trainSide(cab, number, mirror = false) {
  const W = 2048, H = 240, ppm = W / CAR_L;
  const c = cnv(W, H), ctx = c.getContext('2d');
  const a = cnv(W, H), actx = a.getContext('2d');
  const yOf = (m) => H - m * (H / SIDE_H);
  ctx.fillStyle = '#efe4c0'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#23407e'; ctx.fillRect(0, yOf(1.0), W, H);
  ctx.fillStyle = '#d6b23a'; ctx.fillRect(0, yOf(1.06), W, 5);
  ctx.fillStyle = '#23407e'; ctx.fillRect(0, yOf(2.36), W, yOf(2.24) - yOf(2.36));
  const dg = ctx.createLinearGradient(0, H - 40, 0, H); dg.addColorStop(0, 'rgba(40,30,20,0)'); dg.addColorStop(1, 'rgba(40,30,20,0.55)');
  ctx.fillStyle = dg; ctx.fillRect(0, H - 40, W, 40);
  ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 2;
  for (let x = 0; x < W; x += ppm * 1.4) { ctx.beginPath(); ctx.moveTo(x, yOf(0.05)); ctx.lineTo(x, yOf(1.0)); ctx.stroke(); }
  actx.fillStyle = '#fff'; actx.fillRect(0, 0, W, H);
  const hole = (x0, x1, y0, y1, r = 8) => {
    ctx.fillStyle = '#1a1a1a'; roundRect(ctx, x0 - 4, yOf(y1) - 4, x1 - x0 + 8, yOf(y0) - yOf(y1) + 8, r + 2); ctx.fill();
    actx.fillStyle = '#000'; roundRect(actx, x0, yOf(y1), x1 - x0, yOf(y0) - yOf(y1), r); actx.fill();
  };
  const mx = (m) => ((mirror ? -m : m) + CAR_L / 2) * ppm;
  for (const d of DOOR_X) hole(Math.min(mx(d - DOOR_W / 2), mx(d + DOOR_W / 2)), Math.max(mx(d - DOOR_W / 2), mx(d + DOOR_W / 2)), 0.0, 2.15, 4);
  const start = cab ? -CAR_L / 2 + 2.6 : -CAR_L / 2 + 0.9;
  const ranges = [[start, DOOR_X[0] - DOOR_W / 2 - 0.35], [DOOR_X[0] + DOOR_W / 2 + 0.35, DOOR_X[1] - DOOR_W / 2 - 0.35], [DOOR_X[1] + DOOR_W / 2 + 0.35, CAR_L / 2 - 0.9]];
  const wins = [];
  for (const [r0, r1] of ranges) {
    const n = Math.max(1, Math.round((r1 - r0) / 1.45));
    const step = (r1 - r0) / n;
    for (let i = 0; i < n; i++) {
      const x0 = r0 + i * step + 0.18, x1 = r0 + (i + 1) * step - 0.18;
      hole(Math.min(mx(x0), mx(x1)), Math.max(mx(x0), mx(x1)), WIN_BOTTOM, WIN_TOP, 10);
      wins.push([x0, x1]);
    }
  }
  if (cab) {
    hole(Math.min(mx(-CAR_L / 2 + 0.6), mx(-CAR_L / 2 + 1.6)), Math.max(mx(-CAR_L / 2 + 0.6), mx(-CAR_L / 2 + 1.6)), WIN_BOTTOM + 0.05, WIN_TOP, 6);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 26px Arial'; ctx.textAlign = mirror ? 'right' : 'left';
    ctx.fillText(number, mx(-CAR_L / 2 + 0.5), yOf(0.55));
  }
  ctx.fillStyle = '#efe4c0'; ctx.font = 'bold 40px Arial'; ctx.textAlign = 'center';
  ctx.fillText('2', mx(0), yOf(0.42));
  ctx.font = 'bold 30px Arial'; ctx.fillStyle = '#fff';
  ctx.fillText('PKP', mx(-2.6), yOf(0.45));
  ctx.fillText('PKP', mx(2.6), yOf(0.45));
  return { map: toTex(c, { clampEdge: true }), alpha: toTex(a, { clampEdge: true, srgb: false }), wins };
}

export function trainDoor() {
  const W = 128, H = 256, c = cnv(W, H), ctx = c.getContext('2d');
  const yOf = (m) => H - m / 2.13 * H;
  ctx.fillStyle = '#efe4c0'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#23407e'; ctx.fillRect(0, yOf(1.0), W, H);
  ctx.fillStyle = '#d6b23a'; ctx.fillRect(0, yOf(1.06), W, 3);
  ctx.fillStyle = '#1a2230'; roundRect(ctx, 16, yOf(1.95), W - 32, yOf(1.1) - yOf(1.95), 8); ctx.fill();
  ctx.fillStyle = 'rgba(255,236,190,0.75)'; roundRect(ctx, 20, yOf(1.91), W - 40, yOf(1.14) - yOf(1.91), 6); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 3; ctx.strokeRect(2, 2, W - 4, H - 4);
  ctx.fillStyle = '#ccc'; ctx.fillRect(W - 14, yOf(1.05), 6, 28);
  const map = toTex(c, { clampEdge: true });
  const e = cnv(W, H), ectx = e.getContext('2d');
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, W, H);
  ectx.fillStyle = '#9a8a60'; roundRect(ectx, 20, yOf(1.91), W - 40, yOf(1.14) - yOf(1.91), 6); ectx.fill();
  return { map, emissiveMap: toTex(e, { clampEdge: true }) };
}

export function trainFront(number, dest) {
  const W = 512, H = 512, c = cnv(W, H), ctx = c.getContext('2d');
  const yOf = (m) => H - m / 2.9 * H;
  const xOf = (m) => (m / 2.88 + 0.5) * W;
  ctx.fillStyle = '#efe4c0'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#23407e'; ctx.fillRect(0, yOf(1.0), W, H);
  ctx.fillStyle = '#f2c200';
  ctx.beginPath(); ctx.moveTo(0, yOf(0.95)); ctx.lineTo(xOf(0), yOf(0.3)); ctx.lineTo(W, yOf(0.95)); ctx.lineTo(W, yOf(0.78)); ctx.lineTo(xOf(0), yOf(0.12)); ctx.lineTo(0, yOf(0.78)); ctx.fill();
  ctx.fillStyle = '#d6b23a'; ctx.fillRect(0, yOf(1.06), W, 5);
  ctx.fillStyle = '#8f959b'; ctx.fillRect(0, 0, W, yOf(2.66));
  ctx.fillStyle = '#0d131c';
  roundRect(ctx, xOf(-1.3), yOf(2.35), xOf(-0.08) - xOf(-1.3), yOf(1.35) - yOf(2.35), 14); ctx.fill();
  roundRect(ctx, xOf(0.08), yOf(2.35), xOf(1.3) - xOf(0.08), yOf(1.35) - yOf(2.35), 14); ctx.fill();
  const rg = ctx.createLinearGradient(0, yOf(2.35), W, yOf(1.35)); rg.addColorStop(0, 'rgba(160,190,230,0.28)'); rg.addColorStop(0.5, 'rgba(160,190,230,0.0)'); rg.addColorStop(1, 'rgba(160,190,230,0.12)');
  ctx.fillStyle = rg; roundRect(ctx, xOf(-1.3), yOf(2.35), xOf(1.3) - xOf(-1.3), yOf(1.35) - yOf(2.35), 14); ctx.fill();
  ctx.fillStyle = '#050505'; ctx.fillRect(xOf(-0.9), yOf(2.62), xOf(0.9) - xOf(-0.9), yOf(2.4) - yOf(2.62));
  ctx.fillStyle = '#ffb000'; ctx.font = 'bold 24px Consolas, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(dest, W / 2, (yOf(2.62) + yOf(2.4)) / 2 + 1);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 28px Arial'; ctx.fillText(number, W / 2, yOf(0.62));
  ctx.fillStyle = '#222';
  for (const x of [-1.05, 1.05]) { ctx.beginPath(); ctx.arc(xOf(x), yOf(0.55), 24, 0, 7); ctx.fill(); }
  ctx.beginPath(); ctx.arc(xOf(0), yOf(2.78), 20, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 3; ctx.strokeRect(1, 1, W - 2, H - 2);
  const map = toTex(c, { clampEdge: true });
  const e = cnv(W, H), ectx = e.getContext('2d');
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, W, H);
  ectx.fillStyle = '#ffb000'; ectx.font = 'bold 24px Consolas, monospace'; ectx.textAlign = 'center'; ectx.textBaseline = 'middle';
  ectx.fillText(dest, W / 2, (yOf(2.62) + yOf(2.4)) / 2 + 1);
  return { map, emissiveMap: toTex(e, { clampEdge: true }) };
}

export function lightSpillTex(wins) {
  const W = 1024, H = 64, c = cnv(W, H), ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const ppm = W / CAR_L;
  const t = cnv(W, H), tctx = t.getContext('2d');
  for (const [x0, x1] of wins) {
    const g = tctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(255,236,190,1)'); g.addColorStop(1, 'rgba(255,236,190,0)');
    tctx.fillStyle = g;
    tctx.beginPath();
    const a = (x0 + CAR_L / 2) * ppm, b = (x1 + CAR_L / 2) * ppm;
    tctx.moveTo(a, 0); tctx.lineTo(b, 0); tctx.lineTo(b + 30, H); tctx.lineTo(a - 30, H); tctx.fill();
  }
  ctx.filter = 'blur(5px)'; ctx.drawImage(t, 0, 0); ctx.filter = 'none';
  return toTex(c, { clampEdge: true });
}

export function freightSide(seed) {
  const W = 1024, H = 128, c = cnv(W, H), ctx = c.getContext('2d');
  const rand = mulberry32(seed);
  ctx.fillStyle = '#5a3324'; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 400; i++) { ctx.fillStyle = `rgba(${120 + rand() * 60},${50 + rand() * 30},20,${rand() * 0.3})`; ctx.fillRect(rand() * W, rand() * H, 2 + rand() * 30, 2 + rand() * 12); }
  ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 6;
  for (let x = 40; x < W; x += 82) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  ctx.fillStyle = '#ddd'; ctx.font = 'bold 18px Arial'; ctx.fillText('PKP CARGO', 120, 40); ctx.font = '14px Arial';
  ctx.fillText(`31 51 5${Math.floor(rand() * 900 + 100)} ${Math.floor(rand() * 900 + 100)}-${Math.floor(rand() * 9)}`, 120, 62);
  ctx.fillText('Eaos', 120, 82);
  return toTex(c, { clampEdge: true });
}
