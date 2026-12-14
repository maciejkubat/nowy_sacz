import * as THREE from 'three';
import * as T from './textures.js';
import { addColliderBox, mulberry32, PLAT_Y, clamp } from './util.js';
import { M, addLamp } from './station.js';

const W = 0.95, H = 1.86, D = 0.8;

function std(o) { return new THREE.MeshStandardMaterial(o); }

function bottleGeo() {
  const pts = [];
  const prof = [[0, 0], [0.032, 0], [0.036, 0.01], [0.036, 0.15], [0.03, 0.18], [0.014, 0.215], [0.013, 0.24], [0.015, 0.245], [0.015, 0.26], [0, 0.26]];
  for (const [x, y] of prof) pts.push(new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, 12);
}

function instancedEmissiveColor(mat, k = 0.45) {
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #if defined( USE_INSTANCING_COLOR ) || defined( USE_COLOR )
        totalEmissiveRadiance += vColor * ${k.toFixed(2)};
      #endif`);
  };
  return mat;
}

class Machine {
  constructor(kind, scene, x, z, ry, opts = {}) {
    this.kind = kind; this.busy = false; this.t = 0; this.anim = null;
    this.group = new THREE.Group();
    this.group.position.set(x, PLAT_Y, z);
    this.group.rotation.y = ry;
    scene.add(this.group);
    this.w = opts.w || W;
    this.pos = new THREE.Vector3(x, PLAT_Y + 1.1, z);
    this.front = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry));
    const c = this.front;
    const cxz = Math.abs(c.x) > 0.5;
    addColliderBox(x, PLAT_Y + H / 2, z, cxz ? D : this.w, H, cxz ? this.w : D, 'metal');
  }
  local(x, y, z) { return new THREE.Vector3(x, y, z).applyMatrix4(this.group.matrixWorld); }
}

// ------------------------------------------------------------------
const HIDDEN = new THREE.MeshBasicMaterial({ visible: false });
function cabinet(m, sideTex, bodyColor, headerTex, opts = {}) {
  const w = m.w;
  const body = std({ color: bodyColor, roughness: 0.35, metalness: 0.55 });
  const sideMat = std({ map: sideTex, roughness: 0.4, metalness: 0.2 });
  const mats = [sideMat, sideMat, body, body, opts.window ? HIDDEN : body, body];
  if (opts.window) {
    // front panels framing the glass window (the cabinet front itself is open)
    const [gx, gy, gw, gh] = opts.window;
    const fm = std({ color: bodyColor, roughness: 0.35, metalness: 0.55 });
    const top = H - (gy + gh / 2), bot = gy - gh / 2;
    const panels = [
      [0, gy + gh / 2 + top / 2, w, top],
      [0, bot / 2, w, bot],
      [(-w / 2 + (gx - gw / 2)) / 2, gy, (gx - gw / 2) + w / 2, gh],
      [((gx + gw / 2) + w / 2) / 2, gy, w / 2 - (gx + gw / 2), gh],
    ];
    for (const [px, py, pw, ph] of panels) {
      if (pw <= 0.001 || ph <= 0.001) continue;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), fm); p.position.set(px, py, D / 2 + 0.001); m.group.add(p);
    }
    // inner side walls / top / bottom of the display compartment
    const inner = std({ color: 0x20242a, roughness: 0.6 });
    const sideL = new THREE.Mesh(new THREE.PlaneGeometry(D - 0.05, H - 0.1), inner); sideL.rotation.y = Math.PI / 2; sideL.position.set(-w / 2 + 0.02, H / 2, 0); m.group.add(sideL);
    const sideR = new THREE.Mesh(new THREE.PlaneGeometry(D - 0.05, H - 0.1), inner); sideR.rotation.y = -Math.PI / 2; sideR.position.set(w / 2 - 0.02, H / 2, 0); m.group.add(sideR);
  }
  const cab = new THREE.Mesh(new THREE.BoxGeometry(w, H, D), mats);
  cab.position.set(0, H / 2, 0); cab.castShadow = true; cab.receiveShadow = true;
  m.group.add(cab);
  // plinth
  const pl = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, 0.08, D - 0.04), M.black); pl.position.y = 0.04; m.group.add(pl);
  // header
  if (headerTex) {
    const hm = std({ map: headerTex, emissive: 0xffffff, emissiveMap: headerTex, emissiveIntensity: 1.7, roughness: 0.3 });
    const h = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.06, 0.26), hm); h.position.set(0, H - 0.17, D / 2 + 0.006); m.group.add(h);
  }
  // snow on top
  return { body };
}

