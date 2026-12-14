import * as THREE from 'three';
import {
  Batcher, boxGeo, addCollider, addColliderBox, mulberry32, clamp, lerp,
  RAIL_Y, BALLAST_Y, PLAT_Y, TRACK_Z, P1, P2,
} from './util.js';
import * as T from './textures.js';
import { terrainHeight } from './world.js';

export const M = {};
export const lamps = [];            // {pos, color, intensity, distance}
const decals = [];                   // light pools on the ground

function std(o) { return new THREE.MeshStandardMaterial(o); }

export function initMaterials() {
  const ct = T.concreteTiles();
  M.platform = std({ map: ct.map, normalMap: ct.normalMap, roughness: 0.88, color: 0xc8ccd4 });
  const pl = T.plaster([150, 150, 148]);
  M.concrete = std({ map: pl.map, normalMap: pl.normalMap, roughness: 0.95 });
  M.concreteDark = std({ map: pl.map, color: 0x6a6c70, roughness: 0.95 });
  M.coping = std({ map: pl.map, color: 0xd8d8d2, roughness: 0.8 });
  M.tactile = std({ color: 0xe8b800, roughness: 0.7, map: tactileTex() });
  M.whiteLine = std({ color: 0xf2f2f2, roughness: 0.6 });
  const bl = T.ballast();
  bl.map.repeat.set(0.5, 0.5); bl.normalMap.repeat.set(0.5, 0.5);
  M.ballast = std({ map: bl.map, normalMap: bl.normalMap, roughness: 0.95, color: 0xbdbdbd });
  M.sleeper = std({ color: 0x8c8882, roughness: 0.9, map: pl.map });
  M.rail = std({ color: 0x5d4a3c, roughness: 0.6, metalness: 0.6 });
  M.railTop = std({ color: 0xe2e6ea, roughness: 0.14, metalness: 1.0 });
  M.clip = std({ color: 0x2a2a2a, roughness: 0.6, metalness: 0.5 });
  const br = T.brick();
  br.map.repeat.set(0.5, 1); br.normalMap.repeat.set(0.5, 1);
  M.brick = std({ map: br.map, normalMap: br.normalMap, roughness: 0.9 });
  const cr = T.plaster([228, 214, 176]);
  M.cream = std({ map: cr.map, normalMap: cr.normalMap, roughness: 0.85 });
  M.stone = std({ map: pl.map, color: 0x8a8580, roughness: 0.9 });
  const rf = T.snowyRoof();
  rf.map.repeat.set(0.25, 0.25); rf.normalMap.repeat.set(0.25, 0.25);
  M.roof = std({ map: rf.map, normalMap: rf.normalMap, roughness: 0.8 });
  M.castIron = std({ color: 0x1d3a2a, roughness: 0.45, metalness: 0.55 });
  M.steel = std({ color: 0x6c737a, roughness: 0.5, metalness: 0.7 });
  M.steelDark = std({ color: 0x34383d, roughness: 0.55, metalness: 0.6 });
  const wd = T.wood([150, 105, 62], 6);
  M.woodCeil = std({ map: wd.map, normalMap: wd.normalMap, roughness: 0.75 });
  const bw = T.wood([140, 85, 45], 1);
  M.benchWood = std({ map: bw.map, roughness: 0.7, color: 0xb07040 });
  const pk = T.wood([90, 70, 52], 8, true);
  M.planks = std({ map: pk.map, normalMap: pk.normalMap, roughness: 0.9 });
  M.snow = std({ color: 0xeef3fb, roughness: 0.75 });
  M.ice = std({ color: 0xcfe6ff, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.75, emissive: 0x223344 });
  const cg = T.corrugated([84, 92, 98]);
  cg.map.repeat.set(0.5, 0.5);
  M.underside = std({ color: 0x8d969e, roughness: 0.55, metalness: 0.3, side: THREE.DoubleSide });
  M.corrugated = std({ map: cg.map, normalMap: cg.normalMap, roughness: 0.6, metalness: 0.5 });
  const fe = T.concreteFence();
  fe.map.repeat.set(0.5, 0.5); fe.normalMap.repeat.set(0.5, 0.5);
  M.fence = std({ map: fe.map, normalMap: fe.normalMap, roughness: 0.95 });
  M.valance = std({ map: T.valanceTex(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 });
  M.bulb = std({ color: 0x000000, emissive: 0xffd7a0, emissiveIntensity: 4 });
  M.bulbCool = std({ color: 0x000000, emissive: 0xe8f0ff, emissiveIntensity: 3.5 });
  M.shadeInside = std({ color: 0xffffff, emissive: 0xffe2b8, emissiveIntensity: 1.2, side: THREE.DoubleSide });
  M.glassDark = std({ color: 0x0b0f16, roughness: 0.15, metalness: 0.9 });
  M.black = std({ color: 0x111111, roughness: 0.6 });
  M.rubber = std({ color: 0x1a1a1a, roughness: 0.9 });
  M.yellowPaint = std({ color: 0xe8c000, roughness: 0.6 });
  M.redPaint = std({ color: 0xb01e1e, roughness: 0.5 });
  M.whitePaint = std({ color: 0xeeeeee, roughness: 0.5 });
  M.green = std({ color: 0x2c5a3a, roughness: 0.6 });
  M.coal = std({ color: 0x141414, roughness: 0.95 });
  M.freightBody = std({ color: 0x5a3324, roughness: 0.8, metalness: 0.3 });
  M.glow = new THREE.SpriteMaterial({ map: T.radialGlow('rgba(255,220,170,1)', 'rgba(255,190,120,0.18)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.45 });
  M.glowCool = new THREE.SpriteMaterial({ map: T.radialGlow('rgba(220,235,255,1)', 'rgba(170,200,255,0.16)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.4 });
  M.poolTex = T.radialGlow('rgba(255,255,255,0.9)', 'rgba(255,255,255,0.35)', 128);
}

function tactileTex() {
  const c = T.cnv(128, 128), ctx = c.getContext('2d');
  ctx.fillStyle = '#e8b800'; ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const g = ctx.createRadialGradient(16 + x * 32 - 3, 16 + y * 32 - 3, 1, 16 + x * 32, 16 + y * 32, 10);
    g.addColorStop(0, '#fff2a0'); g.addColorStop(1, '#c09000');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(16 + x * 32, 16 + y * 32, 10, 0, 7); ctx.fill();
  }
  const t = T.toTex(c); t.repeat.set(4, 1); return t;
}

// ------------------------------------------------------------------
// helpers
// ------------------------------------------------------------------
const tmpObj = new THREE.Object3D();
function put(b, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, opts) {
  tmpObj.position.set(x, y, z); tmpObj.rotation.set(rx, ry, rz); tmpObj.scale.set(sx, sy, sz); tmpObj.updateMatrix();
  b.addMatrix(geo, mat, tmpObj.matrix, opts);
}
function box(b, w, h, d, mat, x, y, z, ry = 0, s = 1, opts) { put(b, boxGeo(w, h, d, s), mat, x, y, z, 0, ry, 0, 1, 1, 1, opts); }

export function addLamp(pos, color, intensity, distance, opts = {}) {
  lamps.push({ pos: pos.clone(), color: new THREE.Color(color), intensity, distance, ...opts });
}

function addPool(parent, x, y, z, radius, color, strength = 0.35) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), new THREE.MeshBasicMaterial({
    map: M.poolTex, color: new THREE.Color(color).multiplyScalar(strength), transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, y + 0.012, z);
  m.renderOrder = 2;
  parent.add(m); decals.push(m);
  return m;
}

function addGlow(parent, x, y, z, size, cool = false) {
  const s = new THREE.Sprite(cool ? M.glowCool : M.glow);
  s.position.set(x, y, z); s.scale.set(size, size, 1);
  parent.add(s);
  return s;
}

// Light cone (fake volumetric) under lamps
let coneMat = null;
function addCone(parent, x, y, z, h, r, color) {
  // soft light shaft: bright at the lamp, fading to nothing well above the floor
  h = Math.min(h - 0.4, 3.4); r = r * h / 4;
  if (!coneMat) coneMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color() }, uH: { value: 1 } },
    vertexShader: `uniform float uH; varying float vT; varying vec3 vN; varying vec3 vV;
      void main(){ vT = clamp(position.y / uH + 0.5, 0.0, 1.0); vec4 mv = modelViewMatrix*vec4(position,1.);
        vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 uColor; varying float vT; varying vec3 vN; varying vec3 vV;
      void main(){ float f = pow(abs(dot(vN, vV)), 2.0); float a = pow(vT, 2.2) * f * 0.045; gl_FragColor = vec4(uColor * a, 1.0); }`,
  });
  const mat = coneMat.clone(); mat.uniforms.uColor.value = new THREE.Color(color); mat.uniforms.uH.value = h;
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 24, 1, true), mat);
  m.position.set(x, y - h / 2, z);
  m.renderOrder = 3;
  parent.add(m);
  return m;
}

