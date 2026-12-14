import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

import { clamp, smoothstep, lerp, PLAT_Y, colliders } from './util.js';
import * as T from './textures.js';
import { createSky, createTerrain, createMountains, createForest, createVillage, createTownLights, createSnow, Smoke, FOG_COLOR, MOON_DIR } from './world.js';
import { buildStation, lamps } from './station.js';
import { Train } from './train.js';
import { VendingSystem } from './vending.js';
import { Crowd } from './npc.js';
import { AudioEngine } from './audio.js';
import { Player } from './player.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const params = new URLSearchParams(location.search);

// ------------------------------------------------------------------ renderer
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('shot') });
let quality = params.get('q') === 'low' ? 0 : 1;
const pixelRatio = () => Math.min(window.devicePixelRatio || 1, quality ? 1.5 : 0.85);
renderer.setPixelRatio(pixelRatio());
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.appendChild(renderer.domElement);
T.setAniso(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0062);
scene.background = FOG_COLOR.clone();
const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.08, 9000);
camera.position.set(10.5, PLAT_Y + 1.64, 6.8);
scene.add(camera);
const listener = new THREE.AudioListener();
camera.add(listener);

// ------------------------------------------------------------------ lights
const hemi = new THREE.HemisphereLight(0x4a5f8f, 0x141824, 0.75);
scene.add(hemi);
const moon = new THREE.DirectionalLight(0xa8bcff, 0.85);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
const SH = 48;
Object.assign(moon.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 1, far: 400 });
moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.04;
scene.add(moon, moon.target);

const POOL = 10;
const poolLights = [];
for (let i = 0; i < POOL; i++) { const l = new THREE.PointLight(0xffffff, 0, 16, 2); scene.add(l); poolLights.push(l); }