function glassPane(m, x, y, w, h) {
  const g = new THREE.Mesh(new THREE.PlaneGeometry(w, h), std({ color: 0xaac8e0, transparent: true, opacity: 0.12, roughness: 0.14, metalness: 0.4, depthWrite: false }));
  g.position.set(x, y, D / 2 + 0.012); g.renderOrder = 4; m.group.add(g);
  // frame
  const fm = M.steelDark;
  for (const [fx, fy, fw, fh] of [[x, y + h / 2 + 0.015, w + 0.06, 0.03], [x, y - h / 2 - 0.015, w + 0.06, 0.03], [x - w / 2 - 0.015, y, 0.03, h], [x + w / 2 + 0.015, y, 0.03, h]]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 0.03), fm); f.position.set(fx, fy, D / 2 + 0.01); m.group.add(f);
  }
  return g;
}

function recess(m, x, y, w, h, depth, lightCol = 0xffffff, intensity = 1.2) {
  // interior box (open front) lit by emissive back panel
  const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), std({ color: 0x000000, emissive: lightCol, emissiveIntensity: intensity }));
  back.position.set(x, y, D / 2 - depth); m.group.add(back);
  const inner = std({ color: 0xd8dde4, emissive: lightCol, emissiveIntensity: intensity * 0.25, roughness: 0.6, side: THREE.BackSide });
  const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, depth), inner);
  box.position.set(x, y, D / 2 - depth / 2 + 0.002); m.group.add(box);
  return back;
}

function keypad(m, x, y, cols = 3, rows = 4, color = 0xdddddd) {
  const btnMat = std({ color, roughness: 0.4, metalness: 0.3, emissive: 0x223355, emissiveIntensity: 0.4 });
  const buttons = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.022, 0.012), btnMat.clone());
    b.position.set(x + (c - (cols - 1) / 2) * 0.042, y - r * 0.034, D / 2 + 0.008); m.group.add(b); buttons.push(b);
  }
  return buttons;
}

function ledDisplay(m, x, y, w, h, text) {
  const c = T.cnv(256, 64), ctx = c.getContext('2d');
  const draw = (t) => {
    ctx.fillStyle = '#030a03'; ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#5dff6a'; ctx.font = 'bold 34px Consolas, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, 128, 34);
    tex.needsUpdate = true;
  };
  const tex = T.toTex(c, { clampEdge: true });
  draw(text);
  const d = new THREE.Mesh(new THREE.PlaneGeometry(w, h), std({ color: 0x000000, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.6 }));
  d.position.set(x, y, D / 2 + 0.008); m.group.add(d);
  return draw;
}

function trayFlap(m, x, y, w) {
  const r = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, 0.02), M.black); r.position.set(x, y, D / 2 + 0.005); m.group.add(r);
  const flap = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, 0.16, 0.015), std({ color: 0x222831, roughness: 0.2, metalness: 0.6, transparent: true, opacity: 0.85 }));
  flap.position.set(x, y, D / 2 + 0.015); m.group.add(flap);
  const lbl = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.5, 0.03), std({ color: 0xffffff, emissive: 0x666666 })); lbl.position.set(x, y + 0.06, D / 2 + 0.024); m.group.add(lbl);
  return flap;
}

