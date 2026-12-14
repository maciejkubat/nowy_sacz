import * as THREE from 'three';
import { PLAT_Y, RAIL_Y, mulberry32, clamp } from './util.js';
import * as T from './textures.js';

const rand = mulberry32(2024);
const COATS = [0x2b3445, 0x5a2a2a, 0x3d3a33, 0x1f3b2c, 0x6b5a45, 0x23232a, 0x7a3b1d, 0x41506b, 0x8a8a8a, 0x2f2f45];
const HATS = [0xc4122f, 0x1b3f8f, 0x222222, 0xe8e2d0, 0x3a6a3a, 0x6a4a2a];
const SKIN = [0xf0c8a8, 0xe0b090, 0xc89870, 0xf5d5bb];

let breathTex = null;

function makePerson() {
  const g = new THREE.Group();
  const coat = new THREE.MeshStandardMaterial({ color: COATS[Math.floor(rand() * COATS.length)], roughness: 0.85 });
  const pants = new THREE.MeshStandardMaterial({ color: rand() < 0.5 ? 0x1c1f26 : 0x2c2a2a, roughness: 0.9 });
  const skin = new THREE.MeshStandardMaterial({ color: SKIN[Math.floor(rand() * SKIN.length)], roughness: 0.7 });
  const hatM = new THREE.MeshStandardMaterial({ color: HATS[Math.floor(rand() * HATS.length)], roughness: 0.9 });
  const scale = 0.92 + rand() * 0.16;
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(0, 0.86, s * 0.1); g.add(hip);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.68, 4, 8), pants); leg.position.y = -0.42; hip.add(leg);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.11), new THREE.MeshStandardMaterial({ color: 0x15110e, roughness: 0.6 })); shoe.position.set(0.05, -0.83, 0); hip.add(shoe);
    legs.push(hip);
  }
  const long = rand() < 0.5;
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, long ? 0.62 : 0.45, 4, 10), coat);
  torso.position.y = long ? 1.18 : 1.25; torso.scale.set(1, 1, 1.25); g.add(torso);
  if (long) { const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.27, 0.4, 10), coat); skirt.position.y = 0.85; g.add(skirt); }
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(0, 1.5, s * 0.27); g.add(sh);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.55, 4, 8), coat); arm.position.y = -0.3; sh.add(arm);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), rand() < 0.6 ? new THREE.MeshStandardMaterial({ color: 0x222222 }) : skin); hand.position.y = -0.62; sh.add(hand);
    arms.push(sh);
  }
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.045, 6, 14), hatM); scarf.rotation.x = Math.PI / 2; scarf.position.y = 1.6; g.add(scarf);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10), skin); head.position.y = 1.74; head.scale.set(1, 1.1, 1); g.add(head);
  const hatType = rand();
  if (hatType < 0.45) { const h = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), hatM); h.position.y = 1.77; g.add(h);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), new THREE.MeshStandardMaterial({ color: 0xf0f0f0 })); pom.position.y = 1.9; g.add(pom); }
  else if (hatType < 0.7) { const h = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.14, 14), new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 1 })); h.position.y = 1.84; g.add(h); }
  else { const hair = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8, 0, Math.PI * 2, 0, Math.PI / 1.8), new THREE.MeshStandardMaterial({ color: [0x2a1a10, 0x5a3a1a, 0xc8a060, 0x111111][Math.floor(rand() * 4)] })); hair.position.set(-0.01, 1.76, 0); g.add(hair); }
  let bag = null;
  if (rand() < 0.45) {
    bag = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.55, 0.22), new THREE.MeshStandardMaterial({ color: [0x1a1a1a, 0x5a1a2a, 0x2a3a5a][Math.floor(rand() * 3)], roughness: 0.6 }));
    bag.position.set(0, -0.62 - 0.1, 0.12); arms[1].add(bag);
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  g.scale.setScalar(scale);
  return { g, legs, arms, head };
}

