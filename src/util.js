import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------- math helpers ----------
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tileable value noise (period in lattice cells)
export function makeNoise(seed = 1) {
  const rand = mulberry32(seed);
  const perm = new Uint16Array(512);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) vals[i] = rand();
  const h = (x, y) => vals[perm[(perm[x & 255] + (y & 255)) & 511]];
  function noise(x, y, period = 256) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const x0 = ((xi % period) + period) % period, y0 = ((yi % period) + period) % period;
    const x1 = (x0 + 1) % period, y1 = (y0 + 1) % period;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = h(x0, y0), b = h(x1, y0), c = h(x0, y1), d = h(x1, y1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, period = 256, oct = 4) {
    let s = 0, amp = 0.5, f = 1, n = 0;
    for (let i = 0; i < oct; i++) { s += amp * noise(x * f, y * f, period * f); n += amp; amp *= 0.5; f *= 2; }
    return s / n;
  }
  return { noise, fbm };
}
export const N = makeNoise(1337);

// ---------- geometry helpers ----------
// Box with UVs in world units (1 texture repeat = `s` metres)
export function boxGeo(w, h, d, s = 1) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
    const k = f * 4 + i;
    uv.setXY(k, uv.getX(k) * dims[f][0] / s, uv.getY(k) * dims[f][1] / s);
  }
  return g;
}

// Collects static geometry per material, merges at the end -> few draw calls
export class Batcher {
  constructor() { this.groups = new Map(); }
  add(geo, mat, pos = null, rot = null, scale = null, opts = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    if (rot) q.setFromEuler(rot instanceof THREE.Euler ? rot : new THREE.Euler(...rot));
    m.compose(pos ? new THREE.Vector3(...(pos.isVector3 ? pos.toArray() : pos)) : new THREE.Vector3(),
      q, scale ? new THREE.Vector3(...(Array.isArray(scale) ? scale : [scale, scale, scale])) : new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(m);
    const key = mat.uuid + (g.attributes.color ? 'c' : '') + (opts.noShadow ? 'n' : '');
    if (!this.groups.has(key)) this.groups.set(key, { mat, geos: [], opts });
    this.groups.get(key).geos.push(g);
  }
  addMatrix(geo, mat, matrix, opts = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    g.applyMatrix4(matrix);
    const key = mat.uuid + (g.attributes.color ? 'c' : '') + (opts.noShadow ? 'n' : '');
    if (!this.groups.has(key)) this.groups.set(key, { mat, geos: [], opts });
    this.groups.get(key).geos.push(g);
  }
  build(parent) {
    for (const { mat, geos, opts } of this.groups.values()) {
      const merged = mergeGeometries(geos, false);
      if (!merged) { console.warn('merge failed for', mat.name); continue; }
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = !opts.noShadow;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
    }
    this.groups.clear();
  }
}

// ---------- collision registry ----------
// Axis-aligned boxes. surface: footstep material.
export const colliders = [];
export function addCollider(minX, maxX, minY, maxY, minZ, maxZ, surface = 'concrete') {
  const c = { minX, maxX, minY, maxY, minZ, maxZ, surface, dynamic: false, active: true };
  colliders.push(c);
  return c;
}
export function addColliderBox(cx, cy, cz, w, h, d, surface) {
  return addCollider(cx - w / 2, cx + w / 2, cy - h / 2, cy + h / 2, cz - d / 2, cz + d / 2, surface);
}

// ---------- world constants ----------
export const RAIL_Y = 0.38;          // top of rail
export const BALLAST_Y = 0.2;
export const PLAT_Y = RAIL_Y + 0.76; // Polish standard platform height above rail
export const TRACK_Z = [0, -11.0, -16.5];
export const P1 = { minZ: 1.72, maxZ: 12, minX: -95, maxX: 95 };
export const P2 = { minZ: -9.28, maxZ: -1.72, minX: -90, maxX: 90 };
export const BUILDING_Z = 12;