// ------------------------------------------------------------------
// Drinks
// ------------------------------------------------------------------
function buildDrinks(m) {
  const header = T.vendingHeader('NAPOJE', 'zimne · orzeźwiające', '#0a5fb0', '#13a0e0');
  const gx = -0.12, gy = 1.05, gw = 0.62, gh = 1.1;
  cabinet(m, T.vendingSide('drinks'), 0x0b4c8c, header, { window: [gx, gy, gw, gh] });
  recess(m, gx, gy, gw, gh, 0.55, 0xeaf4ff, 0.9);
  glassPane(m, gx, gy, gw, gh);
  // shelves + bottles
  const shelves = 5, perRow = 6;
  const shelfMat = std({ color: 0xc8ccd2, metalness: 0.7, roughness: 0.35 });
  for (let s = 0; s < shelves; s++) {
    const sh = new THREE.Mesh(new THREE.BoxGeometry(gw - 0.02, 0.012, 0.45), shelfMat);
    sh.position.set(gx, gy - gh / 2 + 0.03 + s * (gh / shelves), D / 2 - 0.25); m.group.add(sh);
    const pt = new THREE.Mesh(new THREE.PlaneGeometry(gw - 0.02, 0.025), std({ color: 0xffffff, emissive: 0x888888 }));
    pt.position.set(gx, sh.position.y - 0.012, D / 2 - 0.02); m.group.add(pt);
  }
  const bmat = instancedEmissiveColor(std({ color: 0xffffff, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.92 }), 0.35);
  const n = shelves * perRow * 2;
  const bottles = new THREE.InstancedMesh(bottleGeo(), bmat, n);
  const colors = [0x8fd0ff, 0xff8a1a, 0x3a1a10, 0x4ad04a, 0xe8352d, 0xf4e04a];
  const mm = new THREE.Matrix4(), col = new THREE.Color();
  const slots = [];
  let k = 0;
  for (let s = 0; s < shelves; s++) for (let i = 0; i < perRow; i++) for (let dpt = 0; dpt < 2; dpt++) {
    const x = gx - gw / 2 + 0.06 + i * ((gw - 0.1) / (perRow - 1));
    const y = gy - gh / 2 + 0.036 + s * (gh / shelves);
    const z = D / 2 - 0.1 - dpt * 0.15;
    mm.makeTranslation(x, y, z); bottles.setMatrixAt(k, mm);
    col.set(colors[(i + s) % colors.length]); bottles.setColorAt(k, col);
    if (dpt === 0) slots.push({ k, x, y, z, s, i });
    k++;
  }
  m.group.add(bottles);
  // caps
  const capMat = instancedEmissiveColor(std({ color: 0xffffff, roughness: 0.5 }), 0.3);
  const caps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.016, 0.016, 0.02, 8), capMat, n);
  k = 0;
  for (let s = 0; s < shelves; s++) for (let i = 0; i < perRow; i++) for (let dpt = 0; dpt < 2; dpt++) {
    const x = gx - gw / 2 + 0.06 + i * ((gw - 0.1) / (perRow - 1));
    const y = gy - gh / 2 + 0.036 + s * (gh / shelves) + 0.265;
    mm.makeTranslation(x, y, D / 2 - 0.1 - dpt * 0.15); caps.setMatrixAt(k, mm);
    col.set([0xffffff, 0x1a7a2a, 0xc4122f, 0x2a56c4][(i + s * 2) % 4]); caps.setColorAt(k, col); k++;
  }
  m.group.add(caps);
  // control column
  const cx = 0.34;
  const pnl = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 1.1), std({ color: 0x0d2f55, roughness: 0.4, metalness: 0.5 })); pnl.position.set(cx, 1.05, D / 2 + 0.004); m.group.add(pnl);
  m.display = ledDisplay(m, cx, 1.48, 0.17, 0.05, '3,50 zł');
  m.buttons = keypad(m, cx, 1.36);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.02), M.steel); slot.position.set(cx, 1.12, D / 2 + 0.01); m.group.add(slot);
  const card = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.03), M.black); card.position.set(cx, 0.98, D / 2 + 0.015); m.group.add(card);
  const cl = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.012), std({ color: 0x000000, emissive: 0x20ff60, emissiveIntensity: 3 })); cl.position.set(cx, 1.005, D / 2 + 0.031); m.group.add(cl);
  m.coinLight = cl;
  m.flap = trayFlap(m, -0.1, 0.3, 0.55);
  m.bottles = bottles; m.slots = slots; m.taken = new Set();
  m.products = [['Woda mineralna Górska 0,5 l', 3.5], ['Napój pomarańczowy 0,5 l', 4.5], ['Cola 0,5 l', 5.0], ['Herbata mrożona 0,5 l', 4.5], ['Napój energetyczny', 6.0], ['Lemoniada', 4.5]];
  m.colorsIdx = colors;
}