// ------------------------------------------------------------------
// Tracks
// ------------------------------------------------------------------
function buildTracks(scene, b) {
  const ranges = [[-760, 760], [-760, 760], [-262, 760]];
  TRACK_Z.forEach((tz, ti) => {
    const [x0, x1] = ranges[ti];
    const L = x1 - x0;
    // ballast prism
    const sh = new THREE.Shape();
    sh.moveTo(-2.3, -0.05); sh.lineTo(-1.55, BALLAST_Y); sh.lineTo(1.55, BALLAST_Y); sh.lineTo(2.3, -0.05); sh.closePath();
    const eg = new THREE.ExtrudeGeometry(sh, { depth: L, bevelEnabled: false });
    eg.rotateY(Math.PI / 2);
    eg.translate(x0, 0, tz);
    b.add(eg, M.ballast, null, null, null, { noShadow: true });
    // rails (profile extrusion)
    const rs = new THREE.Shape();
    rs.moveTo(-0.075, 0); rs.lineTo(0.075, 0); rs.lineTo(0.075, 0.012); rs.lineTo(0.009, 0.03); rs.lineTo(0.009, 0.125);
    rs.lineTo(0.036, 0.135); rs.lineTo(0.036, 0.17); rs.lineTo(-0.036, 0.17); rs.lineTo(-0.036, 0.135); rs.lineTo(-0.009, 0.125);
    rs.lineTo(-0.009, 0.03); rs.lineTo(-0.075, 0.012); rs.closePath();
    const rg = new THREE.ExtrudeGeometry(rs, { depth: L, bevelEnabled: false, curveSegments: 1 });
    rg.rotateY(Math.PI / 2);
    for (const side of [-0.7525, 0.7525]) {
      const g = rg.clone(); g.translate(x0, RAIL_Y - 0.17, tz + side);
      b.add(g, M.rail);
      const top = new THREE.PlaneGeometry(L, 0.06); top.rotateX(-Math.PI / 2); top.translate((x0 + x1) / 2, RAIL_Y + 0.001, tz + side);
      b.add(top, M.railTop, null, null, null, { noShadow: true });
    }
  });
  // sleepers (instanced)
  const sg = boxGeo(0.25, 0.17, 2.6, 0.5);
  let total = 0; const sp = 0.62;
  TRACK_Z.forEach((tz, ti) => { const r = ranges[ti]; total += Math.floor((r[1] - r[0]) / sp); });
  const sleepers = new THREE.InstancedMesh(sg, M.sleeper, total);
  const clips = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.05, 0.1), M.clip, 4 * 1300);
  const m = new THREE.Matrix4();
  let k = 0, kc = 0;
  const rand = mulberry32(8);
  TRACK_Z.forEach((tz, ti) => {
    const [x0, x1] = ranges[ti];
    for (let x = x0 + 0.3; x < x1 - 0.3; x += sp) {
      m.makeRotationY((rand() - 0.5) * 0.02); m.setPosition(x, RAIL_Y - 0.17 - 0.085 + 0.002, tz);
      sleepers.setMatrixAt(k++, m);
      if (Math.abs(x) < 110 && kc < 4 * 1300 - 4) for (const s of [-0.84, -0.66, 0.66, 0.84]) { m.makeTranslation(x, RAIL_Y - 0.15, tz + s); clips.setMatrixAt(kc++, m); }
    }
  });
  sleepers.count = k; clips.count = kc;
  sleepers.receiveShadow = true; sleepers.castShadow = false;
  clips.receiveShadow = true;
  scene.add(sleepers, clips);
  // ground collider for the track bed
  addCollider(-900, 900, -1, BALLAST_Y, -18.9, 2.3, 'ballast');
  // buffer stop at the end of siding (track 3)
  const bx = -261, tz = TRACK_Z[2];
  box(b, 0.5, 1.0, 2.4, M.steelDark, bx, RAIL_Y + 0.5, tz);
  box(b, 0.3, 0.45, 2.8, M.redPaint, bx + 0.35, RAIL_Y + 0.75, tz);
  for (const s of [-0.85, 0.85]) put(b, new THREE.CylinderGeometry(0.2, 0.2, 0.3, 14), M.steel, bx + 0.6, RAIL_Y + 0.75, tz + s, 0, 0, Math.PI / 2);
  // level crossing planks (pedestrian crossing at the east end)
  for (const tz2 of [TRACK_Z[0], TRACK_Z[1]]) {
    for (const zz of [-0.4, 0.4, -1.3, 1.3]) {
      const w = Math.abs(zz) > 1 ? 0.95 : 0.66;
      box(b, 3, 0.08, w, M.planks, 104.6, RAIL_Y - 0.035, tz2 + zz);
    }
    addCollider(103.1, 106.1, 0, RAIL_Y, tz2 - 1.8, tz2 + 1.8, 'wood');
  }
  // rubber/wood walkway between tracks
  box(b, 3, 0.06, 7.2, M.planks, 104.6, BALLAST_Y + 0.03, (TRACK_Z[0] + TRACK_Z[1]) / 2);
}

// ------------------------------------------------------------------
// Platforms
// ------------------------------------------------------------------
function buildPlatform(b, x0, x1, z0, z1, edges) {
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  // body (recessed under the edge slab)
  const inset0 = edges.includes(-1) ? 0.18 : 0, inset1 = edges.includes(1) ? 0.18 : 0;
  box(b, w, PLAT_Y - 0.16, d - inset0 - inset1, M.concreteDark, cx, (PLAT_Y - 0.16) / 2, cz + (inset0 - inset1) / 2, 0, 1);
  // top slab with tiles
  const top = boxGeo(w, 0.16, d, 2);
  put(b, top, M.platform, cx, PLAT_Y - 0.08, cz);
  for (const e of edges) {
    const ez = e < 0 ? z0 : z1, dir = e < 0 ? 1 : -1;
    // coping stone & white line & yellow tactile strip
    box(b, w, 0.02, 0.32, M.coping, cx, PLAT_Y + 0.006, ez + dir * 0.16, 0, 1, { noShadow: true });
    box(b, w, 0.02, 0.08, M.whiteLine, cx, PLAT_Y + 0.008, ez + dir * 0.36, 0, 1, { noShadow: true });
    const tg = new THREE.PlaneGeometry(w, 0.4); tg.rotateX(-Math.PI / 2);
    const uv = tg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * w / 0.5);
    put(b, tg, M.tactile, cx, PLAT_Y + 0.012, ez + dir * 0.8, 0, 0, 0, 1, 1, 1, { noShadow: true });
  }
  addCollider(x0, x1, -1, PLAT_Y, z0, z1, 'concrete');
}

function buildRamp(b, x0, x1, z0, z1, yTop, yBot) {
  // sloped ramp along +x from yTop at x0 to yBot at x1
  const L = x1 - x0, h = yTop - yBot, ang = Math.atan2(h, L), len = Math.hypot(L, h);
  const g = boxGeo(len, 0.2, z1 - z0, 2);
  put(b, g, M.platform, (x0 + x1) / 2, (yTop + yBot) / 2 - 0.1, (z0 + z1) / 2, 0, 0, -ang);
  // side wall under the ramp
  const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(L, 0); sh.lineTo(0, h); sh.closePath();
  for (const z of [z0, z1 - 0.15]) {
    const eg = new THREE.ExtrudeGeometry(sh, { depth: 0.15, bevelEnabled: false });
    eg.translate(x0, yBot - 0.2, z); b.add(eg, M.concreteDark);
  }
  // railings
  for (const z of [z0 + 0.05, z1 - 0.05]) {
    for (let i = 0; i <= 4; i++) {
      const x = x0 + L * i / 4, y = yTop - h * i / 4;
      put(b, new THREE.CylinderGeometry(0.03, 0.03, 1.0, 8), M.castIron, x, y + 0.5, z);
    }
    put(b, new THREE.CylinderGeometry(0.035, 0.035, len, 8), M.castIron, (x0 + x1) / 2, (yTop + yBot) / 2 + 1.0, z, 0, 0, Math.PI / 2 - ang);
    put(b, new THREE.CylinderGeometry(0.02, 0.02, len, 6), M.castIron, (x0 + x1) / 2, (yTop + yBot) / 2 + 0.5, z, 0, 0, Math.PI / 2 - ang);
  }
  // colliders: steps
  const n = 16;
  for (let i = 0; i < n; i++) {
    const xa = x0 + L * i / n, xb = x0 + L * (i + 1) / n;
    const y = yTop - h * (i + 0.5) / n;
    addCollider(xa, xb, -1, y, z0, z1, 'concrete');
  }
  addCollider(x0, x1, -1, yTop + 1.1, z0 - 0.08, z0 + 0.04, 'metal');
  addCollider(x0, x1, -1, yTop + 1.1, z1 - 0.04, z1 + 0.08, 'metal');
}

