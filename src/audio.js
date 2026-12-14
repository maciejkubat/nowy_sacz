import * as THREE from 'three';

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class AudioEngine {
  constructor(listener) {
    this.listener = listener;
    this.ctx = listener.context;
    this.ready = false;
    this.musicOn = true;
    this.speechOn = true;
    this.subtitle = () => {};
  }

  init() {
    if (this.ready) return;
    const ctx = this.ctx;
    this.ready = true;
    // buses
    this.master = ctx.createGain(); this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.25;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.gain.value = 1.0; this.sfx.connect(this.master);
    this.amb = ctx.createGain(); this.amb.gain.value = 0.8; this.amb.connect(this.master);
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0.55; this.musicBus.connect(this.master);
    this.ann = ctx.createGain(); this.ann.gain.value = 0.8; this.ann.connect(this.master);
    // noise buffers
    this.white = this.noiseBuffer('white', 3);
    this.pink = this.noiseBuffer('pink', 4);
    this.brown = this.noiseBuffer('brown', 5);
    // reverbs
    this.verb = ctx.createConvolver(); this.verb.buffer = this.impulse(2.6, 2.2, 0.012);
    this.verbIn = ctx.createGain(); this.verbIn.gain.value = 0.35; this.verbIn.connect(this.verb);
    const verbOut = ctx.createGain(); verbOut.gain.value = 0.9; this.verb.connect(verbOut); verbOut.connect(this.master);
    this.sfx.connect(this.verbIn);
    this.musicVerb = ctx.createConvolver(); this.musicVerb.buffer = this.impulse(3.8, 2.6, 0.02);
    const mvIn = ctx.createGain(); mvIn.gain.value = 0.42; this.musicBus.connect(mvIn); mvIn.connect(this.musicVerb);
    const mvOut = ctx.createGain(); mvOut.gain.value = 0.8; this.musicVerb.connect(mvOut); mvOut.connect(this.master);
    this.annVerb = ctx.createConvolver(); this.annVerb.buffer = this.impulse(3.2, 1.8, 0.03);
    const aIn = ctx.createGain(); aIn.gain.value = 0.7; this.ann.connect(aIn); aIn.connect(this.annVerb); this.annVerb.connect(this.master);

    this.startAmbience();
    this.startTrainVoice();
    this.music = new Music(this);
    if (this.musicOn) this.music.start();
    this.lastBell = -1;
    this.crowT = 25; this.distantT = 70;
  }

  noiseBuffer(type, seconds) {
    const ctx = this.ctx, n = ctx.sampleRate * seconds;
    const buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
      for (let i = 0; i < n; i++) {
        const w = Math.random() * 2 - 1;
        if (type === 'white') d[i] = w;
        else if (type === 'pink') {
          b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
          b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
        } else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      }
    }
    return buf;
  }

  impulse(seconds, decay, pre = 0.01) {
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      const p = Math.floor(pre * ctx.sampleRate);
      for (let i = p; i < n; i++) {
        const t = (i - p) / n;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * (i < p + 2000 ? 1.4 : 1);
      }
      // a few discrete early reflections (station walls)
      for (const [dt, g] of [[0.023, 0.5], [0.041, 0.35], [0.067, 0.28], [0.093, 0.2]]) { const k = Math.floor((pre + dt + c * 0.004) * ctx.sampleRate); if (k < n) d[k] += g; }
    }
    return buf;
  }

  noise(buf = this.white, loop = true) {
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = loop;
    s.loopStart = 0; s.playbackRate.value = 1;
    return s;
  }

  panner(pos, ref = 3, rolloff = 1.2, max = 600, dest = this.sfx) {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
    p.refDistance = ref; p.rolloffFactor = rolloff; p.maxDistance = max;
    this.setPos(p, pos);
    p.connect(dest);
    return p;
  }
  setPos(p, pos) {
    const t = this.ctx.currentTime;
    if (p.positionX) { p.positionX.setTargetAtTime(pos.x, t, 0.02); p.positionY.setTargetAtTime(pos.y, t, 0.02); p.positionZ.setTargetAtTime(pos.z, t, 0.02); }
    else p.setPosition(pos.x, pos.y, pos.z);
  }

  env(g, t, a, peak, d, sus = 0) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(sus, 0.0001), t + a + d);
  }

  // ---------------------------------------------------------------- ambience
  startAmbience() {
    const ctx = this.ctx;
    // wind body
    const w = this.noise(this.brown); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 400; bp.Q.value = 0.6;
    const wg = ctx.createGain(); wg.gain.value = 0.12;
    w.connect(bp); bp.connect(wg); wg.connect(this.amb); w.start();
    // wind whistle
    const w2 = this.noise(this.pink); const bp2 = ctx.createBiquadFilter(); bp2.type = 'bandpass'; bp2.frequency.value = 1400; bp2.Q.value = 9;
    const wg2 = ctx.createGain(); wg2.gain.value = 0.015;
    w2.connect(bp2); bp2.connect(wg2); wg2.connect(this.amb); w2.start();
    // distant town rumble
    const r = this.noise(this.brown); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 110;
    const rg = ctx.createGain(); rg.gain.value = 0.06; r.connect(lp); lp.connect(rg); rg.connect(this.amb); r.start();
    this.wind = { bp, wg, bp2, wg2, t: 0 };
  }

  addHum(pos) {
    const ctx = this.ctx;
    const p = this.panner(pos, 0.8, 1.6, 40);
    const g = ctx.createGain(); g.gain.value = 0.05; g.connect(p);
    for (const [f, a, type] of [[50, 0.6, 'sine'], [100, 0.35, 'sine'], [150, 0.12, 'sawtooth'], [200, 0.05, 'square']]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f + Math.random() * 0.3;
      const og = ctx.createGain(); og.gain.value = a; o.connect(og);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500; og.connect(lp); lp.connect(g); o.start();
    }
    const fan = this.noise(this.pink); const fb = ctx.createBiquadFilter(); fb.type = 'bandpass'; fb.frequency.value = 700; fb.Q.value = 0.7;
    const fg = ctx.createGain(); fg.gain.value = 0.35; fan.connect(fb); fb.connect(fg); fg.connect(g); fan.start(0, Math.random() * 3);
  }

  // ---------------------------------------------------------------- train voice
  startTrainVoice() {
    const ctx = this.ctx;
    const pos = new THREE.Vector3(-800, 1, 0);
    this.trainP = this.panner(pos, 9, 1.0, 2000);
    this.trainFront = this.panner(pos, 6, 1.0, 2000);
    const out = ctx.createGain(); out.gain.value = 1; out.connect(this.trainP);
    // rumble
    const rn = this.noise(this.brown); const rlp = ctx.createBiquadFilter(); rlp.type = 'lowpass'; rlp.frequency.value = 200; rlp.Q.value = 0.8;
    const rg = ctx.createGain(); rg.gain.value = 0; rn.connect(rlp); rlp.connect(rg); rg.connect(out); rn.start();
    // rolling hiss
    const hn = this.noise(this.white); const hbp = ctx.createBiquadFilter(); hbp.type = 'bandpass'; hbp.frequency.value = 1800; hbp.Q.value = 0.5;
    const hg = ctx.createGain(); hg.gain.value = 0; hn.connect(hbp); hbp.connect(hg); hg.connect(this.trainFront); hn.start();
    // traction motor whine
    const m1 = ctx.createOscillator(); m1.type = 'sawtooth'; const m2 = ctx.createOscillator(); m2.type = 'sawtooth';
    const mbp = ctx.createBiquadFilter(); mbp.type = 'bandpass'; mbp.Q.value = 3; mbp.frequency.value = 400;
    const mg = ctx.createGain(); mg.gain.value = 0;
    m1.connect(mbp); m2.connect(mbp); mbp.connect(mg); mg.connect(out); m1.start(); m2.start();
    // brake squeal
    const s1 = ctx.createOscillator(); s1.frequency.value = 2950; const s2 = ctx.createOscillator(); s2.frequency.value = 4420;
    const vib = ctx.createOscillator(); vib.frequency.value = 7; const vg = ctx.createGain(); vg.gain.value = 25; vib.connect(vg); vg.connect(s1.frequency); vg.connect(s2.frequency);
    const sg = ctx.createGain(); sg.gain.value = 0; const sg2 = ctx.createGain(); sg2.gain.value = 0.5;
    s1.connect(sg); s2.connect(sg2); sg2.connect(sg); sg.connect(this.trainFront); s1.start(); s2.start(); vib.start();
    // compressor (EN57 "tuk-tuk-tuk") at standstill
    const cn = this.noise(this.brown); const clp = ctx.createBiquadFilter(); clp.type = 'lowpass'; clp.frequency.value = 260;
    const cg = ctx.createGain(); cg.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 7.5; const lg = ctx.createGain(); lg.gain.value = 0.5;
    const cmod = ctx.createGain(); cmod.gain.value = 0.5; lfo.connect(lg); lg.connect(cmod.gain);
    cn.connect(clp); clp.connect(cmod); cmod.connect(cg); cg.connect(out); cn.start(); lfo.start();
    // electrical hum of the stationary unit (converter)
    const ch = ctx.createOscillator(); ch.type = 'triangle'; ch.frequency.value = 400; const chg = ctx.createGain(); chg.gain.value = 0;
    ch.connect(chg); chg.connect(out); ch.start();
    this.tv = { rg, rlp, hg, hbp, m1, m2, mbp, mg, sg, cg, chg };
  }

  updateTrain(train, dt) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const vis = train.root.visible;
    const v = vis ? train.v : 0;
    const x = train.x;
    this.setPos(this.trainP, { x, y: 1.5, z: 0 });
    this.setPos(this.trainFront, { x: x + 30, y: 1.0, z: 0 });
    const tv = this.tv;
    const k = Math.min(1, v / 20);
    tv.rg.gain.setTargetAtTime(vis ? 0.25 * k + (v > 0.1 ? 0.05 : 0) : 0, t, 0.2);
    tv.rlp.frequency.setTargetAtTime(120 + v * 22, t, 0.2);
    tv.hg.gain.setTargetAtTime(vis ? 0.05 * k * k : 0, t, 0.2);
    tv.hbp.frequency.setTargetAtTime(900 + v * 80, t, 0.3);
    const mf = 32 + v * 16;
    tv.m1.frequency.setTargetAtTime(mf, t, 0.1); tv.m2.frequency.setTargetAtTime(mf * 2.003, t, 0.1);
    tv.mbp.frequency.setTargetAtTime(mf * 4, t, 0.1);
    const traction = train.state === 'departing' ? 1 : (train.braking ? 0.35 : 0.15);
    tv.mg.gain.setTargetAtTime(vis && v > 0.2 ? 0.05 * traction * (0.4 + k) : 0, t, 0.25);
    const squeal = train.state === 'approach' && train.braking && v < 7 && v > 0.15 ? (1 - v / 7) * 0.035 * (0.6 + 0.4 * Math.sin(t * 3.1)) : 0;
    tv.sg.gain.setTargetAtTime(squeal, t, 0.08);
    const stopped = train.state === 'stopped';
    const compOn = stopped && train.stateT > 8 && train.stateT < 34;
    tv.cg.gain.setTargetAtTime(compOn ? 0.5 : 0, t, 0.3);
    tv.chg.gain.setTargetAtTime(vis && (stopped || v < 3) ? 0.006 : 0, t, 0.5);
  }

  trainEvent(ev, train, nearestDoor) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const d = ev.data || {};
    switch (ev.name) {
      case 'joint': {
        const p = new THREE.Vector3(d.x, 0.5, 0);
        const lp = this.listener.position || new THREE.Vector3();
        const cam = this.listenerPos || p;
        if (Math.abs(cam.x - d.x) > 400) return;
        const v = Math.min(1, d.v / 18);
        const pan = this.panner(p, 4, 1.1, 800);
        const n = this.noise(this.white, false); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1300 + Math.random() * 500; bp.Q.value = 1.2;
        const g = ctx.createGain(); this.env(g, t, 0.002, 0.5 * v + 0.05, 0.07);
        n.connect(bp); bp.connect(g); g.connect(pan); n.start(t, Math.random() * 2); n.stop(t + 0.12);
        const o = ctx.createOscillator(); o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(50, t + 0.1);
        const og = ctx.createGain(); this.env(og, t, 0.002, 0.7 * v + 0.05, 0.12);
        o.connect(og); og.connect(pan); o.start(t); o.stop(t + 0.15);
        setTimeout(() => pan.disconnect(), 400);
        break;
      }
      case 'horn': this.horn(new THREE.Vector3(train.x + 32, 4, 0), d.long ? 1.6 : 0.6, d.long); break;
      case 'stop': this.hiss(new THREE.Vector3(train.x, 1, 0), 2.8, 0.25, 1600); break;
      case 'doorsOpen': {
        const p = nearestDoor ? new THREE.Vector3(nearestDoor.x, 1.8, nearestDoor.z) : new THREE.Vector3(train.x, 1.8, 0);
        this.hiss(p, 0.7, 0.3, 3000);
        setTimeout(() => this.thud(p, 0.4), 1300);
        break;
      }
      case 'doorsWarn': {
        const p = nearestDoor ? new THREE.Vector3(nearestDoor.x, 2.2, nearestDoor.z) : new THREE.Vector3(train.x, 2, 0);
        const pan = this.panner(p, 3, 1.2, 200);
        for (let i = 0; i < 6; i++) {
          const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = i % 2 ? 880 : 1100;
          const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
          const g = ctx.createGain(); g.gain.setValueAtTime(0, t + i * 0.32); g.gain.linearRampToValueAtTime(0.09, t + i * 0.32 + 0.01); g.gain.setValueAtTime(0.09, t + i * 0.32 + 0.2); g.gain.linearRampToValueAtTime(0, t + i * 0.32 + 0.22);
          o.connect(lp); lp.connect(g); g.connect(pan); o.start(t + i * 0.32); o.stop(t + i * 0.32 + 0.25);
        }
        break;
      }
      case 'doorsClose': {
        const p = nearestDoor ? new THREE.Vector3(nearestDoor.x, 1.8, nearestDoor.z) : new THREE.Vector3(train.x, 1.8, 0);
        this.hiss(p, 0.6, 0.25, 2600);
        setTimeout(() => this.thud(p, 0.7), 1150);
        break;
      }
      case 'spark': this.spark(new THREE.Vector3(d.x, 5.8, 0)); break;
      case 'depart': this.hiss(new THREE.Vector3(train.x, 1, 0), 1.2, 0.12, 2200); break;
    }
  }

  hiss(pos, dur, vol, freq) {
    const ctx = this.ctx, t = ctx.currentTime;
    const pan = this.panner(pos, 4, 1.1, 300);
    const n = this.noise(this.white, true); const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = freq;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(hp); hp.connect(g); g.connect(pan); n.start(t); n.stop(t + dur + 0.1);
  }
  thud(pos, vol) {
    const ctx = this.ctx, t = ctx.currentTime;
    const pan = this.panner(pos, 3, 1.2, 200);
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    const g = ctx.createGain(); this.env(g, t, 0.003, vol, 0.2); o.connect(g); g.connect(pan); o.start(t); o.stop(t + 0.3);
    const n = this.noise(this.white, false); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900;
    const ng = ctx.createGain(); this.env(ng, t, 0.001, vol * 0.3, 0.06); n.connect(bp); bp.connect(ng); ng.connect(pan); n.start(t); n.stop(t + 0.1);
  }
  horn(pos, dur, long) {
    const ctx = this.ctx, t = ctx.currentTime;
    const pan = this.panner(pos, 25, 0.9, 3000);
    const shaper = ctx.createWaveShaper(); const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 2.2); } shaper.curve = curve;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.32, t + 0.07); g.gain.setValueAtTime(0.32, t + dur); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.35);
    shaper.connect(lp); lp.connect(g); g.connect(pan);
    // two-tone horn (high-low on the long signal)
    const tones = long ? [[370, 0, dur * 0.5], [311, dur * 0.5, dur]] : [[370, 0, dur]];
    for (const [f, a, b] of tones) for (const det of [0, 1.004, 2.001]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f * (det || 1) * (det === 2.001 ? 1 : 1);
      if (det === 2.001) o.frequency.value = f * 2.001;
      const og = ctx.createGain(); og.gain.value = det === 2.001 ? 0.15 : 0.35; o.connect(og); og.connect(shaper);
      o.start(t + a); o.stop(t + b + 0.4);
    }
  }
  spark(pos) {
    const ctx = this.ctx, t = ctx.currentTime;
    const pan = this.panner(pos, 6, 1.1, 500);
    const n = this.noise(this.white, false); const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t);
    for (let i = 0; i < 6; i++) { g.gain.setValueAtTime(0.3 * Math.random(), t + i * 0.018); g.gain.setValueAtTime(0, t + i * 0.018 + 0.008); }
    n.connect(hp); hp.connect(g); g.connect(pan); n.start(t, Math.random()); n.stop(t + 0.15);
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 100;
    const og = ctx.createGain(); this.env(og, t, 0.001, 0.08, 0.08); o.connect(og); og.connect(pan); o.start(t); o.stop(t + 0.1);
  }

  // ---------------------------------------------------------------- announcements
  gong(onDone) {
    const ctx = this.ctx, t = ctx.currentTime + 0.05;
    const notes = [67, 72, 76]; // G4 C5 E5 – classic PKP three-tone chime
    notes.forEach((m, i) => this.bell(t + i * 0.55, mtof(m), 0.22, 2.6, this.ann));
    setTimeout(() => onDone && onDone(), 2200);
  }
  bell(t, f, vol, dur, dest) {
    const ctx = this.ctx;
    const partials = [[1, 1], [2, 0.45], [2.76, 0.25], [4.07, 0.12], [5.4, 0.06]];
    for (const [r, a] of partials) {
      const o = ctx.createOscillator(); o.frequency.value = f * r;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol * a, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur / Math.sqrt(r));
      o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.1);
    }
  }
  announce(pl, en) {
    if (!this.ready) return;
    this.duck(true);
    this.gong(() => {
      this.subtitle(pl, en);
      const finish = () => { this.duck(false); setTimeout(() => this.subtitle('', ''), 1500); };
      if (this.speechOn && 'speechSynthesis' in window) {
        const u = new SpeechSynthesisUtterance(pl);
        const voices = speechSynthesis.getVoices();
        const v = voices.find(v => /pl/i.test(v.lang) && /Zofia|Paulina|Agnieszka|female/i.test(v.name)) || voices.find(v => /^pl/i.test(v.lang));
        if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'pl-PL';
        u.rate = 0.92; u.pitch = 1.0; u.volume = 1;
        u.onend = finish; u.onerror = finish;
        speechSynthesis.cancel();
        speechSynthesis.speak(u);
        // safety
        setTimeout(() => { if (this.ducked) finish(); }, 26000);
      } else setTimeout(finish, Math.max(4000, pl.length * 70));
    });
  }
  duck(on) {
    this.ducked = on;
    if (!this.musicBus) return;
    this.musicBus.gain.setTargetAtTime(on ? 0.12 : (this.musicOn ? 0.55 : 0), this.ctx.currentTime, 0.6);
  }
  toggleMusic() {
    this.musicOn = !this.musicOn;
    if (this.musicOn && !this.music.running) this.music.start();
    this.musicBus.gain.setTargetAtTime(this.musicOn ? (this.ducked ? 0.12 : 0.55) : 0, this.ctx.currentTime, 0.5);
    return this.musicOn;
  }

  // ---------------------------------------------------------------- footsteps
  footstep(surface, intensity = 1) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const out = ctx.createGain(); out.gain.value = 0.55 * intensity; out.connect(this.sfx);
    const burst = (at, dur, f, q, vol, type = 'bandpass') => {
      const n = this.noise(this.white, false); const bp = ctx.createBiquadFilter(); bp.type = type; bp.frequency.value = f; bp.Q.value = q;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(vol, at + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      n.connect(bp); bp.connect(g); g.connect(out); n.start(at, Math.random() * 2.5); n.stop(at + dur + 0.02);
    };
    const thump = (at, f, vol, dur = 0.08) => {
      const o = ctx.createOscillator(); o.frequency.setValueAtTime(f, at); o.frequency.exponentialRampToValueAtTime(f * 0.5, at + dur);
      const g = ctx.createGain(); this.env(g, at, 0.003, vol, dur); o.connect(g); g.connect(out); o.start(at); o.stop(at + dur + 0.05);
    };
    if (surface === 'snow') {
      for (let i = 0; i < 9; i++) burst(t + i * 0.014 + Math.random() * 0.01, 0.03, 2500 + Math.random() * 3000, 2, 0.12 + Math.random() * 0.12);
      thump(t, 90, 0.18, 0.1);
    } else if (surface === 'ballast') {
      for (let i = 0; i < 12; i++) burst(t + i * 0.016 + Math.random() * 0.012, 0.035, 1200 + Math.random() * 2600, 3, 0.16 + Math.random() * 0.12);
      thump(t, 80, 0.15, 0.1);
    } else if (surface === 'wood') {
      thump(t, 160, 0.35, 0.12); burst(t, 0.05, 900, 3, 0.12);
    } else if (surface === 'metal') {
      thump(t, 220, 0.25, 0.08); burst(t, 0.07, 3200, 8, 0.1);
    } else { // concrete with a little grit/snow
      burst(t, 0.045, 1500, 1.2, 0.22); thump(t, 120, 0.28, 0.07);
      for (let i = 0; i < 3; i++) burst(t + 0.01 + i * 0.012, 0.02, 4000, 3, 0.05);
    }
    setTimeout(() => out.disconnect(), 600);
  }

  // ---------------------------------------------------------------- vending sounds
  vendBeep(pos, f = 1200) {
    const ctx = this.ctx, t = ctx.currentTime; const pan = this.panner(pos, 1, 1.5, 40);
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.06, t); g.gain.setValueAtTime(0.06, t + 0.07); g.gain.linearRampToValueAtTime(0, t + 0.09);
    o.connect(lp); lp.connect(g); g.connect(pan); o.start(t); o.stop(t + 0.1);
  }
  cardBeep(pos) { this.vendBeep(pos, 1760); setTimeout(() => this.vendBeep(pos, 2350), 120); }
  vendMotor(pos, dur, pitch = 1) {
    const ctx = this.ctx, t = ctx.currentTime; const pan = this.panner(pos, 1, 1.4, 40);
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(70 * pitch, t); o.frequency.linearRampToValueAtTime(95 * pitch, t + 0.3);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 13; const lg = ctx.createGain(); lg.gain.value = 0.03; lfo.connect(lg);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.08, t + 0.08); g.gain.setValueAtTime(0.08, t + dur - 0.1); g.gain.linearRampToValueAtTime(0, t + dur);
    lg.connect(g.gain);
    o.connect(lp); lp.connect(g); g.connect(pan); o.start(t); o.stop(t + dur + 0.05); lfo.start(t); lfo.stop(t + dur + 0.05);
    const n = this.noise(this.pink, true); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2000; bp.Q.value = 2;
    const ng = ctx.createGain(); ng.gain.setValueAtTime(0, t); ng.gain.linearRampToValueAtTime(0.05, t + 0.1); ng.gain.linearRampToValueAtTime(0, t + dur);
    n.connect(bp); bp.connect(ng); ng.connect(pan); n.start(t); n.stop(t + dur);
  }
  vendClunk(pos, soft = false) {
    const ctx = this.ctx, t = ctx.currentTime; const pan = this.panner(pos, 1, 1.4, 40);
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(soft ? 260 : 180, t); o.frequency.exponentialRampToValueAtTime(60, t + 0.12);
    const g = ctx.createGain(); this.env(g, t, 0.002, soft ? 0.2 : 0.45, 0.18); o.connect(g); g.connect(pan); o.start(t); o.stop(t + 0.25);
    for (let i = 0; i < (soft ? 2 : 4); i++) {
      const at = t + 0.09 + i * (0.07 + Math.random() * 0.05);
      const n = this.noise(this.white, false); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = soft ? 2500 : 1100 + Math.random() * 800; bp.Q.value = 6;
      const ng = ctx.createGain(); this.env(ng, at, 0.001, (soft ? 0.15 : 0.25) / (i + 1), 0.05); n.connect(bp); bp.connect(ng); ng.connect(pan); n.start(at); n.stop(at + 0.08);
    }
  }
  coffeeGrind(pos, dur) {
    const ctx = this.ctx, t = ctx.currentTime; const pan = this.panner(pos, 1, 1.4, 40);
    const n = this.noise(this.white, true); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 650; bp.Q.value = 1.5;
    const am = ctx.createGain(); am.gain.value = 0.5; const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 38; const lg = ctx.createGain(); lg.gain.value = 0.45; lfo.connect(lg); lg.connect(am.gain);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.25, t + 0.1); g.gain.setValueAtTime(0.25, t + dur - 0.2); g.gain.linearRampToValueAtTime(0, t + dur);
    n.connect(bp); bp.connect(am); am.connect(g); g.connect(pan); n.start(t); n.stop(t + dur); lfo.start(t); lfo.stop(t + dur);
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 120; const og = ctx.createGain(); og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(0.04, t + 0.1); og.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(og); og.connect(pan); o.start(t); o.stop(t + dur);
  }
  coffeePour(pos, dur) {
    const ctx = this.ctx, t = ctx.currentTime; const pan = this.panner(pos, 1, 1.4, 40);
    const n = this.noise(this.pink, true); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 3;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.35, t + 0.2); g.gain.setValueAtTime(0.35, t + dur - 0.4); g.gain.linearRampToValueAtTime(0, t + dur);
    for (let i = 0; i < dur * 12; i++) bp.frequency.setValueAtTime(700 + Math.random() * 700 + i * 8, t + i / 12);
    n.connect(bp); bp.connect(g); g.connect(pan); n.start(t); n.stop(t + dur);
    // pump
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 50; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 200;
    const og = ctx.createGain(); og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(0.05, t + 0.1); og.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(lp); lp.connect(og); og.connect(pan); o.start(t); o.stop(t + dur);
  }
  ticketPrint(pos, dur) {
    const ctx = this.ctx, t = ctx.currentTime; const pan = this.panner(pos, 1, 1.4, 40);
    const n = this.noise(this.white, true); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 2;
    const g = ctx.createGain(); g.gain.value = 0;
    for (let i = 0; i < dur * 28; i++) { const at = t + i / 28; g.gain.setValueAtTime(0.18, at); g.gain.setValueAtTime(0.02, at + 0.012); }
    g.gain.setValueAtTime(0, t + dur);
    n.connect(bp); bp.connect(g); g.connect(pan); n.start(t); n.stop(t + dur + 0.05);
    setTimeout(() => this.vendClunk(pos, true), dur * 1000 + 100);
  }

  // ---------------------------------------------------------------- periodic
  update(dt, camPos, now) {
    if (!this.ready) return;
    this.listenerPos = camPos;
    const t = this.ctx.currentTime;
    // gusts
    const w = this.wind; w.t -= dt;
    if (w.t <= 0) {
      w.t = 2 + Math.random() * 5;
      const gust = Math.random();
      w.wg.gain.setTargetAtTime(0.06 + gust * 0.16, t, 1.2);
      w.bp.frequency.setTargetAtTime(250 + gust * 600, t, 1.5);
      w.wg2.gain.setTargetAtTime(gust > 0.7 ? 0.03 : 0.006, t, 1.0);
      w.bp2.frequency.setTargetAtTime(1100 + Math.random() * 900, t, 1.0);
    }
    // tower bell: quarters
    const q = now.getHours() * 4 + Math.floor(now.getMinutes() / 15);
    if (this.lastBell === -1) this.lastBell = q;
    if (q !== this.lastBell) {
      this.lastBell = q;
      const tower = new THREE.Vector3(0, 20, 15);
      const pan = this.panner(tower, 30, 0.8, 3000);
      const full = now.getMinutes() < 15;
      const strikes = full ? (now.getHours() % 12 || 12) : 1;
      for (let i = 0; i < strikes; i++) this.bell(t + 0.2 + i * 2.2, full ? 220 : 330, 0.25, 4.5, pan);
    }
    // crows & distant freight horn
    this.crowT -= dt;
    if (this.crowT <= 0) { this.crowT = 30 + Math.random() * 60; this.crow(new THREE.Vector3((Math.random() - 0.5) * 300, 15, -60 - Math.random() * 100)); }
    this.distantT -= dt;
    if (this.distantT <= 0) {
      this.distantT = 100 + Math.random() * 120;
      const p = new THREE.Vector3((Math.random() < 0.5 ? -1 : 1) * 1500, 10, -400);
      const pan = this.panner(p, 200, 1, 5000);
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; lp.connect(pan);
      for (const [f, a, b] of [[277, 0, 1.4], [233, 1.5, 3.0]]) {
        const o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
        const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t + a); g.gain.linearRampToValueAtTime(0.18, t + a + 0.15); g.gain.setValueAtTime(0.18, t + b - 0.2); g.gain.linearRampToValueAtTime(0, t + b);
        o.connect(g); g.connect(lp); o.start(t + a); o.stop(t + b + 0.1);
      }
    }
  }
  crow(pos) {
    const ctx = this.ctx, t = ctx.currentTime;
    const pan = this.panner(pos, 15, 1, 1500);
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const at = t + i * 0.55;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(520, at); o.frequency.linearRampToValueAtTime(380, at + 0.32);
      const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 1300; f1.Q.value = 4;
      const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 2400; f2.Q.value = 5;
      const g = ctx.createGain(); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.25, at + 0.04); g.gain.linearRampToValueAtTime(0.15, at + 0.25); g.gain.linearRampToValueAtTime(0, at + 0.36);
      const n2 = this.noise(this.white, false); const ng = ctx.createGain(); ng.gain.value = 0.25;
      o.connect(f1); o.connect(f2); n2.connect(ng); ng.connect(f1); f1.connect(g); f2.connect(g); g.connect(pan);
      o.start(at); o.stop(at + 0.4); n2.start(at); n2.stop(at + 0.4);
    }
  }
}