class Person {
  constructor(scene) {
    const p = makePerson();
    Object.assign(this, p);
    scene.add(this.g);
    this.state = 'hidden'; this.g.visible = false;
    this.phase = rand() * 10; this.speed = 1.1 + rand() * 0.45;
    this.delay = 0; this.path = []; this.onArrive = null;
    this.y = PLAT_Y; this.idleLook = rand() * 6;
    this.breath = null; this.breathT = rand() * 4;
  }
  place(x, z, face = 0) { this.g.position.set(x, PLAT_Y, z); this.g.rotation.y = face; this.g.visible = true; }
  walk(path, onArrive, delay = 0) { this.path = path.map(p => p.clone()); this.onArrive = onArrive; this.delay = delay; this.state = 'walk'; this.g.visible = true; }
  update(dt, t) {
    const g = this.g;
    if (this.state === 'hidden') return;
    if (this.state === 'walk') {
      if (this.delay > 0) { this.delay -= dt; this.idle(dt, t); return; }
      const tgt = this.path[0];
      if (!tgt) { this.state = 'idle'; return; }
      const dx = tgt.x - g.position.x, dz = tgt.z - g.position.z;
      const d = Math.hypot(dx, dz);
      const targetY = tgt.y ?? PLAT_Y;
      if (d < 0.06) {
        g.position.y = targetY;
        this.path.shift();
        if (!this.path.length) { this.state = 'idle'; const cb = this.onArrive; this.onArrive = null; cb && cb(this); }
        return;
      }
      const step = Math.min(d, this.speed * dt);
      g.position.x += dx / d * step; g.position.z += dz / d * step;
      g.position.y += (targetY - g.position.y) * Math.min(1, dt * 4);
      const ang = Math.atan2(dx, dz) - Math.PI / 2;
      let da = ang - g.rotation.y; da = Math.atan2(Math.sin(da), Math.cos(da));
      g.rotation.y += da * Math.min(1, dt * 8);
      this.phase += dt * this.speed * 5.5;
      const s = Math.sin(this.phase);
      this.legs[0].rotation.z = s * 0.5; this.legs[1].rotation.z = -s * 0.5;
      this.arms[0].rotation.z = -s * 0.4; this.arms[1].rotation.z = s * 0.25;
      this.head.position.y = 1.74 + Math.abs(Math.cos(this.phase)) * 0.02;
    } else this.idle(dt, t);
  }
  idle(dt, t) {
    this.legs[0].rotation.z *= 0.9; this.legs[1].rotation.z *= 0.9; this.arms[0].rotation.z *= 0.9; this.arms[1].rotation.z *= 0.9;
    this.head.rotation.y = Math.sin(t * 0.3 + this.idleLook) * 0.5;
    this.g.children[2].position.y += 0;
  }
}