// ------------------------------------------------------------------
// Station building
// ------------------------------------------------------------------
function hipRoof(w, d, h, overhang = 0.5) {
  const W = w / 2 + overhang, D = d / 2 + overhang;
  const r = Math.min(W, D) * 0.95;
  const ridge = Math.max(0, W - r);
  const v = [
    [-W, 0, -D], [W, 0, -D], [W, 0, D], [-W, 0, D],
    [-ridge, h, 0], [ridge, h, 0],
  ];
  const tris = [[0, 4, 5], [0, 5, 1], [1, 5, 2], [2, 5, 4], [2, 4, 3], [3, 4, 0]];
  const pos = [], uv = [];
  for (const t of tris) for (const i of t) { pos.push(...v[i]); uv.push(v[i][0] / 2, (v[i][2] + v[i][1]) / 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  // fix winding so faces point outward
  const n = g.attributes.normal;
  if (n.getY(0) < 0) { g.index = null; const p = g.attributes.position; for (let i = 0; i < p.count; i += 3) { const ax = p.getX(i + 1), ay = p.getY(i + 1), az = p.getZ(i + 1); p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)); p.setXYZ(i + 2, ax, ay, az); } g.computeVertexNormals(); }
  return g;
}

function buildBuilding(scene, b, updaters) {
  const z0 = P1.maxZ, F = PLAT_Y; // facade plane and floor level
  const parts = [
    { x0: -14, x1: 14, h: 10.5, d: 13 },   // main hall
    { x0: -30, x1: -14, h: 8.2, d: 11 },   // west wing
    { x0: 14, x1: 30, h: 8.2, d: 11 },     // east wing
  ];
  for (const p of parts) {
    const w = p.x1 - p.x0, cx = (p.x0 + p.x1) / 2;
    box(b, w, p.h, p.d, M.brick, cx, F + p.h / 2, z0 + p.d / 2, 0, 1);
    // plinth (stone)
    box(b, w + 0.1, 0.6, p.d + 0.1, M.stone, cx, F + 0.3, z0 + p.d / 2, 0, 1);
    // cornices
    box(b, w + 0.3, 0.28, p.d + 0.3, M.cream, cx, F + p.h - 0.14, z0 + p.d / 2, 0, 1);
    box(b, w + 0.12, 0.18, p.d + 0.12, M.cream, cx, F + p.h - 0.62, z0 + p.d / 2, 0, 1);
    box(b, w + 0.16, 0.22, p.d + 0.16, M.cream, cx, F + 4.75, z0 + p.d / 2, 0, 1);
    // corner pilasters (quoins)
    for (const x of [p.x0, p.x1]) for (let y = 0.6; y < p.h - 0.7; y += 0.6) {
      const big = Math.round(y / 0.6) % 2 === 0;
      box(b, big ? 0.7 : 0.5, 0.3, 0.08, M.cream, x + (x === p.x0 ? 1 : -1) * (big ? 0.35 : 0.25) * 0.98, F + y + 0.15, z0 - 0.04);
    }
    // roof
    const rg = hipRoof(w, p.d, p.h > 9 ? 4.8 : 3.8, 0.6);
    put(b, rg, M.roof, cx, F + p.h, z0 + p.d / 2);
    addCollider(p.x0, p.x1, -1, F + p.h + 3, z0, z0 + p.d, 'brick');
  }
  // clock tower
  const tw = 7, th = 19, tcx = 0;
  box(b, tw, th, 7, M.brick, tcx, F + th / 2, z0 + 3.5 - 0.3, 0, 1);
  for (const y of [4.75, 10.5, th - 0.2]) box(b, tw + 0.3, 0.3, 7.3, M.cream, tcx, F + y, z0 + 3.2);
  box(b, tw + 0.5, 0.45, 7.5, M.cream, tcx, F + th + 0.2, z0 + 3.2);
  for (const x of [-tw / 2, tw / 2]) box(b, 0.6, th, 0.25, M.cream, tcx + x + (x < 0 ? 0.3 : -0.3), F + th / 2, z0 - 0.42);
  // tower roof: pyramid + lantern + spire
  const pyr = new THREE.ConeGeometry(5.6, 6.5, 4, 1); pyr.rotateY(Math.PI / 4);
  put(b, pyr, M.roof, tcx, F + th + 0.4 + 3.25, z0 + 3.2);
  put(b, new THREE.CylinderGeometry(0.05, 0.12, 4.5, 6), M.castIron, tcx, F + th + 7.2 + 1.5, z0 + 3.2);
  put(b, new THREE.SphereGeometry(0.28, 12, 8), M.yellowPaint, tcx, F + th + 7.4, z0 + 3.2);
  // illuminated name on the tower
  const nameMat = std({ map: T.buildingLetters('NOWY SĄCZ'), transparent: true, emissive: 0xffe9c0, emissiveMap: null, emissiveIntensity: 1.6, roughness: 0.6 });
  nameMat.emissiveMap = nameMat.map;
  const nm = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 0.8), nameMat);
  nm.position.set(tcx, F + 9.6, z0 - 0.33); nm.rotation.y = Math.PI; scene.add(nm);
  // clock
  const clock = makeClock(1.25, true);
  clock.group.position.set(tcx, F + 14.2, z0 - 0.33); clock.group.rotation.y = Math.PI;
  scene.add(clock.group); updaters.push(clock.update);
  box(b, 3.0, 3.0, 0.1, M.cream, tcx, F + 14.2, z0 - 0.3);
  // tower windows (upper, paired, dark-ish)
  const winMatsLit = [1, 2, 3, 4].map(s => { const t = T.archWindow(true, s); return std({ map: t.map, emissiveMap: t.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.4, alphaTest: 0.5, roughness: 0.4 }); });
  const winDark = (() => { const t = T.archWindow(false, 9); return std({ map: t.map, alphaTest: 0.5, roughness: 0.2, metalness: 0.3 }); })();
  const rand = mulberry32(17);
  const win = (x, y, w, h, lit = rand() < 0.65) => {
    const g = new THREE.PlaneGeometry(w, h);
    put(b, g, lit ? winMatsLit[Math.floor(rand() * 4)] : winDark, x, y, z0 - 0.025, 0, Math.PI, 0, 1, 1, 1, { noShadow: true });
  };
  for (const x of [-1.2, 1.2]) win(tcx + x, F + 11.8, 0.9, 1.8, false);
  for (const x of [-1.6, 0, 1.6]) win(tcx + x, F + 6.6, 1.1, 2.4);
  // upper floor windows main hall + wings
  for (let x = -12; x <= 12; x += 3) if (Math.abs(x) > 3.5) win(x, F + 6.6, 1.2, 2.5);
  for (const x of [-27.5, -24, -20.5, -17, 17, 20.5, 24, 27.5]) win(x, F + 6.0, 1.1, 2.0);
  // ground floor: doors & windows
  const doorT = T.doorTex();
  const doorMat = std({ map: doorT.map, emissiveMap: doorT.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.5, roughness: 0.6 });
  const door = (x) => {
    put(b, new THREE.PlaneGeometry(2.2, 3.9), doorMat, x, F + 1.95, z0 - 0.03, 0, Math.PI, 0, 1, 1, 1, { noShadow: true });
    box(b, 2.6, 0.12, 0.6, M.stone, x, F + 0.06, z0 - 0.3);
    addPool(scene, x, F, z0 - 1.6, 2.4, 0xffb060, 0.35);
  };
  for (const x of [-10, 0, 9]) door(x);
  for (const x of [-26, -22, -18, -14, -5.5, 5.5, 13, 26]) win(x, F + 2.0, 1.4, 2.9, true);
  // street-side (back) – few lit windows for silhouettes from far
  // chimneys
  for (const [x, z] of [[-9, 20], [9, 16], [-22, 18], [22, 19]]) {
    box(b, 0.8, 2.6, 0.8, M.brick, x, F + 11, z);
    box(b, 1.0, 0.2, 1.0, M.cream, x, F + 12.3, z);
    box(b, 0.84, 0.12, 0.84, M.snow, x, F + 12.45, z);
  }
  return { winMatsLit };
}

// ------------------------------------------------------------------
// Clock (hands follow real time)
// ------------------------------------------------------------------
export function makeClock(r, single = false) {
  const g = new THREE.Group();
  const faceMat = std({ map: T.clockFace(), emissive: 0xfff4dc, emissiveIntensity: 0.55, emissiveMap: null, roughness: 0.4 });
  faceMat.emissiveMap = faceMat.map;
  const handMat = std({ color: 0x111111, roughness: 0.5, metalness: 0.4 });
  const secMat = std({ color: 0xb01010, roughness: 0.5 });
  const faces = single ? [0] : [0, Math.PI];
  const hands = [];
  for (const ry of faces) {
    const f = new THREE.Group(); f.rotation.y = ry; g.add(f);
    const face = new THREE.Mesh(new THREE.CircleGeometry(r, 48), faceMat); face.position.z = 0.06; f.add(face);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.06 * r, 8, 48), M.castIron); rim.position.z = 0.06; f.add(rim);
    const mk = (len, wid, mat, z) => {
      const p = new THREE.Group(); p.position.z = z;
      const h = new THREE.Mesh(new THREE.BoxGeometry(wid, len, 0.02), mat); h.position.y = len / 2 - len * 0.15; p.add(h);
      f.add(p); return p;
    };
    hands.push({ h: mk(r * 0.55, r * 0.08, handMat, 0.09), m: mk(r * 0.82, r * 0.05, handMat, 0.1), s: mk(r * 0.88, r * 0.02, secMat, 0.11) });
  }
  if (!single) { const body = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.04, r * 1.04, 0.12, 32), M.castIron); body.rotation.x = Math.PI / 2; g.add(body); }
  const update = (now) => {
    const s = now.getSeconds() + now.getMilliseconds() / 1000;
    const m = now.getMinutes() + s / 60, h = (now.getHours() % 12) + m / 60;
    // station clocks: second hand sweeps then pauses at 12 (Swiss/Polish style)
    const sweep = Math.min(s / 58.5, 1) * 60;
    for (const hd of hands) {
      hd.h.rotation.z = -h / 12 * Math.PI * 2;
      hd.m.rotation.z = -Math.floor(m) / 60 * Math.PI * 2;
      hd.s.rotation.z = -sweep / 60 * Math.PI * 2;
    }
  };
  return { group: g, update };
}