// ======================================================================
// Music: original nocturne-like piece in E minor, in the spirit of
// Chopin's Prelude Op. 28 No. 4 (repeated left-hand chords, slow chromatic bass)
// ======================================================================
const BARS = [
  // [bass, chord, melody [[midi, beats], ...]]
  [40, [55, 59, 64], [[71, 3], [72, 0.5], [71, 0.5]]],
  [39, [55, 59, 64], [[71, 2], [69, 1], [67, 1]]],
  [38, [55, 59, 64], [[67, 2], [66, 1], [67, 1]]],
  [37, [55, 58, 64], [[69, 3], [67, 1]]],
  [36, [55, 60, 64], [[64, 2], [67, 1], [72, 1]]],
  [33, [57, 60, 64], [[72, 1.5], [71, 0.5], [69, 1], [67, 1]]],
  [35, [57, 63, 66], [[66, 2], [69, 1], [63, 1]]],
  [35, [57, 63, 66], [[66, 4]]],
  [40, [55, 59, 64], [[71, 3], [72, 0.5], [71, 0.5]]],
  [38, [55, 59, 62], [[74, 2], [71, 1], [67, 1]]],
  [36, [55, 60, 64], [[76, 2], [72, 1], [67, 1]]],
  [33, [57, 60, 64], [[69, 1], [72, 1], [76, 2]]],
  [42, [57, 60, 63], [[75, 1.5], [72, 0.5], [69, 2]]],
  [35, [57, 63, 66], [[71, 2], [78, 1], [75, 1]]],
  [40, [55, 59, 64], [[76, 2], [71, 1], [67, 1]]],
  [40, [55, 59, 64], [[64, 4]]],
  // B – C major, warmer
  [36, [55, 60, 64], [[76, 1.5], [79, 0.5], [76, 1], [72, 1]], 'B'],
  [35, [55, 59, 62], [[74, 2], [71, 1], [74, 1]], 'B'],
  [33, [57, 60, 64], [[72, 1.5], [76, 0.5], [72, 1], [69, 1]], 'B'],
  [43, [55, 59, 64], [[71, 3], [67, 1]], 'B'],
  [41, [57, 60, 65], [[69, 1.5], [72, 0.5], [77, 2]], 'B'],
  [40, [55, 60, 64], [[76, 1], [74, 1], [72, 1], [71, 1]], 'B'],
  [38, [54, 57, 60], [[69, 2], [66, 1], [69, 1]], 'B'],
  [35, [57, 63, 66], [[71, 2], [75, 2]], 'B'],
  // A'' with ornaments
  [40, [55, 59, 64], [[71, 2.5], [74, 0.25], [72, 0.25], [71, 0.5], [72, 0.5]]],
  [39, [55, 59, 64], [[71, 2], [69, 1], [67, 1]]],
  [38, [55, 59, 64], [[67, 1.5], [69, 0.5], [66, 1], [67, 1]]],
  [37, [55, 58, 64], [[69, 3], [67, 1]]],
  [36, [55, 60, 64], [[64, 1], [67, 1], [72, 1], [76, 1]]],
  [33, [57, 60, 64], [[72, 1.5], [71, 0.5], [69, 1], [67, 1]]],
  [35, [57, 63, 66], [[66, 1], [69, 1], [72, 1], [71, 1]]],
  [40, [55, 59, 64], [[64, 4]], 'END'],
];