// ------------------------------------------------------------------
// Snacks (spirals)
// ------------------------------------------------------------------
function buildSnacks(m) {
  const header = T.vendingHeader('PRZEKĄSKI', 'słodkie · słone', '#d97a00', '#f2b400');
  const gx = -0.1, gy = 1.05, gw = 0.66, gh = 1.12;
  cabinet(m, T.vendingSide('snack'), 0x2a2a2e, header, { window: [gx, gy, gw, gh] });
  recess(m, gx, gy, gw, gh, 0.65, 0xfff4e0, 0.75);
  glassPane(m, gx, gy, gw, gh);
  const rows = 5, cols = 4;
  const atlas = T.snackAtlas();
  const prodMats = [];
  for (let i = 0; i < 8; i++) {
    const t = atlas.clone(); t.needsUpdate = true; t.repeat.set(1 / 8, 1); t.offset.set(i / 8, 0);
    prodMats.push(std({ map: t, roughness: 0.35, metalness: 0.2, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.3 }));
  }
  const helixPts = [];
  for (let i = 0; i <= 120; i++) { const a = i / 120 * Math.PI * 2 * 6; helixPts.push(new THREE.Vector3(Math.cos(a) * 0.055, Math.sin(a) * 0.055, -i / 120 * 0.5)); }
  const helixGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helixPts), 200, 0.004, 4);
  const wire = std({ color: 0xd8d8dc, metalness: 0.9, roughness: 0.25 });
  const shelfMat = std({ color: 0x9aa0a8, metalness: 0.6, roughness: 0.4 });
  const pkGeo = new THREE.BoxGeometry(0.12, 0.17, 0.03);
  m.slots = [];
  const rand = mulberry32(5);
  for (let r = 0; r < rows; r++) {
    const y = gy - gh / 2 + 0.05 + r * (gh / rows);
    const sh = new THREE.Mesh(new THREE.BoxGeometry(gw - 0.02, 0.01, 0.55), shelfMat); sh.position.set(gx, y - 0.01, D / 2 - 0.3); m.group.add(sh);
    for (let c = 0; c < cols; c++) {
      const x = gx - gw / 2 + 0.09 + c * ((gw - 0.18) / (cols - 1));
      const sp = new THREE.Mesh(helixGeo, wire); sp.position.set(x, y + 0.06, D / 2 - 0.04); m.group.add(sp);
      const pi = Math.floor(rand() * 8);
      const packets = [];
      for (let k = 0; k < 4; k++) {
        const p = new THREE.Mesh(pkGeo, prodMats[pi]); p.position.set(x, y + 0.09, D / 2 - 0.07 - k * 0.11); p.rotation.x = -0.08; m.group.add(p); packets.push(p);
      }
      const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.02), std({ color: 0xffffff, emissive: 0x777777 })); lab.position.set(x, y - 0.005, D / 2 - 0.005); m.group.add(lab);
      m.slots.push({ spiral: sp, packets, pi, x, y });
    }
  }
  const cx = 0.36;
  const pnl = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 1.1), std({ color: 0x18181c, roughness: 0.4, metalness: 0.5 })); pnl.position.set(cx, 1.05, D / 2 + 0.004); m.group.add(pnl);
  m.display = ledDisplay(m, cx, 1.48, 0.15, 0.05, 'WYBIERZ');
  m.buttons = keypad(m, cx, 1.36, 3, 4, 0xf0c040);
  const card = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.03), M.black); card.position.set(cx, 0.98, D / 2 + 0.015); m.group.add(card);
  m.flap = trayFlap(m, -0.1, 0.3, 0.6);
  m.names = ['Wafelek czekoladowy', 'Wafle orzechowe', 'Chipsy paprykowe', 'Baton karmelowy', 'Paluszki solone', 'Krakersy', 'Żelki owocowe', 'Pierniki toruńskie'];
  m.prices = [3.0, 3.5, 5.5, 3.5, 3.0, 4.0, 4.5, 6.0];
}