// ------------------------------------------------------------------
// Canopy over platform 1 (cast iron, wooden ceiling, fretwork valance)
// ------------------------------------------------------------------
function buildCanopy1(scene, b) {
  const x0 = -30, x1 = 30, zEdge = 2.55, zWall = P1.maxZ;
  const yWall = PLAT_Y + 4.65, yEdge = PLAT_Y + 4.05;
  const span = zWall - zEdge, slope = Math.atan2(yWall - yEdge, span);
  const len = Math.hypot(span, yWall - yEdge);
  const cz = (zEdge + zWall) / 2, cy = (yWall + yEdge) / 2;
  // roof sheet + snow + wooden ceiling
  put(b, boxGeo(x1 - x0 + 0.4, 0.08, len + 0.3, 2), M.corrugated, 0, cy + 0.12, cz, slope, 0, 0);
  put(b, boxGeo(x1 - x0 + 0.3, 0.14, len + 0.2, 2), M.snow, 0, cy + 0.25, cz - 0.05, slope, 0, 0);
  const ceil = new THREE.PlaneGeometry(x1 - x0, len);
  const uv = ceil.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (x1 - x0) / 2, uv.getY(i) * len / 2);
  put(b, ceil, M.woodCeil, 0, cy + 0.07, cz, Math.PI / 2 + slope, 0, 0, 1, 1, 1, { noShadow: true });
  // valance along the front edge & ends
  const vh = 0.55;
  const vg = new THREE.PlaneGeometry(x1 - x0 + 0.4, vh);
  const vuv = vg.attributes.uv; for (let i = 0; i < vuv.count; i++) vuv.setX(i, vuv.getX(i) * (x1 - x0 + 0.4) / 1.0);
  put(b, vg, M.valance, 0, yEdge + 0.12 - vh / 2, zEdge - 0.16, 0, 0, 0);
  for (const x of [x0 - 0.2, x1 + 0.2]) {
    const sg = new THREE.PlaneGeometry(len, vh);
    const suv = sg.attributes.uv; for (let i = 0; i < suv.count; i++) suv.setX(i, suv.getX(i) * len / 1.0);
    put(b, sg, M.valance, x, cy + 0.12 - vh / 2, cz, slope, Math.PI / 2, 0);
  }
  // gutter
  put(b, new THREE.CylinderGeometry(0.08, 0.08, x1 - x0 + 0.4, 10), M.steelDark, 0, yEdge + 0.1, zEdge - 0.12, 0, 0, Math.PI / 2);
  // columns with ornate brackets
  const colZ = 4.4;
  const yColTop = yEdge + (colZ - zEdge) / span * (yWall - yEdge);
  for (let x = -28; x <= 28; x += 7) {
    const h = yColTop - PLAT_Y;
    put(b, new THREE.CylinderGeometry(0.11, 0.13, h, 12), M.castIron, x, PLAT_Y + h / 2, colZ);
    put(b, new THREE.CylinderGeometry(0.22, 0.26, 0.5, 12), M.castIron, x, PLAT_Y + 0.25, colZ);   // base
    put(b, new THREE.CylinderGeometry(0.2, 0.2, 0.08, 12), M.castIron, x, PLAT_Y + 0.55, colZ);
    put(b, new THREE.CylinderGeometry(0.24, 0.12, 0.3, 12), M.castIron, x, yColTop - 0.15, colZ); // capital
    for (let i = 0; i < 6; i++) put(b, new THREE.CylinderGeometry(0.015, 0.015, h - 1.4, 4), M.castIron, x + Math.cos(i) * 0.12, PLAT_Y + h / 2 + 0.2, colZ + Math.sin(i) * 0.12); // fluting
    // transverse beam column -> wall
    const bl = Math.hypot(zWall - zEdge, yWall - yEdge);
    put(b, new THREE.BoxGeometry(0.12, 0.28, bl), M.castIron, x, cy - 0.06, cz, slope, 0, 0);
    // curved brackets toward both sides + ring ornament
    for (const dir of [-1, 1]) {
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(x, yColTop - 1.3, colZ),
        new THREE.Vector3(x, yColTop - 0.1, colZ),
        new THREE.Vector3(x, yColTop - 0.05 + dir * 0.06, colZ + dir * 1.3));
      put(b, new THREE.TubeGeometry(curve, 12, 0.035, 6), M.castIron, 0, 0, 0);
      put(b, new THREE.TorusGeometry(0.2, 0.025, 6, 20), M.castIron, x, yColTop - 0.45, colZ + dir * 0.42, 0, Math.PI / 2, 0);
    }
    for (const dir of [-1, 1]) {
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(x, yColTop - 1.1, colZ), new THREE.Vector3(x, yColTop - 0.1, colZ), new THREE.Vector3(x + dir * 1.2, yColTop - 0.06, colZ));
      put(b, new THREE.TubeGeometry(curve, 12, 0.03, 6), M.castIron, 0, 0, 0);
    }
    addColliderBox(x, PLAT_Y + 2, colZ, 0.4, 4, 0.4, 'metal');
    // loudspeaker on some columns
    if ((x + 28) % 14 === 0) {
      const sp = new THREE.ConeGeometry(0.16, 0.42, 12, 1, true);
      put(b, sp, M.steel, x, PLAT_Y + 3.3, colZ - 0.25, -Math.PI / 2 - 0.3, 0, 0);
      put(b, new THREE.CylinderGeometry(0.06, 0.06, 0.15, 8), M.steelDark, x, PLAT_Y + 3.28, colZ - 0.03, Math.PI / 2, 0, 0);
    }
  }
  // longitudinal beam along columns
  put(b, new THREE.BoxGeometry(x1 - x0, 0.3, 0.14), M.castIron, 0, yColTop + 0.05, colZ);
  // pendant lamps
  for (let x = -24.5; x <= 24.5; x += 7) {
    const lz = 7.2, ly = yEdge + (lz - zEdge) / span * (yWall - yEdge) - 0.95;
    put(b, new THREE.CylinderGeometry(0.008, 0.008, 0.9, 4), M.black, x, ly + 0.5, lz);
    const shade = new THREE.SphereGeometry(0.3, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.2);
    put(b, shade, M.castIron, x, ly, lz);
    put(b, new THREE.CircleGeometry(0.27, 16), M.shadeInside, x, ly + 0.05, lz, Math.PI / 2, 0, 0, 1, 1, 1, { noShadow: true });
    put(b, new THREE.SphereGeometry(0.075, 10, 8), M.bulb, x, ly + 0.02, lz, 0, 0, 0, 1, 1, 1, { noShadow: true });
    addGlow(scene, x, ly, lz, 1.4);
    addLamp(new THREE.Vector3(x, ly - 0.15, lz), 0xffc98a, 26, 16);
    addPool(scene, x, PLAT_Y, lz, 4.5, 0xffb870, 0.22);
    // addCone(scene, x, ly, lz, ly - PLAT_Y, 1.6, 0xffcf90);
  }
  // icicles along gutter
  icicleRow(scene, x0, x1, yEdge, zEdge - 0.14, 120, 3);
  // garland of warm bulbs along the valance (Christmas)
  const n = 110;
  const gl = new THREE.InstancedMesh(new THREE.SphereGeometry(0.04, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
  const mm = new THREE.Matrix4(), col = new THREE.Color();
  const garColors = [0xffd27a, 0xff6a4a, 0x7ad0ff, 0xffe9a8, 0x9aff8a];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), x = x0 + t * (x1 - x0);
    const sag = Math.sin((t * 12 % 1) * Math.PI) * 0.18;
    mm.makeTranslation(x, yEdge - 0.48 - sag, zEdge - 0.2);
    gl.setMatrixAt(i, mm);
    col.set(garColors[i % garColors.length]).multiplyScalar(2.2);
    gl.setColorAt(i, col);
  }
  scene.add(gl);
  return { garland: gl, garColors };
}

