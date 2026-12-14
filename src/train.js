import * as THREE from 'three';
import * as T from './textures.js';
import { colliders, RAIL_Y, PLAT_Y, TRACK_Z, clamp, smoothstep, mulberry32 } from './util.js';

const { CAR_L, SIDE_H, DOOR_X, DOOR_W, WIN_BOTTOM, WIN_TOP } = T;
const BODY_BOTTOM = 0.95, SIDE_TOP = BODY_BOTTOM + SIDE_H, ROOF_TOP = 3.85, HALF_W = 1.44, FLOOR_Y = 1.2;
const GAP = 0.6;
export const TRAIN_LEN = CAR_L * 3 + GAP * 2;
const STOP_X = 0;
const START_X = -830;
const END_X = 830;

function invertCanvas(src) {
  const c = T.cnv(src.width, src.height), ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.globalCompositeOperation = 'difference'; ctx.drawImage(src, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

function archShape(inset = 0) {
  // cross-section outline of the car body (z,y)
  const s = new THREE.Shape();
  const w = HALF_W - inset;
  s.moveTo(-w, BODY_BOTTOM + inset);
  s.lineTo(w, BODY_BOTTOM + inset);
  s.lineTo(w, SIDE_TOP);
  const R = 2.529, cy = ROOF_TOP - R;
  const a0 = Math.asin(w / R);
  for (let i = 1; i < 16; i++) {
    const a = a0 - (i / 16) * a0 * 2;
    s.lineTo(Math.sin(a) * R, cy + Math.cos(a) * R - inset);
  }
  s.lineTo(-w, SIDE_TOP);
  s.closePath();
  return s;
}

function shapeGeoUV(shape) {
  const g = new THREE.ShapeGeometry(shape);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + HALF_W) / (HALF_W * 2), (p.getY(i) - BODY_BOTTOM) / (ROOF_TOP - BODY_BOTTOM));
  return g;
}

export class Train {
  constructor(scene, env) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.position.set(START_X, RAIL_Y, TRACK_Z[0]);
    scene.add(this.root);
    this.cars = [];
    this.x = START_X; this.v = 0; this.state = 'hidden'; this.stateT = 0; this.waitT = 8;
    this.doorOpen = 0; this.doorTarget = 0;
    this.events = [];
    this.wheelAngle = 0;
    this.sparkT = 0; this.sparkLevel = 0;
    this.joint = 25;
    this.departTime = null;
    this.contactY = env.contactY;