class Music {
  constructor(engine) {
    this.e = engine; this.ctx = engine.ctx;
    this.beat = 60 / 54;
    this.bar = 0; this.next = 0; this.running = false;
  }
  start() {
    if (this.running) return;
    this.running = true;
    this.next = this.ctx.currentTime + 1.5;
    this.timer = setInterval(() => this.tick(), 80);
  }
  tick() {
    const ctx = this.ctx;
    if (!this.e.musicOn) { this.next = Math.max(this.next, ctx.currentTime + 0.5); return; }
    while (this.next < ctx.currentTime + 0.6) {
      this.scheduleBar(this.bar, this.next);
      const end = BARS[this.bar][3] === 'END';
      const phraseEnd = this.bar % 8 === 7;
      this.next += this.beat * 4 * (phraseEnd ? 1.06 : 1) + (end ? this.beat * 8 : 0);
      this.bar = (this.bar + 1) % BARS.length;
    }
  }
  scheduleBar(i, t0) {
    const [bass, chord, mel, tag] = BARS[i];
    const b = this.beat;
    const rit = i % 8 === 7 ? 1.06 : 1;
    // bass (with octave)
    this.piano(t0, bass, 0.42, b * 4 * rit + 1.5);
    this.piano(t0 + 0.01, bass + 12, 0.18, b * 4 * rit + 1);
    // repeated LH chords in eighths
    const n = tag === 'END' ? 2 : 8;
    for (let k = 0; k < n; k++) {
      const t = t0 + k * b / 2 * rit + (Math.random() - 0.5) * 0.012;
      const acc = k % 2 === 0 ? 1 : 0.8;
      for (const m of chord) this.piano(t + Math.random() * 0.01, m, 0.12 * acc * (tag === 'B' ? 1.1 : 1), b / 2 * rit * 0.95);
    }
    // melody
    let bt = 0;
    for (const [m, d] of mel) {
      const t = t0 + bt * b * rit + (Math.random() - 0.5) * 0.02;
      const vel = 0.46 + Math.random() * 0.08 + (d >= 2 ? 0.04 : 0);
      this.piano(t, m, vel, d * b * rit + 0.4);
      bt += d;
    }
    // soft string pad
    this.pad(t0, [bass + 12, ...chord], b * 4 * rit);
    // winter sparkle: high celesta notes in the B section
    if (tag === 'B' || Math.random() < 0.25) {
      const pent = [83, 86, 88, 91, 95];
      for (let k = 0; k < 2; k++) if (Math.random() < 0.6) this.e.bell(t0 + (1 + Math.random() * 2.5) * b, mtof(pent[Math.floor(Math.random() * pent.length)]), 0.03, 2.5, this.e.musicBus);
    }
  }
  piano(t, midi, vel, dur) {
    const ctx = this.ctx, f = mtof(midi);
    const out = ctx.createGain(); out.gain.value = 1;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    const bright = Math.min(9000, f * (4 + vel * 10));
    lp.frequency.setValueAtTime(bright, t); lp.frequency.exponentialRampToValueAtTime(Math.max(f * 1.5, 300), t + 1.6);
    lp.connect(out); out.connect(this.e.musicBus);
    const life = Math.max(1.2, 6.5 - (midi - 36) * 0.075);
    const end = t + Math.min(dur + 0.25, life);
    const partials = [[1, 1], [2, 0.42], [3, 0.2], [4, 0.09], [5, 0.05]];
    const B = 0.00035;
    for (let k = 0; k < partials.length; k++) {
      const [n, a] = partials[k];
      if (f * n > 12000) break;
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.value = f * n * Math.sqrt(1 + B * n * n) * (1 + (Math.random() - 0.5) * 0.0008);
      const g = ctx.createGain();
      const pl = life / Math.sqrt(n);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vel * a * 0.22, t + 0.006);
      g.gain.exponentialRampToValueAtTime(vel * a * 0.08, t + 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, t + pl);
      // damper
      g.gain.setTargetAtTime(0.0001, end, 0.12);
      o.connect(g); g.connect(lp);
      o.start(t); o.stop(Math.min(t + pl, end + 0.6));
    }
    // hammer
    const h = ctx.createBufferSource(); h.buffer = this.e.white;
    const hb = ctx.createBiquadFilter(); hb.type = 'bandpass'; hb.frequency.value = Math.min(6000, f * 3); hb.Q.value = 1;
    const hg = ctx.createGain(); hg.gain.setValueAtTime(vel * 0.02, t); hg.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    h.connect(hb); hb.connect(hg); hg.connect(out); h.start(t, Math.random() * 2); h.stop(t + 0.05);
    setTimeout(() => { try { out.disconnect(); } catch (e) {} }, (end - ctx.currentTime + 1.5) * 1000);
  }
  pad(t, notes, dur) {
    const ctx = this.ctx;
    const g = ctx.createGain(); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.3;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.012, t + dur * 0.4); g.gain.linearRampToValueAtTime(0.0001, t + dur + 1.2);
    lp.connect(g); g.connect(this.e.musicBus);
    for (const m of notes) for (const det of [-6, 6]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = det;
      o.connect(lp); o.start(t); o.stop(t + dur + 1.3);
    }
  }
}