// ------------------------------------------------------------------ UI helpers
const ui = {
  toastT: 0,
  toast(msg) { const el = $('toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(this._t); this._t = setTimeout(() => el.classList.remove('show'), 4200); },
  wallet(v) { $('wallet').textContent = `💳 ${v.toFixed(2).replace('.', ',')} zł`; },
  items: [],
  addItem(e) { this.items.push(e); $('items').textContent = this.items.slice(-8).join(' '); },
  progress(p, txt) { $('loadbar').style.width = `${Math.round(p * 100)}%`; $('loadtxt').textContent = txt; },
};
const audio = new AudioEngine(listener);
audio.subtitle = (pl, en) => {
  const el = $('subs');
  if (!pl) { el.classList.remove('show'); return; }
  el.innerHTML = `<div class="pl">${pl}</div><div class="en">${en}</div>`; el.classList.add('show');
};

function fit() {
  const w = window.innerWidth, h = window.innerHeight;
  let sw = w, sh = w * 9 / 16;
  if (sh > h) { sh = h; sw = h * 16 / 9; }
  stage.style.width = `${sw}px`; stage.style.height = `${sh}px`;
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(sw, sh);
  if (composer) { composer.setPixelRatio(pixelRatio()); composer.setSize(sw, sh); }
  camera.aspect = 16 / 9; camera.updateProjectionMatrix();
}
let composer = null, bloom = null;
addEventListener('resize', fit);

const tick = () => new Promise(r => setTimeout(r, 0));

// ------------------------------------------------------------------ build
let station, train, vending, crowd, player, snow, sky, townLights, smoke, cine;

async function build() {
  ui.progress(0.05, 'Niebo i góry… / Sky & mountains…'); await tick();
  sky = createSky(); scene.add(sky);
  scene.add(createMountains());
  ui.progress(0.15, 'Teren i las… / Terrain & forest…'); await tick();
  scene.add(createTerrain());
  scene.add(createForest());
  const village = createVillage(scene);
  townLights = createTownLights(); scene.add(townLights);
  ui.progress(0.3, 'Dworzec… / Station…'); await tick();
  station = buildStation(scene);
  ui.progress(0.6, 'Pociąg EN57… / Train…'); await tick();
  train = new Train(scene, { contactY: station.contactY });
  ui.progress(0.72, 'Automaty… / Vending machines…'); await tick();
  vending = new VendingSystem(scene, audio, ui);
  crowd = new Crowd(scene, train);
  snow = createSnow(quality ? 16000 : 8000); scene.add(snow);
  smoke = new Smoke(scene, [...village.chimneys.slice(0, 14), new THREE.Vector3(-9, PLAT_Y + 12.6, 20), new THREE.Vector3(22, PLAT_Y + 12.6, 19)], T.radialGlow('rgba(255,255,255,0.8)', 'rgba(255,255,255,0.3)', 64));
  player = new Player(camera, renderer.domElement, audio);
  player.pos.set(10.6, PLAT_Y, 7.0); player.yaw = -1.95;
  ui.progress(0.85, 'Oświetlenie… / Lighting…'); await tick();

  // environment map from the sky for subtle reflections
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = createSky(); envScene.add(envSky);
  const hemiE = new THREE.HemisphereLight(0x8090c0, 0x202530, 1); envScene.add(hemiE);
  // warm light blobs to fake station lamps in reflections
  for (const [x, y, z] of [[0, 4, 8], [-8, 4, 8], [8, 4, 8], [0, 4, -6]]) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffc080 })); s.position.set(x, y, z); envScene.add(s); }
  scene.environment = pm.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.45;

  // post
  const rt = new THREE.WebGLRenderTarget(16, 9, { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  // sanitize HDR buffer (clamp extreme specular peaks, kill NaN/Inf) before bloom
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
      void main(){ vec4 c = texture2D(tDiffuse, vUv);
        if (any(isnan(c.rgb)) || any(isinf(c.rgb))) c.rgb = vec3(0.0);
        c.rgb = min(c.rgb, vec3(40.0)); gl_FragColor = vec4(c.rgb, 1.0); }`,
  }));
  bloom = new UnrealBloomPass(new THREE.Vector2(256, 144), 0.42, 0.4, 0.95);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + uTime*7.0) * 43758.5453); }
      void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb;
        vec2 q = vUv - 0.5; float v = smoothstep(0.85, 0.25, length(q * vec2(1.0, 0.85)));
        c *= mix(0.62, 1.0, v);
        c = mix(c, c * vec3(0.95, 1.0, 1.08), 0.35);
        c += (h(vUv * 800.0) - 0.5) * 0.028;
        gl_FragColor = vec4(c, 1.0); }`,
  });
  composer.addPass(grade);
  composer.grade = grade;
  fit();

  cine = new Cinematic();
  // warm up shaders
  ui.progress(0.95, 'Kompilacja shaderów… / Compiling shaders…'); await tick();
  train.root.visible = true; renderer.compile(scene, camera); train.root.visible = false;
  ui.progress(1, 'Gotowe! / Ready!');
  $('loading').classList.add('done');
  $('start').classList.add('ready');
  if (params.has('shot')) { $('start').style.display = 'none'; window.__ready = true; }
}

// ------------------------------------------------------------------ cinematic camera
class Cinematic {
  constructor() {
    const P = PLAT_Y;
    this.shots = [
      { a: [-46, 10, -19], b: [-26, 8, -17], la: [0, 6, 10], lb: [4, 5, 10], d: 11 },
      { a: [29, P + 1.6, 3.0], b: [21, P + 1.6, 3.2], la: [-30, P + 1.8, 2.4], lb: [-30, P + 1.6, 3.4], d: 10 },
      { a: [13.8, P + 1.45, 9.0], b: [15.6, P + 1.55, 9.7], la: [17.4, P + 1.1, 11.6], lb: [17.2, P + 1.2, 11.6], d: 9 },
      { a: [-34, P + 1.9, 4.2], b: [-31, P + 2.1, 5.2], la: [-38.5, P + 2.6, 9.7], lb: [-37, P + 2.2, 9.5], d: 9 },
      { a: [14, 15, -15], b: [-14, 15, -15], la: [6, 3, 4], lb: [-6, 3, 4], d: 12 },
      { a: [-70, 0.9, -1.75], b: [-62, 0.9, -1.8], la: [40, 1.2, 0.5], lb: [40, 1.4, 0.5], d: 9 },
      { a: [2, P + 1.7, -7.8], b: [-6, P + 1.7, -7.8], la: [-2, P + 2.6, 4], lb: [-8, P + 2.8, 4], d: 10 },
    ];
    this.i = 0; this.t = 0;
    this.pos = new THREE.Vector3(); this.look = new THREE.Vector3();
  }
  update(dt) {
    const s = this.shots[this.i];
    this.t += dt;
    let mode = 'shot';
    if (train.root.visible && train.state === 'approach' && train.x > -280 && train.x < -8) mode = 'arrive';
    if (train.state === 'departing' && train.x < 160) mode = 'depart';
    if (mode === 'arrive') {
      camera.position.lerp(new THREE.Vector3(-14, PLAT_Y + 1.6, 2.35), 1 - Math.exp(-dt * 3));
      this.look.lerp(new THREE.Vector3(train.x + 30, 2.0, 0), 1 - Math.exp(-dt * 6));
      camera.lookAt(this.look);
      this.t = 0;
      return;
    }
    if (mode === 'depart') {
      camera.position.lerp(new THREE.Vector3(60, PLAT_Y + 1.7, 2.6), 1 - Math.exp(-dt * 2));
      this.look.lerp(new THREE.Vector3(train.x, 2.2, 0), 1 - Math.exp(-dt * 5));
      camera.lookAt(this.look);
      this.t = 0;
      return;
    }
    const u = smoothstep(0, 1, this.t / s.d);
    const p = new THREE.Vector3(...s.a).lerp(new THREE.Vector3(...s.b), u);
    const l = new THREE.Vector3(...s.la).lerp(new THREE.Vector3(...s.lb), u);
    if (this.t < 0.05) { camera.position.copy(p); this.look.copy(l); }
    camera.position.lerp(p, 1 - Math.exp(-dt * 8));
    this.look.lerp(l, 1 - Math.exp(-dt * 8));
    camera.lookAt(this.look);
    if (this.t > s.d) { this.t = 0; this.i = (this.i + 1) % this.shots.length; }
  }
}

