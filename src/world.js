import * as THREE from 'three';
import { N, mulberry32, smoothstep, clamp, lerp, Batcher, boxGeo } from './util.js';
import * as T from './textures.js';

export const FOG_COLOR = new THREE.Color(0x1a2338);
export const MOON_DIR = new THREE.Vector3(-0.35, 0.42, -0.84).normalize();

// ------------------------------------------------------------------
// Terrain height (flat around the station, hills further away)
// ------------------------------------------------------------------
export function terrainHeight(x, z) {
  let h = 0;
  if (z < -26) {
    const t = smoothstep(-26, -140, z);
    h = t * (N.fbm(x * 0.006 + 10, z * 0.006, 256, 4) * 55 + (-z - 26) * 0.06);
  } else if (z > 70) {
    const t = smoothstep(70, 260, z);
    h = t * N.fbm(x * 0.005 + 50, z * 0.005, 256, 4) * 38;
  }
  // gentle undulation everywhere except the station corridor
  const corridor = smoothstep(26, 60, Math.abs(z + 5));
  h += corridor * (N.noise(x * 0.03, z * 0.03, 256) - 0.5) * 1.2;
  return h;
}

// ------------------------------------------------------------------
// Sky dome
// ------------------------------------------------------------------
export function createSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 }, uMoonDir: { value: MOON_DIR.clone() } },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){ vDir = position; vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`,
    fragmentShader: /* glsl */`
      varying vec3 vDir; uniform float uTime; uniform vec3 uMoonDir;
      float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float hash2(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x), mix(hash2(i+vec2(0,1)),hash2(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*noise(p); p*=2.03; a*=.5; } return s; }
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 zenith = vec3(0.006,0.012,0.04);
        vec3 mid = vec3(0.03,0.055,0.13);
        vec3 horizon = vec3(0.10,0.13,0.22);
        vec3 col = mix(horizon, mid, smoothstep(0.0,0.22,h));
        col = mix(col, zenith, smoothstep(0.18,0.85,h));
        // last trace of twilight in the south-west + town glow in the north
        vec2 hd = normalize(d.xz + 1e-5);
        float sw = pow(max(0., dot(hd, normalize(vec2(-0.8,-0.45)))), 4.);
        col += vec3(0.30,0.12,0.06) * sw * exp(-max(h,0.)*9.);
        float town = pow(max(0., dot(hd, vec2(0.,1.))), 2.);
        col += vec3(0.16,0.09,0.04) * town * exp(-max(h,0.)*14.);
        // stars
        vec3 sd = d * 420.;
        vec3 cell = floor(sd);
        float r = hash(cell);
        if (r > 0.9965) {
          vec3 f = fract(sd) - 0.5;
          float tw = 0.6 + 0.4*sin(uTime*(2.+r*30.) + r*100.);
          float s = smoothstep(0.12, 0.0, length(f)) * tw * smoothstep(0.03, 0.3, h);
          col += s * mix(vec3(0.7,0.8,1.0), vec3(1.0,0.9,0.7), fract(r*1000.)) * 1.6;
        }
        // clouds
        vec2 cp = d.xz / (h + 0.12) * 1.4 + vec2(uTime*0.004, uTime*0.002);
        float c = fbm(cp);
        float cov = smoothstep(0.48, 0.78, c) * smoothstep(0.0, 0.12, h);
        float md = max(dot(d, uMoonDir), 0.);
        vec3 cloudCol = vec3(0.05,0.065,0.11) + vec3(0.22,0.24,0.3) * pow(md, 12.) + vec3(0.06,0.04,0.03)*town;
        // moon
        float moon = smoothstep(0.99955, 0.99968, md);
        float crater = noise(d.xy*900.)*0.25 + noise(d.zy*2300.)*0.12;
        vec3 moonCol = vec3(1.0,0.96,0.88) * (2.4 - crater*2.);
        col += pow(md, 900.) * vec3(0.5,0.55,0.7) + pow(md, 60.) * vec3(0.10,0.12,0.18) + pow(md,8.)*vec3(0.03,0.035,0.05);
        col = mix(col, moonCol, moon * (1.0 - cov*0.85));
        col = mix(col, cloudCol, cov * 0.92);
        if (h < 0.0) col = mix(horizon, vec3(0.04,0.05,0.08), smoothstep(0., -0.2, h));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4500, 48, 24), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  return sky;
}

