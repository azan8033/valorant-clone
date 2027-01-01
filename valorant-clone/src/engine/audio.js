// WebAudio engine: bus mix, positional sounds, wall occlusion filter, dynamic pitch.

const AUDIO_BASE = (import.meta.env?.BASE_URL || '/').replace(/\/+$/, '/');
const SAMPLE_NAMES = [
  'vandal_fire1', 'vandal_fire2', 'vandal_fire3',
  'vandal_reload', 'vandal_equip',
  'phantom_fire', 'phantom_reload',
  'guardian_fire', 'sheriff_fire',
  'ghost_fire', 'operator_reload', 'operator_equip'
];
// Compact Opus WebM primary + MP3 fallback; relative to the deployed base path.
const SAMPLE_FILES = Object.fromEntries(SAMPLE_NAMES.map((name) => [name, {
  webm: `${AUDIO_BASE}audio/weapons/${name}.webm`,
  mp3: `${AUDIO_BASE}audio/weapons/${name}.mp3`
}]));

export class AudioEngine {
  constructor() {
    this.ctx = null; this.ready = false; this.samples = {}; this.buffers = new Map(); this.enabled = true;
    this.vol = { master: 0.8, sfx: 0.9, ambience: 0.35, voice: 0.85, music: 0.25 };
    this.listener = { x: 0, y: 1.6, z: 0, yaw: 0 };
    this.occlusionCheck = null; this.lastStepAt = 0; this.duck = 1; this.ambNodes = null;
  }