// ------------------------------------------------------------------ announcements
const fmtTime = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
function onTrainEvent(ev) {
  const doors = train.getDoorWorld();
  let nd = null, bd = 1e9;
  for (const d of doors) { const dd = Math.hypot(d.x - camera.position.x, d.z - camera.position.z); if (dd < bd) { bd = dd; nd = d; } }
  audio.trainEvent(ev, train, nd);
  crowd.onTrainEvent(ev);
  switch (ev.name) {
    case 'approach':
      station.sigEntry.set('green-orange');
      setTimeout(() => audio.announce(
        'Pociąg osobowy z Krakowa Głównego do Krynicy-Zdroju, przez Nawojową, Łabową i Muszynę, wjedzie na tor pierwszy przy peronie pierwszym. Prosimy zachować ostrożność i nie zbliżać się do krawędzi peronu.',
        'The regional train from Kraków Główny to Krynica-Zdrój, via Nawojowa, Łabowa and Muszyna, will arrive at track one, platform one. Please stand back from the platform edge.'), 1500);
      break;
    case 'annStop': {
      const d = train.departTime || new Date();
      audio.announce(`Pociąg osobowy do Krynicy-Zdroju stoi na torze pierwszym przy peronie pierwszym. Planowy odjazd pociągu o godzinie ${fmtTime(d)}.`,
        `The regional train to Krynica-Zdrój is standing at track one, platform one. Scheduled departure at ${fmtTime(d)}.`);
      break;
    }
    case 'annDepart':
      audio.announce('Pociąg osobowy do Krynicy-Zdroju odjedzie z toru pierwszego przy peronie pierwszym. Prosimy odsunąć się od krawędzi peronu. Życzymy Państwu przyjemnej podróży.',
        'The regional train to Krynica-Zdrój will depart from track one, platform one. Please step away from the platform edge. Have a pleasant journey.');
      break;
    case 'doorsClose': station.sigExit.set('green'); break;
    case 'stop': station.sigEntry.set('red'); break;
    case 'gone':
      station.sigExit.set('red');
      setTimeout(() => {
        if (train.state === 'hidden') audio.announce('Pociąg Intercity z Warszawy Centralnej do Krakowa Głównego, planowy przyjazd na tor drugi, przyjedzie z opóźnieniem około pięciu minut. Opóźnienie może ulec zmianie. Za utrudnienia przepraszamy.',
          'The Intercity train from Warszawa Centralna to Kraków Główny, due at track two, is running about five minutes late. The delay may change. We apologise for the inconvenience.');
      }, 4000);
      break;
  }
}

// ------------------------------------------------------------------ input & modes
let mode = 'cinematic';     // 'cinematic' | 'walk'
let started = false, hudOn = true;
const canvas = renderer.domElement;