// ------------------------------------------------------------------
// Ground terrain with snow
// ------------------------------------------------------------------
export function createTerrain() {
  const size = 1800, seg = 220;
  const g = new THREE.PlaneGeometry(size, size, seg, seg);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = terrainHeight(x, z);
    pos.setY(i, h);
  }
  g.computeVertexNormals();
  const nrm = g.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const slope = 1 - nrm.getY(i);
    // trampled / dirty snow near tracks, clean snow elsewhere, darker on steep slopes
    const nearTrack = 1 - smoothstep(4, 12, Math.min(Math.abs(z), Math.abs(z + 11), Math.abs(z + 16.5)));
    const n = N.noise(x * 0.1, z * 0.1, 256);
    let c = 0.92 + n * 0.08;
    c *= 1 - nearTrack * 0.25;
    const rock = clamp(slope * 4 - 0.4, 0, 1);
    colors[i * 3] = lerp(c * 0.96, 0.22, rock);
    colors[i * 3 + 1] = lerp(c * 0.98, 0.24, rock);
    colors[i * 3 + 2] = lerp(c * 1.02, 0.28, rock);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const st = T.snow();
  st.map.repeat.set(size / 6, size / 6); st.normalMap.repeat.set(size / 6, size / 6);
  const mat = new THREE.MeshStandardMaterial({
    map: st.map, normalMap: st.normalMap, normalScale: new THREE.Vector2(0.6, 0.6),
    vertexColors: true, roughness: 0.82, metalness: 0, color: 0xdde6f5,
  });
  // sparkle: tiny glints in the snow
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', `
      #include <dithering_fragment>
      {
        vec2 sp = floor(vMapUv * 8.0 * 128.0);
        float r = fract(sin(dot(sp, vec2(12.9898,78.233))) * 43758.5453);
        float glint = step(0.9985, r);
        gl_FragColor.rgb += glint * vec3(0.55,0.6,0.75) * clamp(length(gl_FragColor.rgb)*2.0, 0.0, 1.0);
      }`);
  };
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  return mesh;
}

// ------------------------------------------------------------------
// Distant mountains (Beskid Sądecki), haze baked into vertex colours
// ------------------------------------------------------------------
export function createMountains() {
  const radial = 360, rings = 30, r0 = 950, r1 = 3600;
  const pos = [], col = [], idx = [];
  const fog = new THREE.Color(0x1a2338);
  for (let j = 0; j <= rings; j++) {
    const rt = j / rings;
    const r = r0 + (r1 - r0) * Math.pow(rt, 1.3);
    for (let i = 0; i <= radial; i++) {
      const a = i / radial * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      // south (-z) is high: Tatra-like peaks; north lower rolling hills
      const south = smoothstep(0.1, -0.9, Math.sin(a));
      const ridge = 1 - Math.abs(N.noise(x * 0.0016 + 3, z * 0.0016, 256) * 2 - 1);
      const base = N.fbm(x * 0.0009, z * 0.0009, 256, 5);
      const env = smoothstep(0, 0.25, rt) * (1 - smoothstep(0.75, 1, rt) * 0.6);
      let h = (base * 260 + ridge * ridge * (180 + south * 520) + south * 140) * env;
      h += N.fbm(x * 0.006, z * 0.006, 256, 3) * 40 * env;
      pos.push(x, h - 20, z);
      col.push(h, 0, 0); // placeholder (height)
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < radial; i++) {
    const a = j * (radial + 1) + i, b = a + radial + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const n = g.attributes.normal, p = g.attributes.position;
  const cols = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const h = p.getY(i) + 20;
    const x = p.getX(i), z = p.getZ(i);
    const dist = Math.hypot(x, z);
    const slope = 1 - n.getY(i);
    const snowLine = 120 + N.noise(x * 0.01, z * 0.01, 256) * 90;
    const forest = new THREE.Color(0x0f1a16);
    const rock = new THREE.Color(0x3a3f4a);
    const snowC = new THREE.Color(0xdfe8f7);
    c.copy(forest);
    if (h > snowLine) c.lerp(snowC, clamp((h - snowLine) / 60, 0, 1) * (slope > 0.55 ? 0.35 : 1));
    else c.lerp(snowC, 0.45 * (1 - slope)); // snow between trees
    if (slope > 0.6) c.lerp(rock, 0.6);
    const haze = clamp((dist - 900) / 2900, 0, 1);
    c.lerp(fog, 0.25 + haze * 0.6);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, fog: false });
  const m = new THREE.Mesh(g, mat);
  m.renderOrder = -5;
  return m;
}

// ------------------------------------------------------------------
// Spruce forest (instanced)
// ------------------------------------------------------------------
function spruceGeometry() {
  const parts = [];
  const tiers = 5;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const r = 1.6 * (1 - t * 0.78), h = 2.6 * (1 - t * 0.35);
    const cone = new THREE.ConeGeometry(r, h, 9, 1, true);
    cone.translate(0, 1.2 + i * 1.45 + h / 2, 0);
    parts.push(cone.toNonIndexed());
  }
  const trunk = new THREE.CylinderGeometry(0.12, 0.2, 1.6, 6);
  trunk.translate(0, 0.8, 0);
  parts.push(trunk.toNonIndexed());
  const geos = parts.map((g, k) => {
    const n = g.attributes.normal, p = g.attributes.position;
    const cc = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const isTrunk = k === parts.length - 1;
      const up = n.getY(i);
      const s = isTrunk ? 0 : clamp(up * 1.6 + 0.15 + (p.getY(i) % 1.45) * 0.15, 0, 1);
      const base = isTrunk ? [0.18, 0.12, 0.08] : [0.06, 0.13, 0.08];
      cc[i * 3] = lerp(base[0], 0.85, s); cc[i * 3 + 1] = lerp(base[1], 0.9, s); cc[i * 3 + 2] = lerp(base[2], 0.98, s);
    }
    g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    g.deleteAttribute('uv');
    return g;
  });
  const merged = new THREE.BufferGeometry();
  let total = 0; for (const g of geos) total += g.attributes.position.count;
  const P = new Float32Array(total * 3), Nn = new Float32Array(total * 3), C = new Float32Array(total * 3);
  let o = 0;
  for (const g of geos) { P.set(g.attributes.position.array, o * 3); Nn.set(g.attributes.normal.array, o * 3); C.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; }
  merged.setAttribute('position', new THREE.BufferAttribute(P, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(C, 3));
  return merged;
}

export function createForest() {
  const geo = spruceGeometry();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const rand = mulberry32(77);
  const count = 3200;
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let k = 0, tries = 0;
  while (k < count && tries < 60000) {
    tries++;
    const x = (rand() - 0.5) * 1500;
    const z = (rand() - 0.5) * 1300;
    // keep clear of station area, tracks and village plots
    if (z > -32 && z < 40) continue;
    if (z > 40 && z < 140 && Math.abs(x) < 220) continue; // town behind station
    const d = Math.hypot(x, z);
    if (d > 760) continue;
    // clustered: use noise as density
    const dens = N.fbm(x * 0.012, z * 0.012, 256, 3);
    if (dens < 0.47 + (z < 0 ? -0.06 : 0.04)) continue;
    const y = terrainHeight(x, z);
    const sc = 0.7 + rand() * 0.9 + (d > 300 ? 0.4 : 0);
    p.set(x, y - 0.2, z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28);
    s.set(sc * (0.85 + rand() * 0.3), sc * (0.9 + rand() * 0.4), sc * (0.85 + rand() * 0.3));
    m.compose(p, q, s);
    mesh.setMatrixAt(k++, m);
  }
  mesh.count = k;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// ------------------------------------------------------------------
// Village houses with lit windows (south hillside and north town)
// ------------------------------------------------------------------
export function createVillage(parent) {
  const b = new Batcher();
  const rand = mulberry32(31);
  const wallMats = [0xd8cfb8, 0xc9b79a, 0xe2dccc, 0xb8a58a, 0xa9b0a6].map(c => new THREE.MeshLambertMaterial({ color: c }));
  const roofMat = new THREE.MeshLambertMaterial({ color: 0xe9eef8 });
  const winMat = new THREE.MeshBasicMaterial({ color: 0xffc070 });
  const darkWin = new THREE.MeshLambertMaterial({ color: 0x1a1f2a });
  const chimneys = [];
  const placed = [];
  const tryPlace = (x, z) => {
    for (const [px, pz] of placed) if (Math.hypot(px - x, pz - z) < 16) return false;
    placed.push([x, z]); return true;
  };
  let n = 0;
  for (let i = 0; i < 400 && n < 70; i++) {
    const north = rand() < 0.55;
    const x = (rand() - 0.5) * (north ? 420 : 600);
    const z = north ? 55 + rand() * 170 : -40 - rand() * 160;
    if (!tryPlace(x, z)) continue;
    n++;
    const y = terrainHeight(x, z);
    const w = 7 + rand() * 5, d = 8 + rand() * 4, h = 3 + rand() * 3.2;
    const rot = (rand() - 0.5) * 0.5 + (rand() < 0.5 ? 0 : Math.PI / 2);
    const mat = wallMats[Math.floor(rand() * wallMats.length)];
    const grp = new THREE.Object3D(); grp.position.set(x, y, z); grp.rotation.y = rot; grp.updateMatrixWorld();
    const add = (geo, m, lx, ly, lz, ry = 0) => {
      const o = new THREE.Object3D(); o.position.set(lx, ly, lz); o.rotation.y = ry; grp.add(o); o.updateMatrixWorld();
      b.addMatrix(geo, m, o.matrixWorld);
      grp.remove(o);
    };
    add(new THREE.BoxGeometry(w, h, d), mat, 0, h / 2 - 0.3, 0);
    // gable roof (steep, Polish mountain style)
    const rh = w * 0.55;
    const shape = new THREE.Shape(); shape.moveTo(-w / 2 - 0.5, 0); shape.lineTo(0, rh); shape.lineTo(w / 2 + 0.5, 0); shape.closePath();
    const roof = new THREE.ExtrudeGeometry(shape, { depth: d + 1, bevelEnabled: false });
    roof.translate(0, 0, -(d + 1) / 2);
    add(roof, roofMat, 0, h - 0.3, 0);
    // windows
    const nw = Math.floor(d / 2.5);
    for (let k = 0; k < nw; k++) {
      const lz = -d / 2 + (k + 0.5) * d / nw;
      for (const side of [-1, 1]) {
        const lit = rand() < 0.55;
        add(new THREE.PlaneGeometry(0.9, 1.1), lit ? winMat : darkWin, side * (w / 2 + 0.02), h * 0.55, lz, side * Math.PI / 2);
      }
    }
    for (const side of [-1, 1]) if (rand() < 0.6) add(new THREE.PlaneGeometry(0.8, 0.9), rand() < 0.5 ? winMat : darkWin, 0, h + rh * 0.35, side * (d / 2 + 0.52), side < 0 ? Math.PI : 0);
    const cx = (rand() - 0.5) * w * 0.4, cz = (rand() - 0.5) * d * 0.5;
    add(new THREE.BoxGeometry(0.6, 1.6, 0.6), wallMats[2], cx, h + rh * 0.7, cz);
    const wp = new THREE.Vector3(cx, h + rh * 0.7 + 0.8, cz).applyMatrix4(grp.matrixWorld);
    if (rand() < 0.6) chimneys.push(wp);
  }
  b.build(parent);
  return { chimneys };
}

// Scattered distant lights (town / streetlights) as additive points
export function createTownLights() {
  const rand = mulberry32(9);
  const pos = [], col = [], size = [];
  const add = (x, y, z, c, s) => { pos.push(x, y, z); col.push(c.r, c.g, c.b); size.push(s); };
  const warm = new THREE.Color(1.0, 0.7, 0.35), sodium = new THREE.Color(1.0, 0.55, 0.18), cool = new THREE.Color(0.75, 0.85, 1.0);
  for (let i = 0; i < 700; i++) {
    const north = rand() < 0.7;
    const a = north ? (rand() * 0.9 + 0.05) * Math.PI : -(rand() * 0.9 + 0.05) * Math.PI;
    const r = 250 + rand() * (north ? 900 : 600);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    let y = terrainHeight(x, z) + 2 + rand() * 4;
    if (r > 700) y = 5 + rand() * (north ? 20 : 60);
    const c = rand() < 0.6 ? warm : (rand() < 0.7 ? sodium : cool);
    add(x, y, z, c, 1.5 + rand() * 2.5);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `attribute float aSize; attribute vec3 color; varying vec3 vC; varying float vF; uniform float uTime;
      void main(){ vC = color; vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv;
        float d = -mv.z; vF = clamp(1.0 - d/2200.0, 0.15, 1.0) * (0.85 + 0.15*sin(uTime*3.0 + position.x));
        gl_PointSize = clamp(aSize * 900.0 / d, 1.5, 9.0); }`,
    fragmentShader: `varying vec3 vC; varying float vF;
      void main(){ vec2 c = gl_PointCoord-0.5; float d = length(c); float a = smoothstep(0.5,0.0,d); a = a*a;
        gl_FragColor = vec4(vC * a * 1.6 * vF, 1.0); }`,
  });
  return new THREE.Points(g, mat);
}

// ------------------------------------------------------------------
// Snowfall
// ------------------------------------------------------------------
export function createSnow(count = 16000) {
  const g = new THREE.BufferGeometry();
  const rand = mulberry32(4);
  const p = new Float32Array(count * 3), s = new Float32Array(count), ph = new Float32Array(count);
  for (let i = 0; i < count; i++) { p[i * 3] = rand(); p[i * 3 + 1] = rand(); p[i * 3 + 2] = rand(); s[i] = 0.5 + rand() * 1.2; ph[i] = rand(); }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(s, 1));
  g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(70, 34, 70) }, uScale: { value: 300 }, uWind: { value: new THREE.Vector2(0.9, 0.25) } },
    vertexShader: /* glsl */`
      attribute float aSize; attribute float aPhase;
      uniform float uTime; uniform vec3 uCam; uniform vec3 uBox; uniform float uScale; uniform vec2 uWind;
      varying float vA;
      bool covered(vec3 p){
        // canopies of platform 1 & 2 and the station building
        if (p.x > -30.5 && p.x < 30.5 && p.z > 2.4 && p.z < 30.0 && p.y < 6.0) return true;
        if (p.x > -24.5 && p.x < 24.5 && p.z > -8.9 && p.z < -2.1 && p.y < 4.9) return true;
        return false;
      }
      void main(){
        vec3 p = position * uBox;
        float sp = 0.7 + aPhase * 0.8;
        p.y -= uTime * sp;
        p.x += uTime * uWind.x + sin(uTime * 0.6 + aPhase * 30.0) * 0.7;
        p.z += uTime * uWind.y + cos(uTime * 0.45 + aPhase * 17.0) * 0.5;
        p = mod(p - uCam + uBox * 0.5, uBox) + uCam - uBox * 0.5;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        vA = smoothstep(34.0, 8.0, d) * smoothstep(0.6, 2.0, d);
        if (covered(p) || p.y < 0.0) vA = 0.0;
        gl_PointSize = aSize * uScale / max(d, 0.5);
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard;
        float a = smoothstep(0.5, 0.1, d) * vA * 0.85; gl_FragColor = vec4(vec3(0.86,0.9,1.0), a); }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  return pts;
}

// Chimney / steam smoke puffs (sprites)
export class Smoke {
  constructor(parent, sources, tex) {
    this.parts = [];
    this.sources = sources;
    const mat = new THREE.SpriteMaterial({ map: tex, color: 0x8892a6, transparent: true, opacity: 0.25, depthWrite: false });
    for (const s of sources) for (let i = 0; i < 6; i++) {
      const sp = new THREE.Sprite(mat.clone());
      sp.userData = { src: s, t: i / 6 };
      parent.add(sp); this.parts.push(sp);
    }
  }
  update(dt) {
    for (const sp of this.parts) {
      const u = sp.userData;
      u.t += dt * 0.08;
      if (u.t > 1) u.t -= 1;
      sp.position.set(u.src.x + u.t * 9, u.src.y + u.t * 12, u.src.z + u.t * 3);
      const sc = 1.5 + u.t * 8;
      sp.scale.set(sc, sc, 1);
      sp.material.opacity = Math.sin(u.t * Math.PI) * 0.22;
    }
  }
}