// ------------------------------------------------------------------
// Coffee
// ------------------------------------------------------------------
function buildCoffee(m) {
  cabinet(m, T.vendingSide('coffee'), 0x1b100a, null);
  const pt = T.coffeePanel();
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 1.32), std({ map: pt, emissive: 0xffffff, emissiveMap: pt, emissiveIntensity: 1.25, roughness: 0.25 }));
  panel.position.set(-0.1, 1.15, D / 2 + 0.006); m.group.add(panel);
  // buttons column
  const cx = 0.36;
  const pnl = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 1.32), std({ color: 0x2a1a10, roughness: 0.3, metalness: 0.6 })); pnl.position.set(cx, 1.15, D / 2 + 0.004); m.group.add(pnl);
  m.display = ledDisplay(m, cx, 1.7, 0.15, 0.05, 'KAWA');
  m.buttons = [];
  for (let i = 0; i < 6; i++) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.015, 16), std({ color: 0xffd27a, emissive: 0xffb040, emissiveIntensity: 0.6 }));
    b.rotation.x = Math.PI / 2; b.position.set(cx, 1.55 - i * 0.075, D / 2 + 0.01); m.group.add(b); m.buttons.push(b);
  }
  const card = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.03), M.black); card.position.set(cx, 0.95, D / 2 + 0.015); m.group.add(card);
  // dispensing nook
  const ny = 0.62;
  const nook = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.32, 0.22), std({ color: 0x0d0d0d, roughness: 0.6, side: THREE.BackSide }));
  nook.position.set(-0.1, ny, D / 2 - 0.1); m.group.add(nook);
  const nl = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.012), std({ color: 0x000000, emissive: 0xfff0d0, emissiveIntensity: 4 })); nl.rotation.x = Math.PI / 2; nl.position.set(-0.1, ny + 0.155, D / 2 - 0.05); m.group.add(nl);
  const grate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.01, 0.18), M.steel); grate.position.set(-0.1, ny - 0.15, D / 2 - 0.1); m.group.add(grate);
  const frame = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.012, 6, 4), M.steel); frame.rotation.z = Math.PI / 4; frame.scale.set(1, 1.2, 1); frame.position.set(-0.1, ny, D / 2 + 0.005); m.group.add(frame);
  // cup + stream
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.026, 0.09, 16, 1, true), std({ color: 0xf4efe6, roughness: 0.6, side: THREE.DoubleSide }));
  cup.position.set(-0.1, ny - 0.1, D / 2 - 0.1); cup.visible = false; m.group.add(cup);
  const coffee = new THREE.Mesh(new THREE.CircleGeometry(0.032, 16), std({ color: 0x3a1c0a, roughness: 0.2 }));
  coffee.rotation.x = -Math.PI / 2; coffee.position.set(0, -0.04, 0); cup.add(coffee);
  const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.18, 6), std({ color: 0x3a1c0a, roughness: 0.1, emissive: 0x1a0a02 }));
  stream.position.set(-0.1, ny + 0.03, D / 2 - 0.1); stream.visible = false; m.group.add(stream);
  m.cup = cup; m.coffee = coffee; m.stream = stream;
  // steam sprites
  m.steam = [];
  const smat = new THREE.SpriteMaterial({ map: T.radialGlow('rgba(255,255,255,0.8)', 'rgba(255,255,255,0.2)', 64), transparent: true, depthWrite: false, opacity: 0 });
  for (let i = 0; i < 10; i++) { const s = new THREE.Sprite(smat.clone()); s.scale.set(0.08, 0.08, 1); m.group.add(s); m.steam.push({ s, t: i / 10 }); }
  m.drinks = [['Espresso', 5.0], ['Kawa czarna', 4.5], ['Cappuccino', 6.0], ['Latte', 6.5], ['Czekolada na gorąco', 5.5], ['Herbata z cytryną', 3.5]];
}

// ------------------------------------------------------------------
// Ticket machine (biletomat)
// ------------------------------------------------------------------
function buildTicket(m) {
  cabinet(m, T.vendingSide('ticket'), 0xd8dde3, T.vendingHeader('BILETY', 'biletomat · tickets', '#a00f26', '#d61f3a'));
  // sloped screen housing
  const scr = T.cnv(256, 192); T.drawTicketScreen(scr, 0);
  const st = T.toTex(scr, { clampEdge: true });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.32), std({ color: 0x000000, emissive: 0xffffff, emissiveMap: st, emissiveIntensity: 1.3, roughness: 0.1 }));
  screen.position.set(0, 1.35, D / 2 + 0.03); screen.rotation.x = -0.25; m.group.add(screen);
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.05), M.steelDark); bezel.position.set(0, 1.35, D / 2 + 0.005); bezel.rotation.x = -0.25; m.group.add(bezel);
  m.screenCanvas = scr; m.screenTex = st;
  // keypad for card PIN
  m.buttons = keypad(m, 0.15, 1.05, 3, 4, 0xc8c8c8);
  const card = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.05), M.black); card.position.set(-0.13, 1.0, D / 2 + 0.02); m.group.add(card);
  const cl = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.012), std({ color: 0x000000, emissive: 0x20a0ff, emissiveIntensity: 3 })); cl.position.set(-0.13, 1.035, D / 2 + 0.046); m.group.add(cl);
  const coin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.02), M.steel); coin.position.set(-0.13, 0.88, D / 2 + 0.01); m.group.add(coin);
  // ticket slot
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.03), M.black); slot.position.set(0, 0.72, D / 2 + 0.012); m.group.add(slot);
  const ticket = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.12), std({ color: 0xfff8e8, emissive: 0x333333, side: THREE.DoubleSide }));
  ticket.rotation.x = -Math.PI / 2 + 0.3; ticket.position.set(0, 0.72, D / 2 - 0.05); ticket.visible = false; m.group.add(ticket);
  m.ticket = ticket;
  // logo / instructions
  const ic = T.cnv(256, 128), ictx = ic.getContext('2d');
  ictx.fillStyle = '#1b3f8f'; ictx.fillRect(0, 0, 256, 128); ictx.fillStyle = '#fff'; ictx.font = 'bold 26px "Segoe UI"'; ictx.textAlign = 'center';
  ictx.fillText('1. Wybierz stację', 128, 40); ictx.fillText('2. Zapłać kartą', 128, 74); ictx.fillText('3. Odbierz bilet', 128, 108);
  const itex = T.toTex(ic, { clampEdge: true });
  const inst = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.2), std({ map: itex, emissive: 0xffffff, emissiveMap: itex, emissiveIntensity: 0.6 })); inst.position.set(0, 0.45, D / 2 + 0.005); m.group.add(inst);
}