function icicleRow(scene, x0, x1, y, z, n, seed) {
  const rand = mulberry32(seed);
  const g = new THREE.ConeGeometry(0.03, 1, 5); g.rotateX(Math.PI); g.translate(0, -0.5, 0);
  const im = new THREE.InstancedMesh(g, M.ice, n);
  const m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const x = x0 + rand() * (x1 - x0);
    const l = 0.05 + Math.pow(rand(), 3) * 0.55;
    m.makeScale(0.7 + rand() * 0.8, l, 0.7 + rand() * 0.8); m.setPosition(x, y, z + (rand() - 0.5) * 0.05);
    im.setMatrixAt(i, m);
  }
  scene.add(im);
}

// ------------------------------------------------------------------
// Island platform canopy (steel umbrella roof)
// ------------------------------------------------------------------
function buildCanopy2(scene, b) {
  const x0 = -24.5, x1 = 24.5, zc = -5.5, half = 3.4;
  const yRidge = PLAT_Y + 4.3, yEdge = PLAT_Y + 3.75;
  const ang = Math.atan2(yRidge - yEdge, half), len = Math.hypot(half, yRidge - yEdge);
  for (const s of [-1, 1]) {
    const cz = zc + s * half / 2, cy = (yRidge + yEdge) / 2;
    put(b, boxGeo(x1 - x0, 0.1, len + 0.2, 2), M.corrugated, 0, cy, cz, s * ang, 0, 0);
    put(b, boxGeo(x1 - x0 - 0.1, 0.12, len, 2), M.snow, 0, cy + 0.11, cz, s * ang, 0, 0);
    put(b, new THREE.PlaneGeometry(x1 - x0, len + 0.15), M.underside, 0, cy - 0.055, cz, Math.PI / 2 + s * ang, 0, 0, 1, 1, 1, { noShadow: true });
    // fascia
    box(b, x1 - x0, 0.32, 0.06, M.steel, 0, yEdge - 0.06, zc + s * (half + 0.1));
    icicleRow(scene, x0, x1, yEdge - 0.2, zc + s * (half + 0.12), 70, 10 + s);
    // fluorescent fittings
    for (let x = -20; x <= 20; x += 8) {
      const lz = zc + s * 2.1, ly = yEdge + (half - 2.1) / half * (yRidge - yEdge) - 0.22;
      box(b, 1.5, 0.08, 0.2, M.steel, x, ly + 0.05, lz);
      box(b, 1.4, 0.03, 0.12, M.bulbCool, x, ly, lz, 0, 1, { noShadow: true });
      addLamp(new THREE.Vector3(x, ly - 0.2, lz), 0xe6eeff, 14, 12);
      addPool(scene, x, PLAT_Y, lz, 3.2, 0xcfe0ff, 0.12);
    }
  }
  put(b, new THREE.BoxGeometry(x1 - x0, 0.35, 0.18), M.steelDark, 0, yRidge - 0.2, zc);
  for (let x = -24; x <= 24; x += 8) {
    const h = yRidge - PLAT_Y - 0.3;
    box(b, 0.24, h, 0.24, M.steelDark, x, PLAT_Y + h / 2, zc);
    box(b, 0.5, 0.15, 0.5, M.steelDark, x, PLAT_Y + 0.075, zc);
    // Y arms
    for (const s of [-1, 1]) put(b, new THREE.BoxGeometry(0.1, 0.12, 3.3), M.steelDark, x, yRidge - 0.75, zc + s * 1.55, s * -0.5, 0, 0);
    addColliderBox(x, PLAT_Y + 2, zc, 0.35, 4, 0.35, 'metal');
  }
}

// ------------------------------------------------------------------
// Props
// ------------------------------------------------------------------
function bench(b, x, z, ry, snowy, scene) {
  const o = new THREE.Object3D(); o.position.set(x, PLAT_Y, z); o.rotation.y = ry; o.updateMatrix();
  const add = (geo, mat, lx, ly, lz, rx = 0) => {
    const c = new THREE.Object3D(); c.position.set(lx, ly, lz); c.rotation.x = rx; c.updateMatrix();
    const m = new THREE.Matrix4().multiplyMatrices(o.matrix, c.matrix); b.addMatrix(geo, mat, m);
  };
  for (const lx of [-0.8, 0.8]) {
    add(new THREE.BoxGeometry(0.06, 0.45, 0.5), M.castIron, lx, 0.22, 0);
    add(new THREE.BoxGeometry(0.06, 0.55, 0.06), M.castIron, lx, 0.72, 0.24, -0.15);
    add(new THREE.BoxGeometry(0.06, 0.05, 0.56), M.castIron, lx, 0.45, 0.0);
  }
  for (let i = 0; i < 4; i++) add(boxGeo(1.9, 0.035, 0.1, 1), M.benchWood, 0, 0.47, -0.2 + i * 0.125);
  for (let i = 0; i < 3; i++) add(boxGeo(1.9, 0.1, 0.03, 1), M.benchWood, 0, 0.6 + i * 0.14, 0.26 + i * 0.02, -0.15);
  if (snowy) add(new THREE.BoxGeometry(1.85, 0.05, 0.45), M.snow, 0, 0.51, 0);
  const c = Math.abs(Math.cos(ry)) > 0.5;
  addColliderBox(x, PLAT_Y + 0.45, z, c ? 2 : 0.6, 0.9, c ? 0.6 : 2, 'wood');
}

function bin(b, x, z) {
  put(b, new THREE.CylinderGeometry(0.05, 0.05, 1.0, 8), M.steelDark, x, PLAT_Y + 0.5, z);
  put(b, new THREE.CylinderGeometry(0.22, 0.2, 0.5, 14, 1, true), M.green, x, PLAT_Y + 0.75, z + 0.0);
  put(b, new THREE.CylinderGeometry(0.2, 0.2, 0.02, 14), M.black, x, PLAT_Y + 0.52, z);
  addColliderBox(x, PLAT_Y + 0.5, z, 0.45, 1, 0.45, 'metal');
}

function signBoard(scene, b, tex, w, h, x, y, z, ry, posts = 0, emissive = 0.9) {
  const mat = std({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: emissive, roughness: 0.4 });
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; scene.add(g);
  const front = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); front.position.z = 0.035; g.add(front);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); back.position.z = -0.035; back.rotation.y = Math.PI; g.add(back);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, h + 0.06, 0.06), M.steelDark); g.add(frame);
  g.updateMatrixWorld();
  if (posts) {
    for (const s of [-1, 1]) {
      const p = new THREE.Vector3(s * (w / 2 - 0.15), 0, 0).applyMatrix4(g.matrixWorld);
      put(b, new THREE.CylinderGeometry(0.05, 0.05, y - PLAT_Y + h / 2, 8), M.steelDark, p.x, PLAT_Y + (y - PLAT_Y + h / 2) / 2, p.z);
      addColliderBox(p.x, PLAT_Y + 1.5, p.z, 0.2, 3, 0.2, 'metal');
    }
  } else {
    for (const s of [-1, 1]) {
      const p = new THREE.Vector3(s * (w / 2 - 0.2), h / 2, 0).applyMatrix4(g.matrixWorld);
      put(b, new THREE.CylinderGeometry(0.01, 0.01, 0.8, 4), M.black, p.x, p.y + 0.4, p.z);
    }
  }
  return g;
}

function classicLampPost(scene, b, x, z) {
  const y = PLAT_Y;
  put(b, new THREE.CylinderGeometry(0.2, 0.26, 0.6, 10), M.castIron, x, y + 0.3, z);
  put(b, new THREE.CylinderGeometry(0.07, 0.1, 3.6, 10), M.castIron, x, y + 2.3, z);
  put(b, new THREE.CylinderGeometry(0.14, 0.08, 0.2, 10), M.castIron, x, y + 4.15, z);
  // lantern
  put(b, new THREE.CylinderGeometry(0.16, 0.24, 0.55, 6, 1, true), M.shadeInside, x, y + 4.55, z, 0, 0, 0, 1, 1, 1, { noShadow: true });
  put(b, new THREE.ConeGeometry(0.32, 0.3, 6), M.castIron, x, y + 4.97, z);
  put(b, new THREE.SphereGeometry(0.05, 6, 4), M.castIron, x, y + 5.15, z);
  put(b, new THREE.SphereGeometry(0.1, 10, 8), M.bulb, x, y + 4.55, z, 0, 0, 0, 1, 1, 1, { noShadow: true });
  put(b, new THREE.CylinderGeometry(0.3, 0.3, 0.04, 6), M.snow, x, y + 4.9, z);
  addGlow(scene, x, y + 4.55, z, 2.2);
  addLamp(new THREE.Vector3(x, y + 4.4, z), 0xffb870, 30, 18);
  addPool(scene, x, y, z, 5.5, 0xffa860, 0.28);
  // addCone(scene, x, y + 4.5, z, 4.5, 2.2, 0xffc080);
  addColliderBox(x, y + 2, z, 0.4, 4, 0.4, 'metal');
}