function startExperience() {
  if (!composer) return;
  audio.ctx.resume();
  audio.init();
  for (const p of vending.humPositions) audio.addHum(p);
  if (!started) {
    started = true;
    setTimeout(() => ui.toast('Witamy na stacji Nowy Sącz! Pociąg wkrótce przyjedzie. / Welcome! A train is on its way.'), 600);
    if (train.state === 'hidden') train.waitT = Math.min(train.waitT, 6);
  }
  mode = 'walk';
  player.enabled = true;
  canvas.requestPointerLock();
  $('start').classList.add('hidden');
  $('hud').classList.toggle('hidden', !hudOn);
}
$('start').addEventListener('click', startExperience);
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== canvas && mode === 'walk') {
    player.enabled = false;
    $('start').classList.remove('hidden');
    $('starttitle').textContent = 'Pauza';
    $('startbtn').textContent = 'Kliknij, aby kontynuować / Click to continue';
  }
});
canvas.addEventListener('click', () => { if (started && document.pointerLockElement !== canvas) startExperience(); });

addEventListener('keydown', (e) => {
  if (!started) return;
  if (e.code === 'KeyE' && mode === 'walk') vending.use(vending.nearest(camera));
  if (e.code === 'KeyT') { train.summon(); ui.toast('Dyżurny ruchu przyspiesza pociąg… / Summoning the train…'); }
  if (e.code === 'KeyM') ui.toast(audio.toggleMusic() ? '🎹 Muzyka: wł.' : '🎹 Muzyka: wył.');
  if (e.code === 'KeyH') { hudOn = !hudOn; $('hud').classList.toggle('hidden', !hudOn); }
  if (e.code === 'KeyC') {
    if (mode === 'walk') { mode = 'cinematic'; player.enabled = false; cine.t = 0; ui.toast('🎬 Kamera filmowa (C aby wrócić)'); }
    else { mode = 'walk'; player.enabled = true; }
  }
  if (e.code === 'KeyQ') {
    quality = 1 - quality; fit(); bloom.enabled = true;
    ui.toast(quality ? 'Jakość: wysoka / High quality' : 'Jakość: niska / Low quality');
  }
  if (e.code === 'KeyV') { audio.speechOn = !audio.speechOn; ui.toast(audio.speechOn ? '🗣 Zapowiedzi głosowe: wł.' : '🗣 Zapowiedzi głosowe: wył.'); }
});

// ------------------------------------------------------------------ loop
const clock = new THREE.Clock();
let boardT = 0, twinkleT = 0, elapsed = 0, fpsAcc = 0, fpsN = 0;
const tmpV = new THREE.Vector3();
const lampDist = [];

function updateLampPool() {
  const cp = camera.position;
  lampDist.length = 0;
  for (let i = 0; i < lamps.length; i++) { const l = lamps[i]; lampDist.push([l.pos.distanceToSquared(cp), l]); }
  lampDist.sort((a, b) => a[0] - b[0]);
  const dN = Math.sqrt(lampDist[Math.min(POOL, lampDist.length - 1)][0]);
  for (let i = 0; i < POOL; i++) {
    const L = poolLights[i], e = lampDist[i];
    if (!e) { L.intensity = 0; continue; }
    const d = Math.sqrt(e[0]), l = e[1];
    L.position.copy(l.pos); L.color.copy(l.color); L.distance = l.distance;
    L.intensity = l.intensity * clamp((dN - d) / Math.max(1, dN * 0.3), 0, 1);
  }
}