// ------------------------------------------------------------------
export class VendingSystem {
  constructor(scene, audio, ui) {
    this.audio = audio; this.ui = ui;
    this.machines = [];
    this.wallet = 50.0;
    const P = Math.PI;
    const zw = 12 - D / 2 - 0.02;
    const add = (kind, x, z, ry, w) => {
      const m = new Machine(kind, scene, x, z, ry, { w });
      m.group.updateMatrixWorld(true);
      ({ drinks: buildDrinks, snacks: buildSnacks, coffee: buildCoffee, ticket: buildTicket })[kind](m);
      this.machines.push(m);
      return m;
    };
    add('drinks', 15.55, zw, P);
    add('snacks', 16.55, zw, P);
    add('coffee', 17.55, zw, P);
    add('ticket', 18.5, zw, P, 0.8);
    add('drinks', 8, -6.05, P);
    add('snacks', 8, -4.95, 0);
    for (const m of this.machines) m.group.updateMatrixWorld(true);
    // shared light in front of the P1 group + island group
    addLamp(new THREE.Vector3(17, PLAT_Y + 1.2, 10.4), 0xdfeaff, 6, 6, { always: true });
    addLamp(new THREE.Vector3(8, PLAT_Y + 1.2, -7.2), 0xdfeaff, 4, 5, { always: true });
    // glow pool on the platform
    for (const [x, z, w] of [[17, 10.9, 4.6], [8, -7.0, 1.6], [8, -4.0, 1.6]]) {
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(w, 1.6), new THREE.MeshBasicMaterial({ map: M.poolTex, color: 0x6688aa, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      pool.rotation.x = -Math.PI / 2; pool.position.set(x, PLAT_Y + 0.013, z); scene.add(pool);
    }
    // ambient hum sources
    this.humPositions = [new THREE.Vector3(17, PLAT_Y + 1, 11.2), new THREE.Vector3(8, PLAT_Y + 1, -5.5)];
  }

  nearest(cam) {
    let best = null, bd = 1e9;
    const dir = new THREE.Vector3(); cam.getWorldDirection(dir);
    for (const m of this.machines) {
      const to = m.pos.clone().sub(cam.position);
      const flat = new THREE.Vector3(to.x, 0, to.z);
      const d = flat.length();
      if (d > 2.0) continue;
      // must be in front of the machine and looking at it
      const side = cam.position.clone().sub(m.pos); side.y = 0;
      if (side.dot(m.front) < 0.1) continue;
      const look = dir.dot(to.normalize());
      if (look < 0.55) continue;
      const score = d - look;
      if (score < bd) { bd = score; best = m; }
    }
    return best;
  }

  hint(m) {
    if (!m) return '';
    if (m.busy) return '…';
    return { drinks: '[E] Kup napój', snacks: '[E] Kup przekąskę', coffee: '[E] Zamów kawę', ticket: '[E] Kup bilet' }[m.kind];
  }

  pay(price) {
    if (this.wallet + 1e-6 < price) { this.ui.toast('Brak środków na karcie… / Insufficient funds'); return false; }
    this.wallet -= price; this.ui.wallet(this.wallet); return true;
  }

  use(m) {
    if (!m || m.busy) return;
    const A = this.audio;
    const p = m.local(0, 1.0, D / 2);
    const pressButtons = (n) => { for (let i = 0; i < n; i++) setTimeout(() => { A.vendBeep(p, 1200 + i * 120); const b = m.buttons[Math.floor(Math.random() * m.buttons.length)]; if (b) { b.position.z -= 0.004; setTimeout(() => b.position.z += 0.004, 120); } }, i * 180); };
    if (m.kind === 'drinks') {
      const avail = m.slots.filter(s => !m.taken.has(s.k));
      if (!avail.length) { this.ui.toast('Automat pusty / Sold out'); return; }
      const s = avail[Math.floor(Math.random() * avail.length)];
      const [name, price] = m.products[(s.i + s.s) % m.products.length];
      if (!this.pay(price)) return;
      m.busy = true; m.taken.add(s.k);
      pressButtons(3);
      m.display(price.toFixed(2).replace('.', ',') + ' zł');
      setTimeout(() => { A.cardBeep(p); m.display('DZIĘKUJEMY'); }, 700);
      m.anim = { t: 0, dur: 2.6, slot: s, start: new THREE.Vector3(s.x, s.y, s.z), done: () => { this.ui.toast(`Kupiono: ${name} — ${price.toFixed(2).replace('.', ',')} zł`); this.ui.addItem('🥤'); } };
      setTimeout(() => A.vendMotor(p, 1.1), 900);
      setTimeout(() => A.vendClunk(p), 2100);
      setTimeout(() => { m.display('3,50 zł'); m.busy = false; }, 4200);
      setTimeout(() => { m.taken.delete(s.k); const mm = new THREE.Matrix4().makeTranslation(s.x, s.y, s.z); m.bottles.setMatrixAt(s.k, mm); m.bottles.instanceMatrix.needsUpdate = true; }, 45000);
    } else if (m.kind === 'snacks') {
      const avail = m.slots.filter(s => s.packets.some(p => p.visible));
      if (!avail.length) { this.ui.toast('Automat pusty / Sold out'); return; }
      const s = avail[Math.floor(Math.random() * avail.length)];
      const price = m.prices[s.pi], name = m.names[s.pi];
      if (!this.pay(price)) return;
      m.busy = true;
      pressButtons(2);
      m.display(price.toFixed(2).replace('.', ','));
      setTimeout(() => { A.cardBeep(p); }, 600);
      const pk = s.packets.find(p => p.visible);
      m.anim = { t: 0, dur: 3.2, slot: s, packet: pk, startZ: pk.position.z, startY: pk.position.y, rot0: s.spiral.rotation.z, done: () => { this.ui.toast(`Kupiono: ${name} — ${price.toFixed(2).replace('.', ',')} zł`); this.ui.addItem('🍫'); } };
      setTimeout(() => A.vendMotor(p, 1.6, 0.8), 800);
      setTimeout(() => A.vendClunk(p, true), 2500);
      setTimeout(() => { m.display('WYBIERZ'); m.busy = false; }, 4300);
    } else if (m.kind === 'coffee') {
      const [name, price] = m.drinks[Math.floor(Math.random() * m.drinks.length)];
      if (!this.pay(price)) return;
      m.busy = true;
      pressButtons(1);
      m.display('PRZYGOT.');
      setTimeout(() => A.cardBeep(p), 400);
      setTimeout(() => A.coffeeGrind(p, 2.2), 900);
      setTimeout(() => { A.vendClunk(p, true); m.cup.visible = true; m.coffee.position.y = -0.04; }, 3300);
      setTimeout(() => A.coffeePour(p, 3.6), 3700);
      m.anim = { t: 0, dur: 8.2, done: () => { this.ui.toast(`Gotowe: ${name} — ${price.toFixed(2).replace('.', ',')} zł ☕`); this.ui.addItem('☕'); } };
      setTimeout(() => { A.vendBeep(p, 1800); setTimeout(() => A.vendBeep(p, 1800), 200); setTimeout(() => A.vendBeep(p, 1800), 400); m.display('GOTOWE'); }, 7600);
      setTimeout(() => { m.cup.visible = false; m.display('KAWA'); m.busy = false; }, 11000);
    } else if (m.kind === 'ticket') {
      const price = 14.2;
      if (!this.pay(price)) return;
      m.busy = true;
      pressButtons(4);
      setTimeout(() => A.cardBeep(p), 900);
      m.anim = { t: 0, dur: 5.5, done: () => { this.ui.toast('Bilet: Nowy Sącz → Krynica-Zdrój, normalny, 14,20 zł 🎫'); this.ui.addItem('🎫'); } };
      setTimeout(() => A.ticketPrint(p, 2.4), 1500);
      setTimeout(() => { m.ticket.visible = false; T.drawTicketScreen(m.screenCanvas, 0); m.screenTex.needsUpdate = true; m.busy = false; }, 8500);
    }
  }

  update(dt, time) {
    for (const m of this.machines) {
      // idle coin light blink
      if (m.coinLight) m.coinLight.material.emissiveIntensity = (Math.sin(time * 3) > 0 ? 3 : 0.6);
      const a = m.anim;
      if (m.kind === 'coffee') {
        // steam over cup
        for (const st of m.steam) {
          st.t += dt * 0.6; if (st.t > 1) st.t -= 1;
          const on = m.cup.visible && (!a || a.t > 4.5);
          st.s.position.set(-0.1 + Math.sin(st.t * 9 + time) * 0.02, 0.6 + st.t * 0.35, D / 2 - 0.06 + st.t * 0.15);
          st.s.material.opacity = on ? Math.sin(st.t * Math.PI) * 0.25 : 0;
          st.s.scale.setScalar(0.05 + st.t * 0.12);
        }
      }
      if (!a) continue;
      a.t += dt;
      const t = a.t;
      if (m.kind === 'drinks') {
        const s = a.slot; const mm = new THREE.Matrix4();
        let pos = a.start.clone();
        if (t > 0.9 && t < 2.0) { const u = (t - 0.9) / 1.1; pos.z += u * 0.06; pos.x += Math.sin(u * 20) * 0.003; }
        else if (t >= 2.0) { const u = Math.min(1, (t - 2.0) / 0.35); pos.z += 0.06; pos.y = a.start.y + (0.24 - a.start.y) * (u * u); }
        if (t >= 2.4) mm.makeScale(0, 0, 0); else mm.makeTranslation(pos.x, pos.y, pos.z);
        m.bottles.setMatrixAt(s.k, mm); m.bottles.instanceMatrix.needsUpdate = true;
        if (t > 2.1 && t < 2.6) m.flap.rotation.x = Math.sin((t - 2.1) / 0.5 * Math.PI) * 0.4; else m.flap.rotation.x = 0;
      } else if (m.kind === 'snacks') {
        const s = a.slot, pk = a.packet;
        if (t > 0.8 && t < 2.4) {
          const u = (t - 0.8) / 1.6;
          s.spiral.rotation.z = a.rot0 - u * Math.PI * 2;
          pk.position.z = a.startZ + u * 0.11;
          for (const o of s.packets) if (o !== pk && o.visible) o.position.z += dt / 1.6 * 0.11 * 0;
        } else if (t >= 2.4 && t < 2.9) {
          const u = (t - 2.4) / 0.5;
          pk.position.y = a.startY + (0.26 - a.startY) * u * u; pk.rotation.x = -0.08 - u * 1.2; pk.position.z = a.startZ + 0.13;
        } else if (t >= 2.9 && pk.visible) {
          pk.visible = false;
          // shift remaining packets forward
          const rest = s.packets.filter(o => o.visible);
          rest.forEach((o, i) => { o.position.z = 0.4 - 0.07 - i * 0.11; });
          // restock later
          setTimeout(() => { s.packets.forEach((o, i) => { o.visible = true; o.position.z = 0.4 - 0.07 - i * 0.11; o.position.y = s.y + 0.09; o.rotation.x = -0.08; }); }, 60000);
        }
        if (t > 2.6 && t < 3.1) m.flap.rotation.x = Math.sin((t - 2.6) / 0.5 * Math.PI) * 0.4; else m.flap.rotation.x = 0;
      } else if (m.kind === 'coffee') {
        m.stream.visible = t > 3.7 && t < 7.3;
        if (m.stream.visible) m.stream.scale.x = m.stream.scale.z = 0.8 + Math.sin(t * 40) * 0.2;
        if (t > 3.7) m.coffee.position.y = -0.04 + Math.min(1, (t - 3.7) / 3.6) * 0.07;
      } else if (m.kind === 'ticket') {
        const prog = clamp((t - 1.5) / 2.4, 0, 1);
        if (t > 1.0 && t < 4.6 && Math.floor(t * 10) % 3 === 0) { T.drawTicketScreen(m.screenCanvas, Math.max(0.01, prog)); m.screenTex.needsUpdate = true; }
        if (t > 1.5) { m.ticket.visible = true; m.ticket.position.z = 0.4 - 0.05 + Math.min(1, (t - 1.5) / 2.4) * 0.09; }
      }
      if (t >= a.dur) { m.anim = null; a.done && a.done(); }
    }
  }
}