function ledLampPost(scene, b, x, z, side) {
  const y = PLAT_Y;
  put(b, new THREE.CylinderGeometry(0.07, 0.1, 6, 8), M.steel, x, y + 3, z);
  put(b, new THREE.CylinderGeometry(0.04, 0.04, 1.2, 6), M.steel, x, y + 5.9, z + side * 0.5, Math.PI / 2 - side * 0.25, 0, 0);
  for (const s of [side]) {
    box(b, 0.6, 0.08, 0.25, M.steelDark, x, y + 6.0, z + s * 1.05);
    box(b, 0.5, 0.02, 0.18, M.bulbCool, x, y + 5.95, z + s * 1.05, 0, 1, { noShadow: true });
    addGlow(scene, x, y + 5.9, z + s * 1.05, 1.6, true);
    addLamp(new THREE.Vector3(x, y + 5.7, z + s * 1.05), 0xdfe9ff, 34, 20);
    addPool(scene, x, y, z + s * 1.05, 5.5, 0xc8dcff, 0.18);
  }
  addColliderBox(x, y + 2, z, 0.3, 4, 0.3, 'metal');
}

function buildCatenary(scene, b) {
  const pts = [];
  const masts = [];
  for (const x of [-107, -68, -29, 29, 68, 107]) masts.push(x);
  for (let x = 149; x <= 735; x += 42) masts.push(x, -x);
  masts.sort((a, c) => a - c);
  const yC = RAIL_Y + 5.6, yM = RAIL_Y + 7.0;
  masts.forEach((x, i) => {
    const zc = -5.5;
    const onIsland = Math.abs(x) < 95;
    const y0 = onIsland ? PLAT_Y : terrainHeight(x, zc) + 0.1;
    // H-section mast
    box(b, 0.32, yM + 0.6 - y0, 0.22, M.steel, x, (yM + 0.6 + y0) / 2, zc, 0, 1);
    box(b, 0.6, 0.3, 0.6, M.concrete, x, y0 + 0.15, zc);
    for (const s of [-1, 1]) {
      const tz = s < 0 ? TRACK_Z[1] : TRACK_Z[0];
      const reach = Math.abs(tz - zc) + 0.5;
      put(b, new THREE.CylinderGeometry(0.04, 0.04, reach, 8), M.steel, x, yM, zc + s * reach / 2, Math.PI / 2, 0, 0);
      put(b, new THREE.CylinderGeometry(0.035, 0.035, reach - 0.4, 8), M.steel, x, yC + 0.25, zc + s * (reach - 0.4) / 2, Math.PI / 2, 0, 0);
      // diagonal brace
      const dl = Math.hypot(reach * 0.6, yM - yC - 0.25);
      put(b, new THREE.CylinderGeometry(0.025, 0.025, dl, 6), M.steel, x, (yM + yC + 0.25) / 2, zc + s * reach * 0.3, s * Math.atan2(reach * 0.6, yM - yC - 0.25), 0, 0);
      // insulators
      for (const yy of [yM, yC + 0.25]) put(b, new THREE.CylinderGeometry(0.06, 0.06, 0.4, 8), M.redPaint, x, yy, zc + s * 0.6, Math.PI / 2, 0, 0);
    }
    if (onIsland) addColliderBox(x, PLAT_Y + 2, zc, 0.45, 4, 0.35, 'metal');
  });
  // wires
  const lineMat = new THREE.LineBasicMaterial({ color: 0x1a1c20 });
  for (const tz of [TRACK_Z[0], TRACK_Z[1]]) {
    for (let i = 0; i < masts.length - 1; i++) {
      const xa = masts[i], xb = masts[i + 1];
      const za = tz + (i % 2 ? 0.2 : -0.2), zb = tz + (i % 2 ? -0.2 : 0.2);
      pts.push(xa, yC, za, xb, yC, zb);
      const segs = 6;
      for (let k = 0; k < segs; k++) {
        const t0 = k / segs, t1 = (k + 1) / segs;
        const sag0 = 4 * t0 * (1 - t0) * 0.75, sag1 = 4 * t1 * (1 - t1) * 0.75;
        pts.push(lerp(xa, xb, t0), yM - sag0, tz, lerp(xa, xb, t1), yM - sag1, tz);
        if (k > 0) {
          const zt = lerp(za, zb, t0);
          pts.push(lerp(xa, xb, t0), yM - sag0, tz, lerp(xa, xb, t0), yC, zt);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  scene.add(new THREE.LineSegments(g, lineMat));
  return { contactY: yC };
}

function buildSignal(scene, b, x, z, ry) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; scene.add(g);
  const y0 = terrainHeight(x, z);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 6, 10), M.steel); mast.position.y = y0 + 3; g.add(mast);
  // red/white striped mast band (Polish style)
  for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.3, 10), i % 2 ? M.whitePaint : M.redPaint); s.position.y = y0 + 1.2 + i * 0.3; g.add(s); }
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.9, 0.08), M.black); plate.position.set(0, y0 + 5.2, 0.12); g.add(plate);
  const rim = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.98, 0.06), M.whitePaint); rim.position.set(0, y0 + 5.2, 0.09); g.add(rim);
  const cols = { green: 0x30ff70, orange: 0xffa020, red: 0xff2a1a, white: 0xeef4ff };
  const lensY = [5.85, 5.4, 4.95, 4.5];
  const names = ['orange', 'green', 'red', 'white'];
  const lenses = {};
  names.forEach((n, i) => {
    const mat = std({ color: 0x050505, emissive: cols[n], emissiveIntensity: 0 });
    const l = new THREE.Mesh(new THREE.CircleGeometry(0.11, 16), mat); l.position.set(0, y0 + lensY[i], 0.17); g.add(l);
    const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.16, 12, 1, true, -Math.PI / 2, Math.PI), M.black);
    hood.rotation.x = Math.PI / 2; hood.position.set(0, y0 + lensY[i] + 0.02, 0.24); g.add(hood);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: M.glow.map, color: cols[n], blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    glow.position.set(0, y0 + lensY[i], 0.3); glow.scale.set(1.3, 1.3, 1); g.add(glow);
    lenses[n] = { mat, glow };
  });
  let blinkT = 0;
  const state = { aspect: 'red' };
  const set = (aspect) => { state.aspect = aspect; };
  const update = (dt) => {
    blinkT += dt;
    const on = {};
    if (state.aspect === 'red') on.red = 1;
    if (state.aspect === 'green') on.green = 1;
    if (state.aspect === 'orange-blink') on.orange = (blinkT % 1) < 0.55 ? 1 : 0;
    if (state.aspect === 'green-orange') { on.green = 1; on.orange = 1; }
    for (const n of names) { const v = on[n] || 0; lenses[n].mat.emissiveIntensity = v * 6; lenses[n].glow.material.opacity = v * 0.9; }
  };
  return { set, update };
}

function buildFence(scene, b) {
  const z = -21, h = 2.0;
  for (let x = -180; x < 180; x += 2) {
    const y = terrainHeight(x + 1, z);
    box(b, 2, h, 0.08, M.fence, x + 1, y + h / 2, z, 0, 2);
    box(b, 0.16, h + 0.15, 0.16, M.concrete, x, y + (h + 0.15) / 2, z);
    box(b, 2, 0.06, 0.12, M.snow, x + 1, y + h + 0.03, z);
  }
  addCollider(-200, 200, -1, 5, -21.2, -20.8, 'concrete');
  // graffiti decals on the fence
  const tags = [['SANDECJA', '#c3262e', '#f2f2f2', -34], ['NS', '#2c6fbf', '#ffd400', 12], ['ŻYCIE TO PODRÓŻ', '#5ab04a', '#ffffff', 52], ['KOLEJ!', '#e07a10', '#fff', -86]];
  tags.forEach(([t, f, s, x], i) => {
    const tex = T.graffitiTex(t, f, s, i + 3);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(t.length > 8 ? 7 : 4, 2), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1 }));
    m.position.set(x, terrainHeight(x, z) + 1.0, z + 0.05);
    scene.add(m);
  });
}