function frame() {
  requestAnimationFrame(frame);
  if (!composer) return;
  const dt = Math.min(clock.getDelta(), 0.05) * (window.__timeScale || 1);
  elapsed += dt;
  const now = new Date();

  if (mode === 'walk') player.update(dt);
  else if (mode === 'cinematic') cine.update(dt);

  train.update(dt, camera);
  while (train.events.length) onTrainEvent(train.events.shift());
  if (train.state === 'approach' && train.x > -150 && station.sigEntry) { /* train passed entry signal */ if (train.x - 32 > -150) station.sigEntry.set('red'); }
  if (train.state === 'departing' && train.x - 32 > 112) station.sigExit.set('red');

  audio.updateTrain(train, dt);
  audio.update(dt, camera.position, now);
  vending.update(dt, elapsed);
  crowd.update(dt, elapsed, camera);
  smoke.update(dt);

  // interaction hint
  if (mode === 'walk') {
    const m = vending.nearest(camera);
    const h = vending.hint(m);
    const el = $('hint'); el.textContent = h; el.classList.toggle('show', !!h);
  } else $('hint').classList.remove('show');

  // station animations
  for (const u of station.updaters) u(now, dt);
  boardT -= dt;
  if (boardT <= 0) {
    boardT = 0.08;
    station.board.setRows(train.boardRows(now));
    const msg = train.state === 'approach' ? 'Uwaga! Pociąg wjeżdża na tor 1  •  Attention! Train arriving at track 1  •  Prosimy odsunąć się od krawędzi peronu  •  ' : '';
    station.board.draw(now, msg);
  }
  twinkleT -= dt;
  if (twinkleT <= 0) {
    twinkleT = 0.12;
    const g = station.garland, c = new THREE.Color();
    for (let i = 0; i < g.count; i++) {
      c.set(station.garColors[i % station.garColors.length]).multiplyScalar(1.2 + (Math.sin(elapsed * 2.2 + i * 0.7) * 0.5 + 0.5) * 1.6);
      g.setColorAt(i, c);
    }
    g.instanceColor.needsUpdate = true;
    const tl = station.tree.lights;
    const cols = [0xff3020, 0xffd040, 0x40a0ff, 0x40ff60, 0xff60c0];
    for (let i = 0; i < station.tree.n; i++) {
      const ph = Math.floor(elapsed * 1.5 + i * 0.37) % 5;
      c.set(cols[(i + ph) % 5]).multiplyScalar(1.4 + ((i + Math.floor(elapsed * 3)) % 4 === 0 ? 1.6 : 0));
      tl.setColorAt(i, c);
    }
    tl.instanceColor.needsUpdate = true;
  }

  updateLampPool();

  // shadow camera follows the viewer (snapped to texels)
  const texel = (SH * 2) / 2048;
  const cx = Math.round(camera.position.x / texel) * texel, cz = Math.round(camera.position.z / texel) * texel;
  moon.target.position.set(cx, 0, cz);
  moon.position.set(cx + MOON_DIR.x * 150, MOON_DIR.y * 150, cz + MOON_DIR.z * 150);

  snow.material.uniforms.uTime.value = elapsed;
  snow.material.uniforms.uCam.value.copy(camera.position);
  snow.material.uniforms.uScale.value = renderer.domElement.height * 0.032;
  sky.material.uniforms.uTime.value = elapsed;
  sky.position.copy(camera.position);
  townLights.material.uniforms.uTime.value = elapsed;
  composer.grade.uniforms.uTime.value = elapsed;

  // HUD clock & train info
  if (hudOn && mode === 'walk') {
    $('clock').textContent = `${fmtTime(now)}  ·  Nowy Sącz  ·  ${trainStatus()}`;
  }
  if (window.__direct) renderer.render(scene, camera); else composer.render(dt);

  fpsAcc += dt; fpsN++;
  if (fpsAcc > 1) { $('fps').textContent = `${Math.round(fpsN / fpsAcc)} fps`; fpsAcc = 0; fpsN = 0; }
}

function trainStatus() {
  switch (train.state) {
    case 'hidden': return `pociąg za ok. ${Math.max(1, Math.ceil((train.waitT + 55) / 60))} min`;
    case 'approach': return `pociąg wjeżdża · ${Math.round(train.speedKmh)} km/h`;
    case 'stopped': return 'pociąg na peronie 1';
    case 'departing': return `odjazd · ${Math.round(train.speedKmh)} km/h`;
  }
  return '';
}

// ------------------------------------------------------------------ boot
fit();
build().then(() => {
  // speech voices load lazily
  if ('speechSynthesis' in window) speechSynthesis.getVoices();
  // debug / screenshot helpers
  window.__dbg = { scene, camera, train, player, station, renderer, audio, vending, crowd, setMode: (m) => { mode = m; }, colliders, startAudio: () => { audio.ctx.resume(); audio.init(); for (const p of vending.humPositions) audio.addHum(p); started = true; } };
  if (params.has('shot')) {
    mode = 'shot';
  }
}).catch((e) => { console.error(e); $('loadtxt').textContent = 'Błąd: ' + e.message; });
requestAnimationFrame(frame);