export class Crowd {
  constructor(scene, train) {
    this.scene = scene; this.train = train;
    this.people = [];
    for (let i = 0; i < 22; i++) this.people.push(new Person(scene));
    breathTex = T.radialGlow('rgba(255,255,255,0.7)', 'rgba(255,255,255,0.2)', 64);
    this.breaths = [];
    for (let i = 0; i < 12; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: breathTex, transparent: true, depthWrite: false, opacity: 0 }));
      s.scale.set(0.2, 0.2, 1); scene.add(s); this.breaths.push({ s, t: 1, p: null });
    }
    this.spawnWaiting(true);
    this.spawnT = 0;
  }

  free() { return this.people.find(p => p.state === 'hidden'); }

  spot(island) {
    for (let k = 0; k < 30; k++) {
      let x, z;
      if (island) { x = -22 + rand() * 44; z = -8.4 + rand() * 1.6; if (rand() < 0.5) z = -3.9 + rand() * 1.4; }
      else { x = -27 + rand() * 54; z = 5.2 + rand() * 4.6; if (x > 14.5 && x < 19.5) continue; }
      if (Math.abs((x + 28) % 7 - 0) < 0.5) continue;
      return new THREE.Vector3(x, PLAT_Y, z);
    }
    return new THREE.Vector3(0, PLAT_Y, 7);
  }

  spawnWaiting(initial) {
    const n = initial ? 12 : 1;
    for (let i = 0; i < n; i++) {
      const p = this.free(); if (!p) return;
      const island = rand() < 0.35;
      const s = this.spot(island);
      p.island = island;
      if (initial) { p.place(s.x, s.z, Math.PI / 2 * (island ? -1 : 1) + (rand() - 0.5)); p.state = 'idle'; }
      else if (island) {
        p.place(97, -5.5, Math.PI); p.g.position.y = PLAT_Y;
        p.walk([new THREE.Vector3(90, PLAT_Y, -5.5), s], (pp) => { pp.g.rotation.y = -Math.PI / 2 + (rand() - 0.5); });
      } else {
        const doorX = [-10, 0, 9][Math.floor(rand() * 3)];
        p.place(doorX, 11.6, Math.PI);
        p.walk([new THREE.Vector3(doorX, PLAT_Y, 10.4), s], (pp) => { pp.g.rotation.y = Math.PI / 2 + (rand() - 0.5); });
      }
      p.role = 'waiting';
    }
  }

  onTrainEvent(ev) {
    if (ev.name === 'doorsOpen') {
      const doors = this.train.getDoorWorld();
      // alighting passengers
      const nOut = 4 + Math.floor(rand() * 4);
      for (let i = 0; i < nOut; i++) {
        const p = this.free(); if (!p) break;
        const d = doors[Math.floor(rand() * doors.length)];
        const side = d.side;
        p.place(d.x + (rand() - 0.5) * 0.4, d.z - side * 0.9, side > 0 ? -Math.PI / 2 : Math.PI / 2);
        p.g.position.y = RAIL_Y + 1.2; p.g.visible = true;
        const step = new THREE.Vector3(d.x, PLAT_Y, d.z + side * 0.9);
        let path;
        if (side > 0) {
          const doorX = [-10, 0, 9][Math.floor(rand() * 3)];
          path = [step, new THREE.Vector3(d.x * 0.6 + doorX * 0.4, PLAT_Y, 8.6), new THREE.Vector3(doorX, PLAT_Y, 10.6), new THREE.Vector3(doorX, PLAT_Y, 11.9)];
        } else {
          path = [step, new THREE.Vector3(d.x, PLAT_Y, -5.5 + (rand() - 0.5)), new THREE.Vector3(96, PLAT_Y, -5.5 + (rand() - 0.5))];
        }
        p.role = 'alight';
        p.walk(path, (pp) => { pp.state = 'hidden'; pp.g.visible = false; }, 1.0 + i * 0.9 + rand() * 1.5);
      }
      // boarding passengers
      const waiting = this.people.filter(p => p.role === 'waiting' && p.state !== 'hidden');
      waiting.forEach((p, i) => {
        const side = p.island ? -1 : 1;
        const cand = doors.filter(d => d.side === side);
        let best = cand[0], bd = 1e9;
        for (const d of cand) { const dd = Math.abs(d.x - p.g.position.x); if (dd < bd) { bd = dd; best = d; } }
        const off = (rand() - 0.5) * 0.5;
        const path = [new THREE.Vector3(best.x + off, PLAT_Y, best.z + side * 1.0), new THREE.Vector3(best.x + off, RAIL_Y + 1.2, best.z - side * 0.2), new THREE.Vector3(best.x + off * 0.3, RAIL_Y + 1.2, best.z - side * 1.0)];
        p.role = 'boarding';
        p.walk(path, (pp) => { pp.state = 'hidden'; pp.g.visible = false; }, 4.5 + rand() * 9 + i * 0.4);
      });
    }
    if (ev.name === 'doorsWarn') {
      // anyone still boarding hurries
      for (const p of this.people) if (p.role === 'boarding' && p.state === 'walk') { p.delay = Math.min(p.delay, 0.2); p.speed = 2.0; }
    }
    if (ev.name === 'depart') {
      for (const p of this.people) if (p.role === 'boarding' && p.state !== 'hidden') { p.state = 'hidden'; p.g.visible = false; }
    }
  }

  update(dt, t, cam) {
    for (const p of this.people) p.update(dt, t);
    // new passengers drift in when no train is at the station
    this.spawnT -= dt;
    const st = this.train.state;
    const waitingCount = this.people.filter(p => p.role === 'waiting' && p.state !== 'hidden').length;
    if ((st === 'hidden' || st === 'approach' || st === 'departing') && this.spawnT <= 0 && waitingCount < 12) {
      this.spawnWaiting(false); this.spawnT = 3 + rand() * 6;
    }
    // breath puffs from idle people near the camera
    for (const b of this.breaths) {
      if (b.t >= 1) {
        if (rand() < dt * 2) {
          const cand = this.people.filter(p => p.g.visible && p.g.position.distanceTo(cam.position) < 14);
          if (cand.length) { b.p = cand[Math.floor(rand() * cand.length)]; b.t = 0; }
        }
        b.s.material.opacity = 0; continue;
      }
      b.t += dt * 0.7;
      const p = b.p, g = p.g;
      const fwd = new THREE.Vector3(Math.cos(-g.rotation.y), 0, Math.sin(-g.rotation.y));
      b.s.position.copy(g.position).add(new THREE.Vector3(0, 1.72 * g.scale.y + b.t * 0.15, 0)).addScaledVector(fwd, 0.18 + b.t * 0.3);
      b.s.material.opacity = Math.sin(b.t * Math.PI) * 0.22;
      b.s.scale.setScalar(0.08 + b.t * 0.35);
    }
  }
}