function buildFreight(scene, b) {
  const tz = TRACK_Z[2];
  const rand = mulberry32(55);
  let x = -95;
  for (let i = 0; i < 6; i++) {
    const L = 14;
    const cx = x + L / 2;
    const mat = new THREE.MeshStandardMaterial({ map: T.freightSide(i + 1), roughness: 0.85, metalness: 0.25 });
    const y0 = RAIL_Y + 1.15, h = 2.0;
    // body walls
    for (const s of [-1, 1]) put(b, new THREE.BoxGeometry(L, h, 0.08), mat, cx, y0 + h / 2, tz + s * 1.45);
    for (const s of [-1, 1]) put(b, new THREE.BoxGeometry(0.08, h, 2.9), M.freightBody, cx + s * L / 2, y0 + h / 2, tz);
    put(b, new THREE.BoxGeometry(L, 0.12, 2.9), M.freightBody, cx, y0, tz);
    // coal load with snow cap
    const heap = new THREE.CylinderGeometry(1.35, 1.4, L - 0.3, 10, 1, false, 0, Math.PI);
    put(b, heap, M.coal, cx, y0 + h - 0.35, tz, 0, 0, Math.PI / 2, 1, 0.35, 1);
    put(b, heap, M.snow, cx, y0 + h - 0.31, tz, 0, 0, Math.PI / 2, 0.96, 0.33, 0.96);
    // chassis, buffers, bogies
    put(b, new THREE.BoxGeometry(L + 0.4, 0.35, 2.4), M.steelDark, cx, y0 - 0.2, tz);
    for (const s of [-1, 1]) for (const zz of [-0.85, 0.85]) {
      put(b, new THREE.CylinderGeometry(0.17, 0.17, 0.5, 12), M.steelDark, cx + s * (L / 2 + 0.4), y0 - 0.15, tz + zz, 0, 0, Math.PI / 2);
    }
    for (const s of [-1, 1]) {
      put(b, new THREE.BoxGeometry(2.6, 0.5, 2.1), M.steelDark, cx + s * (L / 2 - 2.2), RAIL_Y + 0.55, tz);
      for (const a of [-0.9, 0.9]) for (const zz of [-0.75, 0.75])
        put(b, new THREE.CylinderGeometry(0.46, 0.46, 0.12, 16), M.steelDark, cx + s * (L / 2 - 2.2) + a, RAIL_Y + 0.46, tz + zz, Math.PI / 2, 0, 0);
    }
    addCollider(x - 0.6, x + L + 0.6, -1, 4, tz - 1.6, tz + 1.6, 'metal');
    x += L + 1.2;
  }
}

function buildKiosk(scene, b, x, z) {
  const y = PLAT_Y;
  box(b, 3.2, 2.5, 2.4, M.cream, x, y + 1.25, z, 0, 1);
  box(b, 3.5, 0.18, 2.7, M.steelDark, x, y + 2.6, z);
  box(b, 3.5, 0.2, 2.7, M.snow, x, y + 2.78, z);
  const signMat = std({ map: T.kioskTex(), emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 0.8 });
  signMat.emissiveMap = signMat.map;
  put(b, new THREE.BoxGeometry(3.2, 0.55, 0.08), M.steelDark, x, y + 3.05, z - 1.05);
  const s = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.5), signMat); s.position.set(x, y + 3.05, z - 1.1); s.rotation.y = Math.PI; scene.add(s);
  const wt = T.kioskWindow();
  const winMat = std({ map: wt, emissive: 0xffffff, emissiveMap: wt, emissiveIntensity: 1.1 });
  for (const xx of [-0.8, 0.8]) put(b, new THREE.PlaneGeometry(1.4, 1.3), winMat, x + xx, y + 1.55, z - 1.21, 0, Math.PI, 0, 1, 1, 1, { noShadow: true });
  box(b, 3.3, 0.06, 0.4, M.steel, x, y + 0.9, z - 1.35);
  addPool(scene, x, y, z - 2, 2.5, 0xffd090, 0.35);
  addLamp(new THREE.Vector3(x, y + 1.6, z - 1.8), 0xffd8a0, 8, 7);
  addColliderBox(x, y + 1.4, z, 3.3, 2.8, 2.5, 'metal');
}

function buildChristmasTree(scene, b, x, z) {
  const y = PLAT_Y;
  const g = new THREE.Group(); g.position.set(x, y, z); scene.add(g);
  const tiers = 7;
  const green = new THREE.MeshStandardMaterial({ color: 0x0d3a1f, roughness: 0.9 });
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers, r = 1.6 * (1 - t * 0.85), h = 1.3;
    const c = new THREE.Mesh(new THREE.ConeGeometry(r, h, 14), green); c.position.y = 0.6 + i * 0.62 + h / 2; c.castShadow = true; g.add(c);
    const s = new THREE.Mesh(new THREE.ConeGeometry(r * 0.62, h * 0.3, 7), M.snow); s.position.y = 0.6 + i * 0.62 + h * 0.72; s.rotation.y = i; s.scale.set(1, 1, 0.8); g.add(s);
  }
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.4, 0.6, 12), M.redPaint); pot.position.y = 0.3; g.add(pot);
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), std({ color: 0x000000, emissive: 0xffd040, emissiveIntensity: 6 })); star.position.y = 0.6 + tiers * 0.62 + 0.75; g.add(star);
  addGlow(g, 0, star.position.y, 0, 1.6);
  const n = 140;
  const lights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
  const m = new THREE.Matrix4(); const rand = mulberry32(12);
  for (let i = 0; i < n; i++) {
    const t = i / n, hh = 0.7 + t * 4.3, r = 1.55 * (1 - (hh - 0.6) / 5.0) + 0.05;
    const a = t * Math.PI * 2 * 9 + rand() * 0.3;
    m.makeTranslation(Math.cos(a) * r, hh, Math.sin(a) * r);
    lights.setMatrixAt(i, m);
  }
  g.add(lights);
  // baubles
  const bm = [0xc4122f, 0xd8b45a, 0x2a56c4].map(c => std({ color: c, metalness: 0.9, roughness: 0.2 }));
  for (let i = 0; i < 36; i++) {
    const hh = 0.9 + rand() * 3.8, r = 1.5 * (1 - (hh - 0.6) / 5.0) + 0.08, a = rand() * Math.PI * 2;
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), bm[i % 3]); s.position.set(Math.cos(a) * r, hh, Math.sin(a) * r); g.add(s);
  }
  addColliderBox(x, y + 2, z, 2.6, 4, 2.6, 'wood');
  addLamp(new THREE.Vector3(x, y + 2.5, z - 1.5), 0xffc070, 8, 8);
  return { lights, n };
}

function snowPiles(scene) {
  const rand = mulberry32(66);
  const g = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const im = new THREE.InstancedMesh(g, M.snow, 60);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let k = 0;
  const spots = [];
  for (let i = 0; i < 18; i++) spots.push([-95 + rand() * 60, PLAT_Y, 11 + rand() * 0.6]);
  for (let i = 0; i < 18; i++) spots.push([35 + rand() * 60, PLAT_Y, 11 + rand() * 0.6]);
  for (let i = 0; i < 12; i++) spots.push([-150 + rand() * 300, terrainHeight(0, -19.5), -19.6 + rand() * 0.8]);
  for (const sp of spots) {
    p.set(...sp); q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6);
    s.set(0.6 + rand() * 1.4, 0.1 + rand() * 0.18, 0.3 + rand() * 0.4);
    m.compose(p, q, s); im.setMatrixAt(k++, m);
  }
  im.count = k; im.receiveShadow = true; im.castShadow = true;
  scene.add(im);
}

function buildShelter(scene, b, x, z) {
  // glass waiting shelter (wiata) with a backlit poster
  const y = PLAT_Y;
  const glass = new THREE.MeshStandardMaterial({ color: 0x9ab4c8, transparent: true, opacity: 0.18, roughness: 0.15, metalness: 0.2, depthWrite: false });
  for (const s of [-1, 1]) {
    for (const zz of [-0.7, 0.7]) box(b, 0.06, 2.5, 0.06, M.steel, x + s * 1.9, y + 1.25, z + zz);
  }
  box(b, 4.0, 0.1, 1.7, M.steel, x, y + 2.55, z);
  box(b, 4.0, 0.1, 1.6, M.snow, x, y + 2.64, z);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 2.2), glass); back.position.set(x, y + 1.3, z + 0.7); scene.add(back);
  for (const s of [-1, 1]) { const side = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.2), glass); side.position.set(x + s * 1.9, y + 1.3, z); side.rotation.y = Math.PI / 2; scene.add(side); }
  const pt = T.poster(3);
  const pm = std({ map: pt, emissive: 0xffffff, emissiveMap: pt, emissiveIntensity: 1.3 });
  box(b, 1.3, 1.9, 0.12, M.steel, x + 1.9, y + 1.25, z - 0.2, Math.PI / 2);
  for (const s of [-1, 1]) put(b, new THREE.PlaneGeometry(1.15, 1.75), pm, x + 1.9 + s * 0.065, y + 1.25, z - 0.2, 0, s * Math.PI / 2, 0, 1, 1, 1, { noShadow: true });
  bench(b, x - 0.2, z + 0.35, Math.PI, false);
  addCollider(x - 1.95, x + 1.95, -1, y + 3, z + 0.65, z + 0.75, 'metal');
  addCollider(x + 1.8, x + 2.0, -1, y + 3, z - 0.8, z + 0.75, 'metal');
  addCollider(x - 2.0, x - 1.8, -1, y + 3, z - 0.8, z + 0.75, 'metal');
}

function buildPosters(scene, b) {
  // poster frames on the building wall
  const spots = [[-12, 0], [-7.5, 1], [3, 2], [7.0, 3], [-16, 2], [11, 0]];
  for (const [x, k] of spots) {
    const tex = T.poster(k);
    const mat = std({ map: tex, roughness: 0.5, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 });
    box(b, 1.1, 1.55, 0.05, M.castIron, x, PLAT_Y + 1.7, P1.maxZ - 0.03);
    put(b, new THREE.PlaneGeometry(0.98, 1.43), mat, x, PLAT_Y + 1.7, P1.maxZ - 0.06, 0, Math.PI, 0, 1, 1, 1, { noShadow: true });
  }
}