    this.mats = this.makeMaterials(env);
    const specs = [{ cab: true, flip: true, panto: false }, { cab: false, flip: false, panto: true }, { cab: true, flip: false, panto: false }];
    specs.forEach((sp, i) => {
      const car = this.buildCar(sp, i);
      car.group.position.x = (1 - i) * (CAR_L + GAP);
      if (sp.flip) car.group.rotation.y = Math.PI;
      this.root.add(car.group);
      car.collider = { minX: 0, maxX: 0, minY: 0, maxY: RAIL_Y + 4.3, minZ: TRACK_Z[0] - 1.5, maxZ: TRACK_Z[0] + 1.5, surface: 'metal', dynamic: true, active: true, top: true };
      colliders.push(car.collider);
      this.cars.push(car);
    });
    // gangway bellows between cars
    for (const s of [-1, 1]) {
      const bel = new THREE.Mesh(new THREE.BoxGeometry(GAP + 0.1, 2.3, 1.6), this.mats.bellows);
      bel.position.set(s * (CAR_L / 2 + GAP / 2), 2.3, 0); this.root.add(bel);
    }
    this.buildLights();
    this.axles = [];
    for (let i = 0; i < 3; i++) for (const b of [-7.35, 7.35]) for (const a of [-1.25, 1.25]) this.axles.push((1 - i) * (CAR_L + GAP) + b + a);
    this.prevAxleJ = this.axles.map(() => 0);
    this.updateColliders();
    this.root.visible = false;
  }

  makeMaterials(env) {
    const m = {};
    m.roof = new THREE.MeshStandardMaterial({ color: 0x7d8288, roughness: 0.55, metalness: 0.4 });
    m.body = new THREE.MeshStandardMaterial({ color: 0xefe4c0, roughness: 0.45, metalness: 0.1 });
    m.blue = new THREE.MeshStandardMaterial({ color: 0x23407e, roughness: 0.45, metalness: 0.1 });
    m.under = new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.8, metalness: 0.4 });
    m.wheel = new THREE.MeshStandardMaterial({ color: 0x3a3a3c, roughness: 0.4, metalness: 0.8 });
    m.bellows = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95 });
    m.interiorWall = new THREE.MeshStandardMaterial({ color: 0xd8c8a4, emissive: 0xb09870, emissiveIntensity: 0.28, roughness: 0.8, side: THREE.DoubleSide });
    m.ceiling = new THREE.MeshStandardMaterial({ color: 0xe8dcc4, emissive: 0xe0d0a8, emissiveIntensity: 0.45, side: THREE.DoubleSide });
    m.floor = new THREE.MeshStandardMaterial({ color: 0x4a443c, emissive: 0x2a241c, emissiveIntensity: 0.6, roughness: 0.9 });
    m.seat = new THREE.MeshStandardMaterial({ color: 0x8a3a22, emissive: 0x5a2010, emissiveIntensity: 0.55, roughness: 0.8 });
    m.lightStrip = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xfff4e0, emissiveIntensity: 5 });
    m.glass = new THREE.MeshStandardMaterial({ color: 0x1a2a3a, transparent: true, opacity: 0.32, roughness: 0.14, metalness: 0.7, depthWrite: false });
    m.headOff = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff6e0, emissiveIntensity: 0, roughness: 0.2 });
    m.head = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e0, emissiveIntensity: 12, roughness: 0.2 });
    m.tail = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff1a0a, emissiveIntensity: 8 });
    m.passenger = [0x2a2f3a, 0x3a2a24, 0x1f2a22, 0x4a3a30, 0x2a2a2a].map(c => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.4, roughness: 0.9 }));
    m.sideNum = {};
    return m;
  }

  buildCar(spec, index) {
    const g = new THREE.Group();
    const car = { group: g, doors: [], spec, wheels: [] };
    const num = 'EN57-1712';
    const sides = { 1: T.trainSide(spec.cab, num, false), [-1]: T.trainSide(spec.cab, num, true) };
    const side = sides[1];
    // exterior sides (+ interior walls and window glass)
    for (const s of [-1, 1]) {
      const sd = sides[s];
      const sideMat = new THREE.MeshStandardMaterial({ map: sd.map, alphaMap: sd.alpha, alphaTest: 0.5, roughness: 0.42, metalness: 0.12 });
      const innerMat = this.mats.interiorWall.clone(); innerMat.alphaMap = sd.alpha; innerMat.alphaTest = 0.5;
      const glassMat = this.mats.glass.clone(); glassMat.alphaMap = invertCanvas(sd.alpha.image);
      const pg = new THREE.PlaneGeometry(CAR_L, SIDE_H);
      const p = new THREE.Mesh(pg, sideMat);
      p.position.set(0, BODY_BOTTOM + SIDE_H / 2, s * HALF_W); if (s < 0) p.rotation.y = Math.PI;
      p.castShadow = true; p.receiveShadow = true; g.add(p);
      const ip = new THREE.Mesh(pg, innerMat); ip.position.set(0, BODY_BOTTOM + SIDE_H / 2, s * (HALF_W - 0.06)); if (s < 0) ip.rotation.y = Math.PI; g.add(ip);
      const gp = new THREE.Mesh(pg, glassMat); gp.position.set(0, BODY_BOTTOM + SIDE_H / 2, s * (HALF_W - 0.025)); if (s < 0) gp.rotation.y = Math.PI; gp.renderOrder = 4; g.add(gp);
    }
    // roof shell
    const R = 2.529, a = Math.asin(HALF_W / R);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(R, R, CAR_L, 28, 1, true, Math.PI / 2 - a, a * 2), this.mats.roof);
    roof.rotation.z = Math.PI / 2; roof.position.y = ROOF_TOP - R; roof.castShadow = true;
    // CylinderGeometry rotated: ensure arc on top
    roof.geometry.rotateY(0);
    g.add(roof);
    const ceil = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.12, R - 0.12, CAR_L - 0.2, 20, 1, true, Math.PI / 2 - a, a * 2), this.mats.ceiling);
    ceil.rotation.z = Math.PI / 2; ceil.position.y = ROOF_TOP - R - 0.02; g.add(ceil);
    // roof details: vents, resistor boxes, horn
    for (let x = -8; x <= 8; x += 4) { const v = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.14, 0.5), this.mats.roof); v.position.set(x, ROOF_TOP + 0.04, 0); g.add(v); }
    // light strips inside
    for (const z of [-0.55, 0.55]) { const ls = new THREE.Mesh(new THREE.BoxGeometry(CAR_L - 1.5, 0.03, 0.12), this.mats.lightStrip); ls.position.set(0, ROOF_TOP - 0.2, z); g.add(ls); }
    // floor
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(CAR_L - 0.1, HALF_W * 2 - 0.1), this.mats.floor); fl.rotation.x = -Math.PI / 2; fl.position.y = FLOOR_Y; g.add(fl);
    // end walls
    const endMat = spec.cab ? null : this.mats.body;
    const ends = [-1, 1];
    for (const e of ends) {
      const isCab = spec.cab && e < 0;
      let mat;
      if (isCab) {
        const ft = T.trainFront(num, 'KRYNICA-ZDRÓJ');
        mat = new THREE.MeshStandardMaterial({ map: ft.map, emissiveMap: ft.emissiveMap, emissive: 0xffffff, emissiveIntensity: 2.5, roughness: 0.35, metalness: 0.1 });
      } else mat = this.mats.body;
      const eg = shapeGeoUV(archShape());
      const em = new THREE.Mesh(eg, mat);
      em.rotation.y = e < 0 ? -Math.PI / 2 : Math.PI / 2;
      em.position.x = e * CAR_L / 2;
      em.castShadow = true; g.add(em);
      // inner face
      const ie = new THREE.Mesh(shapeGeoUV(archShape(0.08)), this.mats.interiorWall);
      ie.rotation.y = e < 0 ? Math.PI / 2 : -Math.PI / 2; ie.position.x = e * (CAR_L / 2 - 0.05); g.add(ie);
      if (isCab) this.addCabDetails(g, car);
      else {
        // gangway door frame
        const gd = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.95), this.mats.bellows);
        gd.rotation.y = e < 0 ? -Math.PI / 2 : Math.PI / 2; gd.position.set(e * (CAR_L / 2 + 0.005), FLOOR_Y + 0.98, 0); g.add(gd);
      }
    }
    // doors (two leaves per opening per side)
    const dt = T.trainDoor();
    const doorMat = new THREE.MeshStandardMaterial({ map: dt.map, emissiveMap: dt.emissiveMap, emissive: 0xffffff, emissiveIntensity: 1.0, roughness: 0.42, metalness: 0.1 });
    const leafW = DOOR_W / 2, leafH = 2.13;
    for (const dx of DOOR_X) for (const s of [-1, 1]) for (const l of [-1, 1]) {
      const leaf = new THREE.Mesh(new THREE.PlaneGeometry(leafW, leafH), doorMat);
      leaf.position.set(dx + l * leafW / 2, BODY_BOTTOM + leafH / 2 + 0.01, s * (HALF_W + 0.012));
      if (s < 0) leaf.rotation.y = Math.PI;
      if (l > 0) leaf.scale.x = -1;
      leaf.castShadow = true;
      leaf.userData = { base: leaf.position.x, dir: l };
      g.add(leaf); car.doors.push(leaf);
      // step under door
    }
    for (const dx of DOOR_X) for (const s of [-1, 1]) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(DOOR_W, 0.06, 0.3), this.mats.under); st.position.set(dx, BODY_BOTTOM - 0.05, s * (HALF_W - 0.1)); g.add(st);
      // vestibule floor light
      const vf = new THREE.Mesh(new THREE.PlaneGeometry(DOOR_W, 1.2), this.mats.floor); vf.rotation.x = -Math.PI / 2; vf.position.set(dx, BODY_BOTTOM + 0.02, s * (HALF_W - 0.6)); g.add(vf);
    }
    // vestibule partitions
    for (const dx of DOOR_X) for (const o of [-1, 1]) for (const s of [-1, 1]) {
      const pw = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.0, 0.7), this.mats.interiorWall);
      pw.position.set(dx + o * (DOOR_W / 2 + 0.15), FLOOR_Y + 1.0, s * (HALF_W - 0.45)); g.add(pw);
    }
    // seats (instanced)
    const seatGeo = this.seatGeometry();
    const seatPos = [];
    const zones = [[spec.cab ? -CAR_L / 2 + 2.8 : -CAR_L / 2 + 0.8, DOOR_X[0] - DOOR_W / 2 - 0.4], [DOOR_X[0] + DOOR_W / 2 + 0.4, DOOR_X[1] - DOOR_W / 2 - 0.4], [DOOR_X[1] + DOOR_W / 2 + 0.4, CAR_L / 2 - 0.8]];
    for (const [z0, z1] of zones) {
      const n = Math.floor((z1 - z0) / 1.7);
      for (let i = 0; i < n; i++) {
        const xc = z0 + 0.85 + i * 1.7;
        for (const zz of [-0.92, 0.92]) for (const f of [-1, 1]) seatPos.push([xc + f * 0.5, zz, f]);
      }
    }
    const seats = new THREE.InstancedMesh(seatGeo, this.mats.seat, seatPos.length);
    const mm = new THREE.Matrix4();
    seatPos.forEach(([x, z, f], i) => { mm.makeRotationY(f > 0 ? Math.PI : 0); mm.setPosition(x, FLOOR_Y, z); seats.setMatrixAt(i, mm); });
    g.add(seats);
    // passengers sitting
    const rand = mulberry32(index * 31 + 5);
    const body = new THREE.CapsuleGeometry(0.2, 0.45, 4, 8);
    const head = new THREE.SphereGeometry(0.12, 10, 8);
    for (const [x, z, f] of seatPos) {
      if (rand() > 0.28) continue;
      const pm = this.mats.passenger[Math.floor(rand() * this.mats.passenger.length)];
      const b = new THREE.Mesh(body, pm); b.position.set(x + (f > 0 ? 0.05 : -0.05), FLOOR_Y + 0.75, z + (rand() - 0.5) * 0.3); g.add(b);
      const h = new THREE.Mesh(head, this.mats.passenger[1]); h.position.set(b.position.x, FLOOR_Y + 1.25, b.position.z); g.add(h);
    }
    // underframe & bogies
    const uf = new THREE.Mesh(new THREE.BoxGeometry(CAR_L - 1, 0.28, HALF_W * 2 - 0.1), this.mats.under); uf.position.y = BODY_BOTTOM - 0.1; g.add(uf);
    for (const x of [-3.5, 0, 3.5]) { const eb = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.5, 1.9), this.mats.under); eb.position.set(x, BODY_BOTTOM - 0.45, 0); eb.castShadow = true; g.add(eb); }
    const wheelGeo = new THREE.CylinderGeometry(0.47, 0.47, 0.13, 22);
    wheelGeo.rotateX(Math.PI / 2);
    for (const bx of [-7.35, 7.35]) {
      const frame = new THREE.Group(); frame.position.set(bx, 0, 0); g.add(frame);
      for (const s of [-1, 1]) {
        const sf = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.32, 0.18), this.mats.under); sf.position.set(0, 0.62, s * 1.0); frame.add(sf);
        for (const a of [-0.6, 0.6]) { const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.25, 10), this.mats.wheel); sp.position.set(a, 0.88, s * 1.0); frame.add(sp); }
        for (const a of [-1.25, 1.25]) { const ab = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.22, 12), this.mats.under); ab.rotation.x = Math.PI / 2; ab.position.set(a, 0.47, s * 1.0); frame.add(ab); }
      }
      const tb = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 2.0), this.mats.under); tb.position.set(0, 0.7, 0); frame.add(tb);
      for (const a of [-1.25, 1.25]) {
        const axle = new THREE.Group(); axle.position.set(a, 0.47, 0); frame.add(axle);
        for (const s of [-1, 1]) { const w = new THREE.Mesh(wheelGeo, this.mats.wheel); w.position.z = s * 0.72; w.castShadow = true; axle.add(w);
          const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.08, 0.14), this.mats.under); spoke.position.z = s * 0.79; axle.add(spoke); }
        const ax = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.6, 8), this.mats.under); ax.rotation.x = Math.PI / 2; axle.add(ax);
        car.wheels.push(axle);
      }
    }
    // pantograph
    if (spec.panto) this.buildPantograph(g, car);
    // window light spilling onto the platforms
    const spillTex = T.lightSpillTex(side.wins);
    const spillMat = new THREE.MeshBasicMaterial({ map: spillTex, color: 0xffd9a0, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false });
    car.spill = [];
    for (const s of [-1, 1]) {
      const sp = new THREE.Mesh(new THREE.PlaneGeometry(CAR_L, 3.2), spillMat);
      sp.rotation.x = -Math.PI / 2;
      if (s < 0) sp.rotation.z = Math.PI;
      sp.position.set(0, PLAT_Y - RAIL_Y + 0.02, s * (1.72 + 1.6));
      sp.renderOrder = 2;
      g.add(sp); car.spill.push(sp);
    }
    car.spillMat = spillMat;
    return car;
  }

  seatGeometry() {
    const cushion = new THREE.BoxGeometry(0.46, 0.12, 0.95); cushion.translate(0, 0.45, 0);
    const back = new THREE.BoxGeometry(0.1, 0.7, 0.95); back.translate(-0.24, 0.8, 0); back.rotateZ(0);
    const leg = new THREE.BoxGeometry(0.3, 0.4, 0.06); leg.translate(0, 0.2, 0);
    const parts = [cushion, back, leg].map(gg => gg.toNonIndexed());
    let n = 0; for (const p of parts) n += p.attributes.position.count;
    const P = new Float32Array(n * 3), Nn = new Float32Array(n * 3); let o = 0;
    for (const p of parts) { P.set(p.attributes.position.array, o * 3); Nn.set(p.attributes.normal.array, o * 3); o += p.attributes.position.count; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
    return g;
  }

  addCabDetails(g, car) {
    const x = -CAR_L / 2;
    // headlights (2 low + 1 top), tail lights
    const housing = new THREE.CylinderGeometry(0.13, 0.13, 0.12, 16); housing.rotateZ(Math.PI / 2);
    const lens = new THREE.CircleGeometry(0.1, 16); lens.rotateY(-Math.PI / 2);
    car.heads = []; car.tails = [];
    for (const [z, y] of [[-1.05, BODY_BOTTOM + 0.55], [1.05, BODY_BOTTOM + 0.55], [0, BODY_BOTTOM + 2.78]]) {
      const h = new THREE.Mesh(housing, this.mats.under); h.position.set(x - 0.05, y, z); g.add(h);
      const l = new THREE.Mesh(lens, this.mats.headOff); l.position.set(x - 0.115, y, z); g.add(l);
      car.heads.push(l);
    }
    for (const z of [-0.7, 0.7]) {
      const l = new THREE.Mesh(new THREE.CircleGeometry(0.07, 14), this.mats.headOff); l.geometry.rotateY(-Math.PI / 2); l.position.set(x - 0.02, BODY_BOTTOM + 0.55, z); g.add(l);
      car.tails.push(l);
    }
    // buffers and coupler
    for (const z of [-0.88, 0.88]) {
      const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.45, 12), this.mats.under); sh.rotation.z = Math.PI / 2; sh.position.set(x - 0.22, 1.05, z); g.add(sh);
      const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 18), this.mats.wheel); pl.rotation.z = Math.PI / 2; pl.position.set(x - 0.46, 1.05, z); g.add(pl);
    }
    const hook = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.12), this.mats.under); hook.position.set(x - 0.2, 1.0, 0); g.add(hook);
    // snow plough
    const pg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.55, 2.5), this.mats.under); pg.position.set(x - 0.3, 0.45, 0); pg.rotation.z = -0.35; g.add(pg);
    // wipers
    for (const z of [-0.7, 0.7]) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.7, 0.03), this.mats.under); w.position.set(x - 0.02, BODY_BOTTOM + 1.1 + 0.2, z); w.rotation.x = z > 0 ? 0.6 : -0.6; g.add(w); }
    // horns on roof
    for (const z of [-0.25, 0.25]) { const hn = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.35, 10, 1, true), this.mats.wheel); hn.rotation.z = Math.PI / 2; hn.position.set(x + 0.6, ROOF_TOP + 0.05, z); g.add(hn); }
    // snow crust on front bottom
    const sn = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.25, 2.6), new THREE.MeshStandardMaterial({ color: 0xe8eef8, roughness: 0.8 })); sn.position.set(x - 0.05, BODY_BOTTOM + 0.05, 0); g.add(sn);
    car.frontX = x;
  }

  buildPantograph(g, car) {
    const p = new THREE.Group(); p.position.set(3.5, ROOF_TOP, 0); g.add(p);
    const mat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.4, metalness: 0.8 });
    const insMat = new THREE.MeshStandardMaterial({ color: 0x7a3a1a, roughness: 0.4 });
    for (const x of [-0.8, 0.8]) for (const z of [-0.5, 0.5]) { const i = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.25, 8), insMat); i.position.set(x, 0.12, z); p.add(i); }
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 1.2), mat); base.position.y = 0.27; p.add(base);
    car.panto = { group: p, arms: [], mat };
    const armGeo = new THREE.CylinderGeometry(0.025, 0.025, 1, 6); armGeo.translate(0, 0.5, 0);
    for (let i = 0; i < 8; i++) { const a = new THREE.Mesh(armGeo, mat); p.add(a); car.panto.arms.push(a); }
    const head = new THREE.Group(); p.add(head);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 1.7), new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.5, metalness: 0.6 })); head.add(bar);
    for (const s of [-1, 1]) { const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 6), mat); horn.position.set(0, -0.12, s * 0.98); horn.rotation.x = s * 0.9; head.add(horn); }
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 1.1), mat); head.add(cross);
    car.panto.head = head;
    // spark sprite + light
    const spark = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.radialGlow('rgba(220,235,255,1)', 'rgba(140,170,255,0.35)'), color: 0xbfd4ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
    spark.scale.set(2.5, 2.5, 1); head.add(spark);
    car.panto.spark = spark;
    this.setPanto(car, this.contactY - RAIL_Y - ROOF_TOP);
  }

  setPanto(car, h) {
    const P = car.panto; const half = 0.8, base = 0.3, top = h;
    const mid = (base + top) / 2, w = Math.sqrt(Math.max(0.01, half * half + 0.0));
    P.head.position.set(0, top, 0);
    let k = 0;
    for (const z of [-0.5, 0.5]) {
      // diamond frame: base pivots -> knees -> head
      const segs = [[[-0.3, base], [-0.95, mid]], [[0.3, base], [0.95, mid]], [[-0.95, mid], [-0.25, top - 0.03]], [[0.95, mid], [0.25, top - 0.03]]];
      for (const [[x0, y0], [x1, y1]] of segs) {
        const arm = P.arms[k++];
        const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
        arm.position.set(x0, y0, z); arm.scale.set(1, len, 1); arm.rotation.set(0, 0, -Math.atan2(dx, dy));
      }
    }
  }

  buildLights() {
    // headlight spot (front of train, +x)
    const spot = new THREE.SpotLight(0xfff2dc, 0, 160, 0.32, 0.55, 1.4);
    spot.position.set(TRAIN_LEN / 2 + 0.2, 1.9, 0);
    spot.target.position.set(TRAIN_LEN / 2 + 40, -1.5, 0);
    spot.castShadow = true; spot.shadow.mapSize.set(1024, 1024); spot.shadow.camera.near = 1; spot.shadow.camera.far = 120; spot.shadow.bias = -0.0005;
    this.root.add(spot, spot.target);
    this.spot = spot;
    // flares at headlights
    const ft = T.flareTex();
    this.flares = [];
    for (const [z, y] of [[-1.05, BODY_BOTTOM + 0.55], [1.05, BODY_BOTTOM + 0.55], [0, BODY_BOTTOM + 2.78]]) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: ft, color: 0xfff2dc, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      s.position.set(TRAIN_LEN / 2 + 0.25, y, z); s.scale.set(4, 4, 1); this.root.add(s); this.flares.push(s);
    }
    this.tailGlows = [];
    for (const z of [-0.7, 0.7]) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.radialGlow('rgba(255,60,40,1)', 'rgba(255,30,20,0.3)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }));
      s.position.set(-TRAIN_LEN / 2 - 0.1, BODY_BOTTOM + 0.55, z); s.scale.set(0.9, 0.9, 1); this.root.add(s); this.tailGlows.push(s);
    }
    // beams (fake volumetric)
    const beamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uI: { value: 0 } },
      vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform float uI; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(abs(dot(vN,vV)), 2.0); float a = pow(vY, 2.5) * f * 0.025 * uI; gl_FragColor = vec4(vec3(1.0,0.95,0.85)*a, 1.0); }`,
    });
    this.beamMat = beamMat;
    for (const [z, y] of [[-1.05, BODY_BOTTOM + 0.55], [1.05, BODY_BOTTOM + 0.55]]) {
      // (volumetric beam meshes removed – flares + spotlight carry the effect)
    }
    // spark light
    this.sparkLight = new THREE.PointLight(0xaac4ff, 0, 30, 2);
    this.sparkLight.position.set(3.5, this.contactY - RAIL_Y, 0);
    this.root.add(this.sparkLight);
  }

  emit(name, data) { this.events.push({ name, data }); }

  getDoorWorld() {
    // world positions of every door opening (both sides)
    const out = [];
    for (const car of this.cars) {
      const cx = this.x + car.group.position.x;
      for (const dx of DOOR_X) for (const s of [-1, 1]) out.push({ x: cx + dx * (car.spec.flip ? -1 : 1), z: TRACK_Z[0] + s * HALF_W, side: s });
    }
    return out;
  }

  get speedKmh() { return this.v * 3.6; }

  summon() {
    if (this.state === 'hidden') { this.waitT = 0; }
    else if (this.state === 'approach' && this.x < -320) { this.x = -320; }
  }

  update(dt, cam) {
    this.stateT += dt;
    const prevX = this.x;
    switch (this.state) {
      case 'hidden':
        this.waitT -= dt;
        if (this.waitT <= 0) {
          this.state = 'approach'; this.stateT = 0; this.x = START_X; this.v = 19; this.root.visible = true;
          this.hornDone = false; this.emit('approach');
          this.squeal = 0;
        }
        break;
      case 'approach': {
        const d = STOP_X - this.x;
        const a = 0.72;
        const vb = Math.sqrt(Math.max(0, 2 * a * d));
        const target = Math.min(19, vb);
        this.braking = target < 18.9;
        this.v = target;
        if (d < 0.03 || this.v < 0.05 && d < 1.5) {
          this.x = STOP_X; this.v = 0; this.state = 'stopped'; this.stateT = 0; this.emit('stop');
          this.doorsOpened = false; this.warned = false; this.closed = false; this.annStop = false; this.annDep = false;
        }
        if (!this.hornDone && this.x > -380) { this.hornDone = true; this.emit('horn', { long: true }); }
        break;
      }
      case 'stopped': {
        const t = this.stateT;
        if (!this.doorsOpened && t > 2.2) { this.doorsOpened = true; this.doorTarget = 1; this.emit('doorsOpen'); }
        if (!this.annStop && t > 6) { this.annStop = true; this.emit('annStop'); }
        if (!this.annDep && t > 30) { this.annDep = true; this.emit('annDepart'); }
        if (!this.warned && t > 40) { this.warned = true; this.emit('doorsWarn'); }
        if (!this.closed && t > 42.5) { this.closed = true; this.doorTarget = 0; this.emit('doorsClose'); }
        if (t > 46) { this.state = 'departing'; this.stateT = 0; this.emit('depart'); this.emit('horn', { long: false }); }
        break;
      }
      case 'departing':
        this.v = Math.min(22, this.v + dt * (this.v < 8 ? 0.65 : 0.45));
        if (this.x > END_X) { this.state = 'hidden'; this.root.visible = false; this.waitT = 22; this.v = 0; this.emit('gone'); }
        break;
    }
    this.x += this.v * dt;
    this.accel = (this.x - prevX) / Math.max(dt, 1e-4);
    this.root.position.x = this.x;

    // doors
    const ds = this.doorTarget > this.doorOpen ? 0.8 : 0.9;
    this.doorOpen = clamp(this.doorOpen + Math.sign(this.doorTarget - this.doorOpen) * dt * ds, 0, 1);
    const e = this.doorOpen < 0.1 ? this.doorOpen * 0.3 / 0.1 * 0.5 : 0.15 + (this.doorOpen - 0.1) / 0.9 * 0.85;
    for (const car of this.cars) for (const leaf of car.doors) leaf.position.x = leaf.userData.base + leaf.userData.dir * e * (DOOR_W / 2 - 0.02);

    // wheels
    this.wheelAngle -= this.v * dt / 0.47;
    for (const car of this.cars) {
      const sgn = car.spec.flip ? -1 : 1;
      for (const w of car.wheels) w.rotation.z = this.wheelAngle * sgn;
    }

    // axle joint events (rail joints every 25 m)
    if (this.v > 0.3 && this.root.visible) {
      this.axles.forEach((o, i) => {
        const j = Math.floor((this.x + o) / this.joint);
        if (j !== this.prevAxleJ[i]) { this.prevAxleJ[i] = j; this.emit('joint', { x: this.x + o, v: this.v }); }
      });
    } else this.axles.forEach((o, i) => { this.prevAxleJ[i] = Math.floor((this.x + o) / this.joint); });

    // lights
    const lit = this.root.visible;
    this.spot.intensity = lit ? 700 : 0;
    const front = this.cars[0], back = this.cars[2];
    for (const h of front.heads) h.material = this.mats.head;
    for (const tl of back.tails) tl.material = this.mats.tail;
    // flare opacity by viewing angle
    const fp = new THREE.Vector3();
    for (const f of this.flares) {
      f.getWorldPosition(fp);
      const toCam = cam.position.clone().sub(fp);
      const dist = toCam.length(); toCam.normalize();
      const facing = Math.max(0, toCam.x);
      f.material.opacity = Math.pow(facing, 3) * clamp(dist / 20, 0.25, 1);
      const sc = 2 + Math.min(dist, 300) * 0.05;
      f.scale.set(sc, sc, 1);
    }
    this.beamMat.uniforms.uI.value = lit ? 1 : 0;

    // window light spill only alongside the platforms
    for (const car of this.cars) {
      const cx = this.x + car.group.position.x;
      car.spillMat.opacity = (1 - smoothstep(82, 100, Math.abs(cx))) * 0.55;
    }

    // pantograph sparks
    this.sparkT -= dt;
    let spark = 0;
    if (this.v > 4 && this.sparkT <= 0) {
      if (Math.random() < dt * (0.6 + this.v * 0.04)) { this.sparkLevel = 1; this.emit('spark', { x: this.x + 3.5 }); this.sparkT = 0.15; }
    }
    this.sparkLevel = Math.max(0, this.sparkLevel - dt * 9);
    spark = this.sparkLevel * (0.6 + Math.random() * 0.4);
    const mid = this.cars[1];
    mid.panto.spark.material.opacity = spark;
    mid.panto.spark.scale.setScalar(1.5 + spark * 2.5);
    this.sparkLight.intensity = spark * 400;

    this.updateColliders();
  }

  updateColliders() {
    for (const car of this.cars) {
      const cx = this.x + car.group.position.x;
      const c = car.collider;
      c.minX = cx - CAR_L / 2 - 0.3; c.maxX = cx + CAR_L / 2 + 0.3;
      c.active = this.root.visible;
    }
  }

  // Departure board rows
  boardRows(now) {
    const fmt = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (!this.departTime || this.state === 'hidden' && this.waitT > 20) {
      const d = new Date(now.getTime() + 3 * 60000); d.setSeconds(0); this.departTime = d;
    }
    let note = '', noteColor = '#ff5040', blink = false;
    if (this.state === 'approach') { note = 'wjeżdża'; blink = true; noteColor = '#ffd000'; }
    else if (this.state === 'stopped') { note = 'na stacji'; noteColor = '#50ff70'; }
    else if (this.state === 'departing') { note = 'odjechał'; noteColor = '#888'; }
    else { note = ''; }
    const t1 = new Date(now.getTime() + 17 * 60000), t2 = new Date(now.getTime() + 41 * 60000), t3 = new Date(now.getTime() + 66 * 60000);
    return [
      { time: fmt(this.departTime), train: 'R 33617', dest: 'Krynica-Zdrój', track: '1', note, noteColor, blink },
      { time: fmt(t1), train: 'IC 3510', dest: 'Kraków Główny', track: '2', note: '+5 min', noteColor: '#ff5040', blink: false },
      { time: fmt(t2), train: 'R 33622', dest: 'Tarnów', track: '2', note: '' },
      { time: fmt(t3), train: 'IC 31100', dest: 'Warszawa Centralna', track: '1', note: '' },
    ];
  }
}
