import * as THREE from 'three';
import { colliders, clamp, PLAT_Y } from './util.js';
import { terrainHeight } from './world.js';

const R = 0.3, HEIGHT = 1.75, EYE = 1.64, STEP = 0.42, GRAV = 22, JUMP = 6.2;

export class Player {
  constructor(camera, dom, audio) {
    this.cam = camera; this.dom = dom; this.audio = audio;
    this.pos = new THREE.Vector3(12.5, PLAT_Y, 8.2); // feet
    this.vel = new THREE.Vector3();
    this.yaw = Math.PI * 0.62; this.pitch = 0.02;
    this.keys = {};
    this.onGround = true; this.surface = 'concrete';
    this.eyeY = this.pos.y + EYE;
    this.bob = 0; this.stepAcc = 0;
    this.enabled = false;
    this.sens = 0.0022;
    addEventListener('keydown', (e) => { this.keys[e.code] = true; });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    document.addEventListener('mousemove', (e) => {
      if (!this.enabled || document.pointerLockElement !== this.dom) return;
      this.yaw -= e.movementX * this.sens;
      this.pitch = clamp(this.pitch - e.movementY * this.sens, -1.45, 1.45);
    });
  }

  blocked(x, z, feet) {
    for (const c of colliders) {
      if (!c.active) continue;
      if (c.maxY <= feet + STEP || c.minY >= feet + HEIGHT) continue;
      const cx = clamp(x, c.minX, c.maxX), cz = clamp(z, c.minZ, c.maxZ);
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz < R * R) return c;
    }
    return null;
  }

  ground(x, z, feet) {
    let g = terrainHeight(x, z), surf = 'snow';
    for (const c of colliders) {
      if (!c.active) continue;
      if (x < c.minX - R * 0.5 || x > c.maxX + R * 0.5 || z < c.minZ - R * 0.5 || z > c.maxZ + R * 0.5) continue;
      if (c.maxY <= feet + STEP + 0.001 && c.maxY > g) { g = c.maxY; surf = c.surface; }
    }
    return { g, surf };
  }

  update(dt) {
    const k = this.keys;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const wish = new THREE.Vector3();
    if (this.enabled) {
      if (k.KeyW || k.ArrowUp) wish.add(fwd);
      if (k.KeyS || k.ArrowDown) wish.sub(fwd);
      if (k.KeyD || k.ArrowRight) wish.add(right);
      if (k.KeyA || k.ArrowLeft) wish.sub(right);
    }
    const run = k.ShiftLeft || k.ShiftRight;
    const speed = run ? 5.2 : 2.6;
    if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(speed);
    const accel = this.onGround ? 12 : 3;
    this.vel.x += (wish.x - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (wish.z - this.vel.z) * Math.min(1, accel * dt);
    if (this.enabled && k.Space && this.onGround) { this.vel.y = JUMP; this.onGround = false; }

    // horizontal movement with sliding
    const p = this.pos;
    const nx = p.x + this.vel.x * dt;
    if (!this.blocked(nx, p.z, p.y)) p.x = nx; else this.vel.x = 0;
    const nz = p.z + this.vel.z * dt;
    if (!this.blocked(p.x, nz, p.y)) p.z = nz; else this.vel.z = 0;

    // pushed by moving train (dynamic colliders)
    for (const c of colliders) {
      if (!c.dynamic || !c.active) continue;
      if (p.y >= c.maxY - 0.05 || p.y + HEIGHT <= c.minY) continue;
      if (p.x + R > c.minX && p.x - R < c.maxX && p.z + R > c.minZ && p.z - R < c.maxZ) {
        const pushZ = p.z > (c.minZ + c.maxZ) / 2 ? c.maxZ + R + 0.02 - p.z : c.minZ - R - 0.02 - p.z;
        p.z += pushZ;
      }
    }

    // bounds
    p.x = clamp(p.x, -260, 260);
    p.z = clamp(p.z, -20.6, 12.3);

    // vertical
    const { g, surf } = this.ground(p.x, p.z, p.y);
    const wasAir = !this.onGround;
    if (p.y > g + 0.02 || this.vel.y > 0) {
      this.vel.y -= GRAV * dt;
      p.y += this.vel.y * dt;
      this.onGround = false;
      if (p.y <= g) {
        p.y = g;
        if (this.vel.y < -3) this.audio.footstep(surf, Math.min(1.6, -this.vel.y / 5));
        this.vel.y = 0; this.onGround = true;
      }
    } else {
      p.y = g; this.vel.y = 0; this.onGround = true;
    }
    this.surface = surf;

    // footsteps & head bob
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && hs > 0.3) {
      this.bob += dt * hs * 2.3;
      this.stepAcc += hs * dt;
      const stride = run ? 0.95 : 0.72;
      if (this.stepAcc > stride) { this.stepAcc = 0; this.audio.footstep(surf, run ? 1.15 : 0.85); }
    } else this.bob *= 0.9;

    // camera
    const targetEye = p.y + EYE;
    this.eyeY += (targetEye - this.eyeY) * Math.min(1, dt * (this.onGround ? 14 : 30));
    if (!this.onGround) this.eyeY = targetEye;
    const bobY = Math.sin(this.bob * 2) * 0.035 * Math.min(1, hs / 2.6);
    const bobX = Math.cos(this.bob) * 0.025 * Math.min(1, hs / 2.6);
    this.cam.position.set(p.x + right.x * bobX, this.eyeY + bobY, p.z + right.z * bobX);
    this.cam.rotation.order = 'YXZ';
    this.cam.rotation.set(this.pitch, this.yaw, 0);
  }
}