  init() {
    if (this.ctx || !this.enabled) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = this.ctx = new AC();
      this.master = ctx.createGain(); this.compressor = ctx.createDynamicsCompressor(); this.compressor.threshold.value = -16; this.compressor.ratio.value = 5; this.compressor.attack.value = 0.004; this.compressor.release.value = 0.18;
      this.master.connect(this.compressor); this.compressor.connect(ctx.destination);
      const mkBus = (v) => { const g = ctx.createGain(); g.gain.value = v; g.connect(this.master); return g; };
      this.buses = { sfx: mkBus(this.vol.sfx), ambience: mkBus(this.vol.ambience), voice: mkBus(this.vol.voice), music: mkBus(this.vol.music) };
      this.master.gain.value = this.vol.master;
      this.noiseBuf = this._makeNoise(1.2);
      this.ready = true;
      this._loadSamples();
      this._startAmbience();
    } catch (e) { console.warn('audio init failed', e.message); }
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); }

  async _loadSamples() {
    const canOpus = typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported?.('audio/webm; codecs="opus"');
    const order = canOpus === false ? ['mp3', 'webm'] : ['webm', 'mp3'];
    let first = true;
    for (const [k, sources] of Object.entries(SAMPLE_FILES)) {
      for (const kind of order) {
        try {
          const res = await fetch(sources[kind]);
          if (!res.ok) { if (first && kind === order[order.length - 1]) return; continue; }
          first = false;
          const buf = await res.arrayBuffer();
          await new Promise((resolve) => {
            this.ctx.decodeAudioData(buf, (decoded) => { this.samples[k] = decoded; resolve(); }, () => resolve());
          });
          if (this.samples[k]) break;
        } catch (e) { /* try next format; synth fallback stays available */ }
      }
    }
  }

  _makeNoise(sec) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
    let s = 12345; for (let i = 0; i < len; i++) { s = (s * 1664525 + 1013904223) >>> 0; d[i] = (s / 4294967296) * 2 - 1; }
    return b;
  }

  _startAmbience() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320; f.Q.value = 0.4;
    const g = ctx.createGain(); g.gain.value = 0.085; src.connect(f); f.connect(g); g.connect(this.buses.ambience); src.start();
    const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = 55;
    const og = ctx.createGain(); og.gain.value = 0.035; const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07; const lg = ctx.createGain(); lg.gain.value = 0.02; lfo.connect(lg); lg.connect(og.gain); lfo.start();
    osc.connect(og); og.connect(this.buses.music); osc.start();
    this.ambNodes = { src, osc, lfo };
  }

  setVolumes(v) {
    Object.assign(this.vol, v);
    if (!this.ready) return;
    this.master.gain.value = this.vol.master; this.buses.sfx.gain.value = this.vol.sfx; this.buses.ambience.gain.value = this.vol.ambience; this.buses.voice.gain.value = this.vol.voice; this.buses.music.gain.value = this.vol.music;
  }

  updateListener(x, y, z, yaw) {
    const l = this.listener; l.x = x; l.y = y; l.z = z; l.yaw = yaw;
    if (this.ctx) {
      const t = this.ctx.currentTime; const L = this.ctx.listener;
      if (L.positionX) { L.positionX.setTargetAtTime(x, t, 0.02); L.positionY.setTargetAtTime(y, t, 0.02); L.positionZ.setTargetAtTime(z, t, 0.02); }
    }
    // Duck music and ambience while combat is active.
    this.duck += ((1) - this.duck) * 0.02;
    if (this.ready) {
      const m = this.vol.music * this.duck, a = this.vol.ambience * (0.55 + 0.45 * this.duck);
      this.buses.music.gain.setTargetAtTime(m, this.ctx.currentTime, 0.15);
      this.buses.ambience.gain.setTargetAtTime(a, this.ctx.currentTime, 0.15);
    }
  }

  combatDuck(amount = 0.35) { this.duck = Math.min(this.duck, amount); }

  // ------------------------------------------------------------ output helpers
  _gainOut(busName, volume) { const g = this.ctx.createGain(); g.gain.value = volume; g.connect(this.buses[busName] || this.buses.sfx); return g; }

  _spatial(pan, dist, maxDist, occluded, nodesIn) {
    // Flat-attenuated curves: full volume inside 20 m, then falls to zero at maxDist.
    const flat = Math.min(20, maxDist * 0.7);
    let atten = 1;
    if (dist > flat) { const t = Math.min(1, (dist - flat) / Math.max(1, maxDist - flat)); atten = Math.pow(1 - t, 1.4); }
    if (dist > maxDist) return null;
    const p = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    if (p) { p.pan.value = Math.max(-1, Math.min(1, pan)); nodesIn.connect(p); }
    let last = p || nodesIn;
    if (occluded) {
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 720; f.Q.value = 0.6;
      last.connect(f); last = f;
    }
    return { input: null, out: last, atten };
  }

  _emit(sourceNode, busName, volume, pan = 0, dist = 0, maxDist = 40, occluded = false, when = 0) {
    if (!this.ready) return;
    try {
      const ctx = this.ctx, t = ctx.currentTime + when;
      const gain = ctx.createGain(); gain.gain.value = volume;
      let last = gain;
      let atten = 1; const flat = Math.min(20, maxDist * 0.7);
      if (dist > flat) { const k = Math.min(1, (dist - flat) / Math.max(1, maxDist - flat)); atten = Math.pow(1 - k, 1.4); }
      if (dist > maxDist) { gain.gain.value = 0; }
      gain.gain.value = volume * atten;
      if (occluded) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 760; f.Q.value = 0.5; gain.connect(f); last = f; }
      let tail = last;
      if (ctx.createStereoPanner && Math.abs(pan) > 0.01) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); last.connect(p); tail = p; }
      tail.connect(this.buses[busName] || this.buses.sfx);
      sourceNode.connect(gain);
      sourceNode.start(t);
      return gain;
    } catch (e) { return null; }
  }

  _panDist(pos) {
    if (!pos) return { pan: 0, dist: 0, occluded: false };
    const l = this.listener, dx = pos.x - l.x, dz = pos.z - l.z, dist = Math.hypot(dx, dz, (pos.y || 0) - l.y);
    const ang = Math.atan2(dx, dz), rel = ang - (l.yaw || 0);
    const pan = Math.sin(-rel + Math.PI) * 0.9;
    let occluded = false;
    if (this.occlusionCheck && dist > 2) occluded = !this.occlusionCheck(l.x, l.y, l.z, pos.x, (pos.y || 1.4), pos.z);
    return { pan, dist, occluded };
  }

  _noiseBurst({ dur = 0.08, freq = 900, q = 0.8, type = 'bandpass', vol = 0.4, bus = 'sfx', pos = null, maxDist = 38, when = 0, pitch = 1 }) {
    if (!this.ready) return;
    try {
      const ctx = this.ctx, src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.playbackRate.value = pitch;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); const t = ctx.currentTime + when; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); src.start(t, Math.random() * 0.4, dur + 0.03);
      const sp = this._panDist(pos); if (pos && sp.dist > maxDist) return;
      const out = ctx.createGain(); out.gain.value = 1; g.connect(out);
      let tail = out; let atten = 1; if (pos) { const flat = Math.min(20, maxDist * 0.7); if (sp.dist > flat) atten = Math.pow(1 - Math.min(1, (sp.dist - flat) / Math.max(1, maxDist - flat)), 1.4); out.gain.value = atten; if (sp.occluded && !pos.noOcclude) { const lf = ctx.createBiquadFilter(); lf.type = 'lowpass'; lf.frequency.value = 800; out.connect(lf); tail = lf; } if (Math.abs(sp.pan) > 0.01 && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = sp.pan; tail.connect(p); tail = p; } }
      tail.connect(this.buses[bus] || this.buses.sfx);
    } catch (e) { /* ignore */ }
  }

  _tone({ freq = 440, dur = 0.1, type = 'sine', vol = 0.25, bus = 'sfx', pos = null, maxDist = 30, when = 0, slideTo = null }) {
    if (!this.ready) return;
    try {
      const ctx = this.ctx, t = ctx.currentTime + when, osc = ctx.createOscillator(); osc.type = type; osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); const sp = this._panDist(pos); if (pos && sp.dist > maxDist) return;
      let tail = g; let out = ctx.createGain(); out.gain.value = 1; g.connect(out); tail = out;
      if (pos) { const flat = Math.min(20, maxDist * 0.7); if (sp.dist > flat) out.gain.value = Math.pow(1 - Math.min(1, (sp.dist - flat) / Math.max(1, maxDist - flat)), 1.4); if (sp.occluded) { const lf = ctx.createBiquadFilter(); lf.type = 'lowpass'; lf.frequency.value = 700; tail.connect(lf); tail = lf; } if (Math.abs(sp.pan) > 0.01 && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = sp.pan; tail.connect(p); tail = p; } }
      tail.connect(this.buses[bus] || this.buses.sfx); osc.start(t); osc.stop(t + dur + 0.05);
    } catch (e) { /* ignore */ }
  }

  // ------------------------------------------------------------ game sounds
  uiClick() { this._tone({ freq: 660, dur: 0.05, type: 'triangle', vol: 0.12, bus: 'sfx' }); this._tone({ freq: 990, dur: 0.04, type: 'sine', vol: 0.06, bus: 'sfx', when: 0.02 }); }
  uiHover() { this._tone({ freq: 520, dur: 0.03, type: 'sine', vol: 0.035, bus: 'sfx' }); }

  playSample(name, { pos = null, maxDist = 55, vol = 0.75, when = 0, pitch = 1, bus = 'sfx' } = {}) {
    if (!this.ready || !this.samples[name]) return false;
    try {
      const ctx = this.ctx, src = ctx.createBufferSource(); src.buffer = this.samples[name]; src.playbackRate.value = pitch;
      const g = ctx.createGain(); g.gain.value = vol; src.connect(g);
      const sp = this._panDist(pos); if (pos && sp.dist > maxDist) return true;
      let out = g; if (pos) { let tail = g; const og = ctx.createGain(); const flat = Math.min(20, maxDist * 0.7); og.gain.value = sp.dist > flat ? Math.pow(1 - Math.min(1, (sp.dist - flat) / Math.max(1, maxDist - flat)), 1.4) : 1; g.connect(og); tail = og; if (sp.occluded) { const lf = ctx.createBiquadFilter(); lf.type = 'lowpass'; lf.frequency.value = 760; tail.connect(lf); tail = lf; } if (Math.abs(sp.pan) > 0.01 && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = sp.pan; tail.connect(p); tail = p; } out = tail; }
      out.connect(this.buses[bus] || this.buses.sfx); src.start(ctx.currentTime + when); return true;
    } catch (e) { return false; }
  }

  weaponFire(id, { own = false, pos = null, vol = 1 } = {}) {
    if (!this.ready) return;
    if (own && id === 'vandal') { const n = 1 + Math.floor(Math.random() * 3); if (this.playSample('vandal_fire' + n, { vol: 0.62 * vol })) return; }
    if (own && id === 'phantom' && this.playSample('phantom_fire', { vol: 0.6 * vol })) return;
    if (own && id === 'sheriff' && this.playSample('sheriff_fire', { vol: 0.7 * vol })) return;
    if (own && id === 'ghost' && this.playSample('ghost_fire', { vol: 0.6 * vol })) return;
    if (own && id === 'guardian' && this.playSample('guardian_fire', { vol: 0.65 * vol })) return;
    const heavy = { operator: 1, marshal: 0.85, sheriff: 0.8, guardian: 0.7, vandal: 0.6, phantom: 0.5, warden: 0.7 }[id] ?? 0.42;
    const freq = { operator: 520, marshal: 700, sheriff: 800, ghost: 1150, classic: 1250, spectre: 1300, stinger: 1400, judge: 620, bucky: 600, shorty: 640, bulldog: 900, vandal: 760, phantom: 820, guardian: 720, warden: 560, frenzy: 1200 }[id] || 900;
    this._noiseBurst({ dur: 0.16, freq, q: 0.7, type: 'bandpass', vol: heavy, maxDist: 70, pos: own ? null : pos, pitch: 0.9 + Math.random() * 0.2 });
    this._tone({ freq: 150, slideTo: 55, dur: 0.12, type: 'triangle', vol: heavy * 0.9, maxDist: 70, pos: own ? null : pos });
    this._noiseBurst({ dur: 0.05, freq: 2600, q: 0.5, type: 'highpass', vol: heavy * 0.35, maxDist: 42, pos: own ? null : pos, when: 0.01 });
  }

  weaponReload(id, { own = false, pos = null } = {}) {
    if (!this.ready) return;
    const sample = id === 'vandal' ? 'vandal_reload' : id === 'phantom' ? 'phantom_reload' : id === 'operator' ? 'operator_reload' : null;
    if (own && sample && this.playSample(sample, { vol: 0.6 })) return;
    this._noiseBurst({ dur: 0.06, freq: 1800, q: 0.7, vol: own ? 0.3 : 0.22, pos: own ? null : pos, maxDist: 20, when: 0.05 });
    this._noiseBurst({ dur: 0.07, freq: 1300, q: 0.7, vol: own ? 0.32 : 0.22, pos: own ? null : pos, maxDist: 20, when: 0.55 });
    this._noiseBurst({ dur: 0.05, freq: 2400, q: 0.7, vol: own ? 0.3 : 0.2, pos: own ? null : pos, maxDist: 20, when: 1.0 });
  }

  weaponEquip(id, { own = false } = {}) {
    if (!this.ready) return;
    if (own && id === 'vandal' && this.playSample('vandal_equip', { vol: 0.5 })) return;
    if (own && id === 'operator' && this.playSample('operator_equip', { vol: 0.55 })) return;
    this._noiseBurst({ dur: 0.05, freq: 2000, q: 0.8, vol: own ? 0.25 : 0.14, maxDist: 12, when: 0.02 });
    this._noiseBurst({ dur: 0.05, freq: 1500, q: 0.8, vol: own ? 0.22 : 0.14, maxDist: 12, when: 0.18 });
  }

  knifeSwing({ own = true, heavy = false } = {}) {
    this._noiseBurst({ dur: heavy ? 0.16 : 0.1, freq: heavy ? 1000 : 1700, q: 1.2, type: 'bandpass', vol: own ? 0.35 : 0.22, maxDist: 16 });
  }

  footstep({ kind = 'run', pos = null, own = false, speed = 5.4, weapon = 'vandal' } = {}) {
    if (!this.ready) return;
    if (kind === 'walk' || kind === 'crouch') return; // silent: zero noise radius
    const radius = kind === 'run' ? 20 : 12;
    const cadence = Math.max(0.25, 1.8 / Math.max(1.5, speed));
    this._noiseBurst({ dur: 0.075, freq: kind === 'run' ? 520 : 380, q: 0.7, type: 'lowpass', vol: own ? 0.24 : 0.3, pos: own ? null : pos, maxDist: radius * 2.2, pitch: 0.9 + Math.random() * 0.15 });
    this._tone({ freq: 82, slideTo: 48, dur: 0.06, type: 'sine', vol: own ? 0.14 : 0.2, maxDist: radius * 2.2, pos: own ? null : pos });
  }

  jump({ pos = null, own = false } = {}) { this._noiseBurst({ dur: 0.06, freq: 700, q: 0.6, type: 'lowpass', vol: own ? 0.15 : 0.24, pos: own ? null : pos, maxDist: 34 }); }
  land({ pos = null, own = false, strength = 1 } = {}) { this._tone({ freq: 95, slideTo: 42, dur: 0.1, type: 'sine', vol: (own ? 0.2 : 0.3) * strength, maxDist: 40, pos: own ? null : pos }); this._noiseBurst({ dur: 0.08, freq: 420, q: 0.6, type: 'lowpass', vol: 0.2 * strength, pos: own ? null : pos, maxDist: 34 }); }

  hitMarker({ headshot = false, kill = false, own = true } = {}) {
    if (headshot) this._tone({ freq: 1450, dur: 0.07, type: 'triangle', vol: 0.28 }); else this._tone({ freq: 900, dur: 0.04, type: 'square', vol: 0.13 });
    if (kill) { this._tone({ freq: 620, dur: 0.09, type: 'triangle', vol: 0.22, when: 0.06 }); this._tone({ freq: 930, dur: 0.12, type: 'sine', vol: 0.2, when: 0.12 }); }
  }

  hurt({ own = true } = {}) { this._tone({ freq: 160, slideTo: 70, dur: 0.14, type: 'sawtooth', vol: own ? 0.22 : 0.15 }); this._noiseBurst({ dur: 0.08, freq: 500, q: 0.6, type: 'lowpass', vol: own ? 0.25 : 0.15 }); }

  spikeBeep({ remaining = 45, final = false, own = true } = {}) {
    const elapsed = 45 - remaining;
    const pitch = 880 * Math.pow(1.0 + elapsed / 45 * 0.85, 1.25) * (final ? 1.3 : 1);
    this._tone({ freq: pitch, dur: 0.075, type: 'sine', vol: final ? 0.3 : 0.18, when: 0 });
    this._tone({ freq: pitch * 2, dur: 0.04, type: 'triangle', vol: final ? 0.14 : 0.07, when: 0 });
  }
  spikePlantStart() { this._tone({ freq: 300, slideTo: 900, dur: 1.2, type: 'sawtooth', vol: 0.15 }); this._noiseBurst({ dur: 0.3, freq: 1500, q: 1, vol: 0.15 }); }
  spikePlanted() { this._tone({ freq: 740, dur: 0.12, type: 'square', vol: 0.24 }); this._tone({ freq: 1100, dur: 0.18, type: 'triangle', vol: 0.22, when: 0.12 }); }
  defuseStart({ half = false } = {}) { this._tone({ freq: half ? 1240 : 620, dur: 0.12, type: 'triangle', vol: 0.24 }); this._tone({ freq: half ? 1650 : 830, dur: 0.2, type: 'sine', vol: 0.2, when: 0.12 }); }
  defused() { this._tone({ freq: 880, slideTo: 1760, dur: 0.35, type: 'sine', vol: 0.3 }); }
  detonate() { this._noiseBurst({ dur: 1.5, freq: 180, q: 0.4, type: 'lowpass', vol: 0.9 }); this._tone({ freq: 90, slideTo: 28, dur: 1.4, type: 'sawtooth', vol: 0.55 }); }
  roundWin() { [523, 659, 784, 1047].forEach((f, i) => this._tone({ freq: f, dur: 0.28, type: 'triangle', vol: 0.2, when: i * 0.1 })); }
  roundLose() { [392, 330, 262].forEach((f, i) => this._tone({ freq: f, dur: 0.35, type: 'sine', vol: 0.18, when: i * 0.14 })); }

  abilityCast(type, { pos = null, own = false } = {}) {
    const p = own ? null : pos; const bus = 'sfx';
    const map = {
      Updraft: { f: 320, to: 880, d: 0.3, t: 'sine', v: 0.3 }, Dash: { n: 0.25, f: 1200, q: 1.4, v: 0.35 }, 'Smoke Orb': { n: 0.2, f: 420, q: 0.5, v: 0.35 },
      'Map Smoke': { n: 0.35, f: 360, q: 0.5, v: 0.4 }, Nearsight: { f: 240, to: 90, d: 0.6, t: 'sawtooth', v: 0.3 }, Stimulation: { f: 520, to: 1040, d: 0.3, t: 'triangle', v: 0.28 },
      'Orbital Strike': { f: 130, to: 50, d: 0.8, t: 'sawtooth', v: 0.4 }, Flashblind: { n: 0.2, f: 2400, q: 1.2, v: 0.4 }, Recon: { f: 980, to: 1480, d: 0.25, t: 'sine', v: 0.28 },
      Molotov: { n: 0.4, f: 700, q: 0.5, v: 0.35 }, 'AOE Stun Wave': { f: 180, to: 60, d: 0.9, t: 'sine', v: 0.45 },
      'Throwing Knives': { n: 0.16, f: 2100, q: 1.6, v: 0.32 }, Trapwire: { n: 0.2, f: 1500, q: 1.5, v: 0.25 }, 'Smoke Zone': { n: 0.25, f: 500, q: 0.5, v: 0.3 }
    }[type] || { f: 600, to: 900, d: 0.2, t: 'triangle', v: 0.25 };
    if (map.n) this._noiseBurst({ dur: map.n, freq: map.f, q: map.q || 1, vol: map.v, pos: p, maxDist: 45 });
    else this._tone({ freq: map.f, slideTo: map.to, dur: map.d, type: map.t, vol: map.v, pos: p, maxDist: 50 });
  }
  abilityImpact(type, { pos = null } = {}) {
    if (type === 'Flashblind') { this._tone({ freq: 2200, dur: 0.5, type: 'sine', vol: 0.25, pos, maxDist: 45 }); this._noiseBurst({ dur: 0.25, freq: 3200, q: 1.5, vol: 0.38, pos, maxDist: 45 }); }
    else if (type === 'Orbital Strike' || type === 'Molotov') { this._noiseBurst({ dur: 0.6, freq: 160, q: 0.5, type: 'lowpass', vol: 0.6, pos, maxDist: 70 }); }
    else if (type === 'AOE Stun Wave') { this._tone({ freq: 120, slideTo: 40, dur: 0.7, type: 'sine', vol: 0.5, pos, maxDist: 55 }); }
    else if (type === 'Recon') { this._tone({ freq: 1320, dur: 0.16, type: 'sine', vol: 0.2, pos, maxDist: 40 }); this._tone({ freq: 1760, dur: 0.22, type: 'sine', vol: 0.16, pos, maxDist: 40, when: 0.14 }); }
    else if (type === 'Trapwire') { this._tone({ freq: 1500, dur: 0.4, type: 'square', vol: 0.22, pos, maxDist: 40 }); }
  }
  orbPickup() { this._tone({ freq: 660, dur: 0.08, type: 'sine', vol: 0.25 }); this._tone({ freq: 990, dur: 0.15, type: 'sine', vol: 0.22, when: 0.08 }); }
  voiceLine(text) { /* reserved for synthesized voice; captions carry the line */ }
  buy() { this._tone({ freq: 700, dur: 0.06, type: 'triangle', vol: 0.15 }); this._tone({ freq: 1050, dur: 0.08, type: 'sine', vol: 0.12, when: 0.05 }); }
  deny() { this._tone({ freq: 200, dur: 0.1, type: 'square', vol: 0.12 }); }
}