// ------------------------------------------------------------------
// Main build
// ------------------------------------------------------------------
export function buildStation(scene) {
  initMaterials();
  const b = new Batcher();
  const updaters = [];

  buildTracks(scene, b);
  buildPlatform(b, P1.minX, P1.maxX, P1.minZ, P1.maxZ, [-1]);
  buildPlatform(b, P2.minX, 95, P2.minZ, P2.maxZ, [-1, 1]);
  buildRamp(b, 95, 103, 5.2, 11.2, PLAT_Y, 0.02);
  buildRamp(b, 95, 103, -8.4, -2.6, PLAT_Y, BALLAST_Y + 0.02);
  // west ends: low concrete end walls
  box(b, 0.3, 1.0, P1.maxZ - P1.minZ, M.concrete, P1.minX + 0.15, PLAT_Y + 0.5, (P1.minZ + P1.maxZ) / 2);
  box(b, 0.3, 1.0, P2.maxZ - P2.minZ, M.concrete, P2.minX + 0.15, PLAT_Y + 0.5, (P2.minZ + P2.maxZ) / 2);
  addCollider(P1.minX - 0.2, P1.minX + 0.3, -1, PLAT_Y + 1.1, P1.minZ, P1.maxZ, 'concrete');
  addCollider(P2.minX - 0.2, P2.minX + 0.3, -1, PLAT_Y + 1.1, P2.minZ, P2.maxZ, 'concrete');
  // railing along the back of platform 1 outside the building
  for (const [xa, xb] of [[-95, -30], [30, 95]]) {
    for (let x = xa; x <= xb; x += 2.5) put(b, new THREE.CylinderGeometry(0.03, 0.03, 1.1, 6), M.castIron, x, PLAT_Y + 0.55, P1.maxZ - 0.1);
    for (const yy of [1.1, 0.55]) put(b, new THREE.CylinderGeometry(0.03, 0.03, xb - xa, 6), M.castIron, (xa + xb) / 2, PLAT_Y + yy, P1.maxZ - 0.1, 0, 0, Math.PI / 2);
    addCollider(xa, xb, -1, PLAT_Y + 1.15, P1.maxZ - 0.2, P1.maxZ + 0.5, 'metal');
  }

  const bld = buildBuilding(scene, b, updaters);
  const can1 = buildCanopy1(scene, b);
  buildCanopy2(scene, b);
  buildPosters(scene, b);
  const cat = buildCatenary(scene, b);
  buildFence(scene, b);
  buildFreight(scene, b);
  buildKiosk(scene, b, -42, 9.6);
  const tree = buildChristmasTree(scene, b, -36, 9.8);
  snowPiles(scene);
  buildShelter(scene, b, 40, -5.5);
  buildShelter(scene, b, -40, -5.5);

  // benches
  for (const x of [-21, -14.5, -3.5, 3.5, 21.5, 27.5]) bench(b, x, 11.2, Math.PI, false);
  for (const x of [-24.5, -10.5, 10.5]) bench(b, x, 6.2, Math.PI, false);
  for (const x of [-20, -12, -4, 4, 12, 20]) { bench(b, x, -4.95, Math.PI, false); bench(b, x, -6.05, 0, false); }
  for (const x of [-55, -75, 55, 75]) bench(b, x, 9.5, Math.PI, true);
  for (const x of [-56, 56]) { bench(b, x, -4.95, Math.PI, true); bench(b, x, -6.05, 0, true); }
  // bins
  for (const x of [-26, -7, 24.5, 33, -33, 50, -50]) bin(b, x, 10.9);
  for (const x of [-27, -8, 9, 27, -50, 50]) bin(b, x, -4.2);

  // lamp posts beyond the canopies
  for (let x = -88; x <= -36; x += 13) classicLampPost(scene, b, x, 7.2);
  for (let x = 37; x <= 92; x += 13) classicLampPost(scene, b, x, 7.2);
  for (let x = -88; x <= -30; x += 14.5) { ledLampPost(scene, b, x, -5.5, 1); ledLampPost(scene, b, x + 0.01, -5.5, -1); }
  for (let x = 31; x <= 92; x += 14.5) { ledLampPost(scene, b, x, -5.5, 1); ledLampPost(scene, b, x + 0.01, -5.5, -1); }
  // crossing lamp
  classicLampPost(scene, b, 101, 4.0);

  // signage
  const nameTex = T.stationSign('NOWY SĄCZ');
  for (const x of [-18, 18]) signBoard(scene, b, nameTex, 3.2, 0.6, x, PLAT_Y + 3.15, 3.2, 0, 0);
  for (const x of [-62, 66]) signBoard(scene, b, nameTex, 3.2, 0.6, x, PLAT_Y + 2.6, 3.0, 0, 2);
  for (const x of [-52, 52]) signBoard(scene, b, nameTex, 3.2, 0.6, x, PLAT_Y + 2.6, -5.5, 0, 2);
  for (const x of [-14, 14]) signBoard(scene, b, nameTex, 3.2, 0.6, x, PLAT_Y + 3.2, -5.5, 0, 0);
  const p1 = T.peronSign('1', '1');
  for (const x of [-27, 27]) signBoard(scene, b, p1, 1.2, 0.6, x, PLAT_Y + 3.3, 7.5, Math.PI / 2, 0);
  const p2 = T.peronSign('2', '1·2');
  for (const x of [-22, 22]) signBoard(scene, b, p2, 1.2, 0.6, x, PLAT_Y + 3.1, -5.5, Math.PI / 2, 0);
  signBoard(scene, b, T.infoSign('Kasy biletowe', 'Tickets', '🎫'), 2.0, 0.5, -10, PLAT_Y + 3.4, 9.6, 0, 0, 0.7);
  signBoard(scene, b, T.infoSign('Poczekalnia', 'Waiting room', '🪑'), 2.0, 0.5, 9, PLAT_Y + 3.4, 9.6, 0, 0, 0.7);
  signBoard(scene, b, T.infoSign('Wyjście', 'Exit · Miasto', '⇧', '#1e6b2e'), 2.0, 0.5, 0, PLAT_Y + 3.4, 9.6, 0, 0, 0.9);
  signBoard(scene, b, T.infoSign('Przejście', 'do peronu 2', '→'), 2.0, 0.5, 60, PLAT_Y + 2.4, 10.5, Math.PI / 2, 2, 0.7);
  // whistle sign before the station
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6), std({ map: T.warningSign() }));
  ws.position.set(-360, 2.4, 2.8); ws.rotation.y = -Math.PI / 2; scene.add(ws);
  put(b, new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6), M.steel, -360, 1.2, 2.82);

  // platform clock (double sided) under canopy
  const pc = makeClock(0.4, false);
  pc.group.position.set(-5, PLAT_Y + 3.2, 4.4); pc.group.rotation.y = Math.PI / 2; scene.add(pc.group);
  put(b, new THREE.CylinderGeometry(0.02, 0.02, 0.8, 6), M.castIron, -5, PLAT_Y + 3.85, 4.4);
  updaters.push(pc.update);
  const pc2 = makeClock(0.4, false);
  pc2.group.position.set(0, PLAT_Y + 3.05, -5.5); pc2.group.rotation.y = Math.PI / 2; scene.add(pc2.group);
  updaters.push(pc2.update);

  // departure boards
  const board = new T.DepartureBoard();
  const boardMat = std({ color: 0x000000, emissive: 0xffffff, emissiveMap: board.tex, emissiveIntensity: 1.4, roughness: 0.3 });
  const mkBoard = (x, y, z, ry, dbl) => {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; scene.add(g);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.92, 0.18), M.steelDark); g.add(housing);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(2.56, 0.8), boardMat); f.position.z = 0.095; g.add(f);
    if (dbl) { const k = new THREE.Mesh(new THREE.PlaneGeometry(2.56, 0.8), boardMat); k.position.z = -0.095; k.rotation.y = Math.PI; g.add(k); }
    for (const s of [-1, 1]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.7, 4), M.black); r.position.set(s * 1.1, 0.8, 0); g.add(r); }
  };
  mkBoard(4.5, PLAT_Y + 3.1, 7.6, Math.PI, true);
  mkBoard(-8, PLAT_Y + 3.0, -5.5, 0, true);

  // signals
  const sigEntry = buildSignal(scene, b, -150, 2.9, -Math.PI / 2);
  const sigExit = buildSignal(scene, b, 112, 2.9, -Math.PI / 2);
  updaters.push((now, dt) => { sigEntry.update(dt); sigExit.update(dt); });

  b.build(scene);

  return {
    updaters, board, sigEntry, sigExit, garland: can1.garland, garColors: can1.garColors, tree, winMats: bld.winMatsLit, contactY: cat.contactY,
  };
}
