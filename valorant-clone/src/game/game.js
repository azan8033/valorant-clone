import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MAPS } from '../data/maps.js';
import { World } from '../engine/world.js';
import { Effects, ActorView } from '../engine/effects.js';
import { AudioEngine } from '../engine/audio.js';
import { Viewmodel } from '../engine/viewmodel.js';
import { TICK_DT, MOVE, NET, decelSpeed, inAccuracyDeadZone, yawForward, yawRight, yawPitchToForward, wrapAngle, approachAngle } from './movement.js';
import { stepActorMovement } from './physics.js';
import { Actor, AGENT_LIST, AGENT_BY_ID, WEAPONS, Gun, makeAbilities, giveLoadout, activeWeapon, currentAmmo } from './actors.js';
import { switchSlot, startReload, updateGun, dropOrPickup, spawnPickup, killActor, damageActor } from './combat.js';
import { AbilitySystem } from './abilities.js';
import { BotController, getProfile } from './bots.js';
import { makeMode, makeRules } from './modes.js';
import { MatchStateMachine } from './matchfsm.js';
import { calculateRoundIncome, nextLossStreak, capCredits, ECON, applyArmor, shieldArmor, shieldCost, weaponDamageAt, lossBonusForStreak } from './economy.js';
import { AdaptiveGovernor, detectHardware } from '../platform/hardware.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const BASE_VFOV = 2 * Math.atan(Math.tan((103 * DEG) / 2) / (16 / 9)) / DEG; // 103° horizontal at 16:9, locked
const BOT_NAMES = ['Vex', 'Nyx', 'Kite', 'Rune', 'Slate', 'Echo', 'Pyre', 'Onyx', 'Mako', 'Quill', 'Sable', 'Wisp', 'Zephyr', 'Juno', 'Bolt', 'Koi', 'Halo', 'Frost', 'Dune', 'Lyric', 'Nova', 'Riot', 'Tarn', 'Umbra'];
const DEFAULT_BINDS = { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', crouch: 'ControlLeft', walk: 'ShiftLeft', reload: 'KeyR', use: 'Digit4', drop: 'KeyG', buy: 'KeyB', scoreboard: 'Tab', inspect: 'KeyI', abilityQ: 'KeyQ', abilityE: 'KeyE', abilityC: 'KeyC', abilityX: 'KeyX' };
const GRAPHICS_PRESETS = {
  low: { renderScale: 0.75, shadows: 0, shadowSize: 512, bloom: false, bloomStrength: 0.2, ssao: false, fxaa: false, fog: true, grain: false, chroma: false, vignette: false, lut: false, envIntensity: 0.25, dynamicRes: true, aaMode: 'off' },
  medium: { renderScale: 0.9, shadows: 1, shadowSize: 1024, bloom: true, bloomStrength: 0.25, ssao: false, fxaa: true, fog: true, grain: false, chroma: false, vignette: true, lut: true, envIntensity: 0.4, dynamicRes: true, aaMode: 'fxaa' },
  high: { renderScale: 1, shadows: 2, shadowSize: 1536, bloom: true, bloomStrength: 0.32, ssao: false, fxaa: true, fog: true, grain: false, chroma: false, vignette: true, lut: true, envIntensity: 0.5, dynamicRes: true, aaMode: 'fxaa' },
  ultra: { renderScale: 1, shadows: 3, shadowSize: 2048, bloom: true, bloomStrength: 0.42, ssao: true, fxaa: true, fog: true, grain: true, chroma: true, vignette: true, lut: true, envIntensity: 0.65, dynamicRes: false, aaMode: 'fxaa' }
};
const GRADE_TINT = { ascent: [1.04, 1.0, 0.95], haven: [0.96, 1.02, 1.02], bind: [1.05, 0.99, 0.93] };

function mulberry32(seed) { let a = seed >>> 0; return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 0.35 }, uGrain: { value: 0.0 }, uChroma: { value: 0.0012 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uSaturation: { value: 1.04 }, uBlur: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uVignette, uGrain, uChroma, uSaturation, uBlur; uniform vec3 uTint; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5; vec2 off = c * uChroma * (1.0 + dot(c,c) * 2.2);
      vec3 col; col.r = texture2D(tDiffuse, vUv + off).r; col.g = texture2D(tDiffuse, vUv).g; col.b = texture2D(tDiffuse, vUv - off).b;
      if (uBlur > 0.0) { vec3 acc = col; acc += texture2D(tDiffuse, vUv + c * uBlur * 0.012).rgb; acc += texture2D(tDiffuse, vUv + c * uBlur * 0.024).rgb; acc += texture2D(tDiffuse, vUv + c * uBlur * 0.038).rgb; col = acc * 0.25; }
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722)); col = mix(vec3(l), col, uSaturation);
      col *= uTint;
      float vig = smoothstep(0.92, 0.28, length(c) * 1.28); col *= mix(1.0, vig, uVignette);
      float n = hash(vUv * vec2(1920.0, 1080.0) + fract(uTime) * 61.0) - 0.5; col += n * uGrain * (0.05 + l * 0.12);
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`
};

export class Game {
  constructor(canvas, opts = {}) {
    this.canvas = canvas; this.opts = opts;
    this.onUiEvent = opts.onUiEvent || null; this.onFrame = opts.onFrame || null; this.onBuyKey = opts.onBuyKey || null; this.onEscape = opts.onEscape || null; this.onMatchEnd = opts.onMatchEnd || null; this.onPerfNotice = opts.onPerfNotice || null;
    this.mode = opts.modeDef || makeMode(opts.modeId || 'unrated', opts.custom || null);
    this.mapId = opts.mapId || 'ascent'; this.map = MAPS[this.mapId];
    if (!this.map) throw new Error(`Unknown map "${this.mapId}".`);
    this.difficultyTier = opts.difficultyTier ?? 2; this.botSkill = opts.botSkill ?? null;
    this.profileCfg = opts.profile || {};
    this.settings = Object.assign({ sensitivity: 0.35, dpi: 800, adsSens: 0.85, fovLocked: 103, uiScale: 1, hudOpacity: 1, colorblind: 'none', reducedMotion: false, captions: false, master: 0.8, sfx: 0.9, ambience: 0.35, voice: 0.85, music: 0.25, fpsCap: 0, showFps: false, preset: 'high', binds: { ...DEFAULT_BINDS }, crosshair: { color: '#7dffb2', size: 6, thickness: 2, gap: 4, outline: true, dot: true, dynamic: true } }, opts.settings || {});
    this.graphics = Object.assign({}, GRAPHICS_PRESETS.high, GRAPHICS_PRESETS[this.settings.preset] || {}, opts.graphics || {});
    this.binds = { ...DEFAULT_BINDS, ...(this.settings.binds || {}) };
    this.rng = mulberry32(opts.seed ?? 20261231);
    this.time = 0; this.tickCount = 0; this.paused = false; this.ended = false; this.disposed = false; this.accumulator = 0; this.frame = 0; this.fpsEMA = 16.6; this.lastRenderAt = 0;
    this.hardware = opts.hardwareProfile ? { profile: opts.hardwareProfile } : detectHardware();
    this.governor = new AdaptiveGovernor({ initialProfile: this.hardware.profile, onChange: (ev) => this._onGovernorChange(ev) });
    this.tickRateHz = opts.tickRateHz || this.governor.tickRateHz;
    this.tickDt = 1 / this.tickRateHz;
    this.dynScale = opts.startRenderScale || this.governor.renderScale || 1;
    this.fallbackActive = false;
    this.buyOpen = false; this.placement = null; this.scoreboardHeld = false; this.keys = new Set(); this.mouse = { left: false, right: false };
    this.teamScore = { home: 0, away: 0 }; this.teamKills = { home: 0, away: 0 }; this.teamLossStreak = { home: 0, away: 0 };
    this.roundNumber = 0; this.roundTimeLeft = 0; this.spikeTimeLeft = 0; this.spikeTimerTotal = 45; this.roundHistory = []; this.economyHistory = []; this.actors = []; this.actorMap = new Map(); this.pickups = []; this.orbs = []; this.soundRings = []; this.intel = { spotted: new Map(), revealed: new Map(), lastKnown: [] };
    this.stats = { abilityCasts: {} }; this.heatmap = []; this.roundActive = false; this.halfResetPending = false; this.overtimeRound = false; this.halftimeDone = false; this.overtimeActive = false;
    this.teamInfo = { attack: { lastKnown: new Map(), revealed: new Map() }, defense: { lastKnown: new Map(), revealed: new Map() }, ffa: { lastKnown: new Map(), revealed: new Map() } };
    this.spike = { planted: false, dropped: false, x: 0, z: 0, carrierId: null, siteId: null, plantedThisRound: false, red: false, casingY: 0.05, nextBeepAt: 0, beep: 0, exploded: false };
    this.abort = new AbortController();
    this.rules = makeRules(this, this.mode); this.rules.setup();
    this.actorViews = new Map();
    this._initRenderer(); this._initActors(); this._initBotControllers(); this._bindInput();
    this.abilities = new AbilitySystem(this);
    this.audio = new AudioEngine(); this.audio.vol = { master: this.settings.master, sfx: this.settings.sfx, ambience: this.settings.ambience, voice: this.settings.voice, music: this.settings.music };
    this.audio.occlusionCheck = (ax, ay, az, bx, by, bz) => this.world.losClear(ax, ay, az, bx, by, bz, null);
    this.fsm = new MatchStateMachine(this);
    this.audio.init();
    this.startTime = performance.now(); this.lastTs = performance.now(); this.matchStartTime = 0;
    this.resize(); this.applyGraphics(this.graphics, true);
    this._boundLoop = this._loop.bind(this); this._raf = requestAnimationFrame(this._boundLoop);
    this.fsm.start();
    this.matchStartTime = this.time;
    this._setupOrbs();
  }

  // ================================================================ renderer / scene
  _initRenderer() {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = this.map.theme.exposure || 1;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.autoClear = true;
    r.info.autoReset = false; r.setClearColor(this.map.theme.skyHorizon, 1);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(BASE_VFOV, 16 / 9, 0.05, 320); this.camera.rotation.order = 'YXZ'; this.camera.position.set(0, 1.65, 0); this.scene.add(this.camera);
    this.world = new World(this.mapId, this.map);
    this.world.buildVisuals(this.scene, { shadows: true, shadowSize: 2048 });
    if (this.mode.id === 'range') {
      this.world.solids = this.world.solids.filter(s => s.kind !== 'prop');
      if (this.world.propMesh) this.world.propMesh.visible = false; if (this.world.propTrimMesh) this.world.propTrimMesh.visible = false;
      for (const b of this.world.barrierBoxes) { const idx = this.world.actors; }
      this.world.barrierActive = false;
    }
    this.baseFog = this.scene.fog;
    this.effects = new Effects(this.scene, this.world);
    this.viewmodel = new Viewmodel(this.camera, this.scene);
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer); this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04); this.scene.environment = this.envRT.texture; this.scene.environmentIntensity = this.graphics.envIntensity; pmrem.dispose();
    } catch (e) { this.scene.environment = null; }
    this._buildComposer();
  }

  _buildComposer() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(Math.max(2, size.x), Math.max(2, size.y), { type: THREE.HalfFloatType, samples: 0 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.renderPass = new RenderPass(this.scene, this.camera); this.composer.addPass(this.renderPass);
    try { this.gtaoPass = new GTAOPass(this.scene, this.camera, Math.max(2, size.x), Math.max(2, size.y)); this.gtaoPass.output = GTAOPass.OUTPUT.Default; this.gtaoPass.blendIntensity = 0.8; this.gtaoPass.enabled = false; this.composer.addPass(this.gtaoPass); } catch (e) { this.gtaoPass = null; }
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(Math.max(2, size.x), Math.max(2, size.y)), 0.32, 0.55, 0.82); this.composer.addPass(this.bloomPass);
    this.gradePass = new ShaderPass(GradeShader); this.composer.addPass(this.gradePass);
    this.fxaaPass = new FXAAPass(); this.composer.addPass(this.fxaaPass);
    this.outputPass = new OutputPass(); this.composer.addPass(this.outputPass);
  }

  resize() {
    if (this.disposed) return;
    const w = Math.max(320, window.innerWidth), h = Math.max(200, window.innerHeight);
    const pr = clamp((window.devicePixelRatio || 1) * (this.graphics.renderScale || 1) * this.dynScale, 0.4, 2.5);
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false);
    if (this.composer) { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); }
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.viewW = w; this.viewH = h;
  }

  applyGraphics(g, initial = false) {
    Object.assign(this.graphics, g);
    const gr = this.graphics, r = this.renderer;
    r.toneMappingExposure = this.map.theme.exposure || 1;
    this.world.setShadowQuality(gr.shadows || 0, gr.shadowSize || 1536);
    if (this.world.sun) this.world.sun.castShadow = (gr.shadows || 0) > 0;
    this.scene.environmentIntensity = gr.envIntensity ?? 0.45;
    this.scene.fog = gr.fog ? this.baseFog : null;
    if (this.bloomPass) { this.bloomPass.enabled = !!gr.bloom; this.bloomPass.strength = gr.bloomStrength ?? 0.32; this.bloomPass.radius = 0.55; this.bloomPass.threshold = 0.8; }
    if (this.gtaoPass) this.gtaoPass.enabled = !!gr.ssao;
    if (this.fxaaPass) this.fxaaPass.enabled = gr.aaMode !== 'off';
    const gu = this.gradePass?.material.uniforms;
    if (gu) {
      gu.uVignette.value = gr.vignette ? 0.4 : 0.0; gu.uGrain.value = gr.grain ? 0.05 : 0.0; gu.uChroma.value = gr.chroma ? 0.0016 : 0.0;
      const t = gr.lut ? (GRADE_TINT[this.mapId] || [1, 1, 1]) : [1, 1, 1]; gu.uTint.value.set(t[0], t[1], t[2]); gu.uSaturation.value = gr.lut ? 1.06 : 1.0;
    }
    this.fpsCap = this.settings.fpsCap || 0;
    if (!gr.dynamicRes) this.dynScale = 1;
    this.resize();
  }

  applyPreset(name) { const p = GRAPHICS_PRESETS[name]; if (!p) return; this.settings.preset = name; this.applyGraphics({ ...p, aaMode: p.aaMode }); }

  // ================================================================ actors
  _initActors() {
    const m = this.mode, opts = this.opts, profile = opts.profile || {};
    this.homeSide = opts.side || m.customParams?.side || 'attack';
    this.awaySide = this.homeSide === 'attack' ? 'defense' : 'attack';
    this.playerTeamId = 'home';
    const playerAgent = AGENT_BY_ID[opts.agentId] ? opts.agentId : 'duelist';
    const allyPool = (() => {
      if (m.mirrorAgent) return Array(6).fill(playerAgent);
      const need = []; if (playerAgent !== 'controller') need.push('controller'); need.push('initiator', 'sentinel', 'duelist', 'controller', 'duelist'); return need;
    })();
    const enemyPool = m.mirrorAgent ? Array(6).fill(playerAgent) : ['controller', 'duelist', 'initiator', 'sentinel', 'duelist', 'controller'];
    let nameIdx = Math.floor(this.rng() * BOT_NAMES.length);
    const nextName = () => BOT_NAMES[(nameIdx++) % BOT_NAMES.length];
    const mk = (o) => { const a = new Actor(o); this.actors.push(a); this.actorMap.set(a.id, a); return a; };

    if (m.id === 'range') {
      this.player = mk({ name: profile.name || 'Player', team: 'attack', isPlayer: true, agentId: playerAgent });
      this._setupRangeDummies();
      return;
    }
    if (this.rules.ffa) {
      this.ffa = true;
      if (!m.botsOnly) this.player = mk({ name: profile.name || 'Player', team: 'ffa', isPlayer: true, agentId: playerAgent, ffa: true });
      const total = m.playerTeamSize + m.enemyTeamSize; // 12 for Deathmatch
      const botCount = total - (this.player ? 1 : 0);
      for (let i = 0; i < botCount; i++) mk({ name: nextName(), team: 'ffa', isPlayer: false, agentId: ['duelist', 'controller', 'initiator', 'sentinel'][i % 4], ffa: true });
      return;
    }
    // team modes
    const homeSize = m.playerTeamSize, awaySize = m.enemyTeamSize;
    if (!m.botsOnly) this.player = mk({ name: profile.name || 'Player', team: this.homeSide, isPlayer: true, agentId: playerAgent });
    const homeBots = homeSize - (this.player ? 1 : 0);
    const allyAgentFor = (i) => allyPool[i % allyPool.length];
    for (let i = 0; i < homeBots; i++) { const ag = m.mirrorAgent ? playerAgent : allyAgentFor(i); mk({ name: nextName(), team: this.homeSide, isPlayer: false, agentId: ag }); }
    for (let i = 0; i < awaySize; i++) { const ag = m.mirrorAgent ? playerAgent : enemyPool[i % enemyPool.length]; mk({ name: nextName(), team: this.awaySide, isPlayer: false, agentId: ag }); }
    // Spectate mode: camera follows a home bot
    if (m.botsOnly) this.spectateId = this.actors.find(a => a.team === this.homeSide)?.id ?? this.actors[0].id;
  }

  _initBotControllers() {
    const prof = getProfile(this.difficultyTier, this.botSkill);
    this.botProfile = prof;
    let hi = 0, ai = 0;
    for (const a of this.actors) {
      if (a.isPlayer || a.isRangeDummy) continue;
      a.bot = new BotController(this, a, prof, { index: a.team === this.homeSide ? hi++ : ai++, side: a.agentId });
    }
    // Create actor views after the viewmodel exists
    for (const a of this.actors) if (!this.actorViews.has(a.id)) this.actorViews.set(a.id, new ActorView(this.scene, a));
    if (this.player) {
      this.viewmodel.configure({ accent: this.player.agent.color, tier: this.profileCfg.skinTier || 1, buddy: this.profileCfg.gunBuddy || null, meleeVariant: this.profileCfg.meleeVariant || 'knife' });
    }
  }

  _setupRangeDummies() {
    const dists = [5, 10, 20, 30, 50];
    this.rangeDummies = [];
    // Range lane: attacker spawn looking down Mid on Ascent (or the closest lane with a 55 m clear line).
    this.rangeOrigin = { x: 0, z: -41, yaw: Math.PI };
    this.player.x = 0; this.player.z = -41; this.player.yaw = Math.PI; this.player.pitch = 0; this.player.team = 'attack'; this.player.alive = true;
    for (const d of dists) {
      const z = -41 + d;
      if (!this.world.walkableAt(0, z)) continue;
      const dummy = new Actor({ name: 'Dummy ' + d + 'm', team: 'defense', isPlayer: false, agentId: 'duelist' });
      dummy.isRangeDummy = true; dummy.x = 0; dummy.z = z; dummy.y = 0; dummy.yaw = 0; dummy.rangeDist = d; dummy.health = 100; dummy.alive = true;
      dummy.input = { wishX: 0, wishZ: 0, jump: false, crouch: false, walk: false, fire: false, ads: false, spikeHold: false };
      this.actors.push(dummy); this.actorMap.set(dummy.id, dummy); this.rangeDummies.push(dummy);
    }
  }

  actorById(id) { return this.actorMap.get(id) || null; }
  teamIdOf(a) { if (this.rules.ffa) return a.isPlayer ? 'home' : 'away'; return a.team === this.homeSide ? 'home' : 'away'; }
  aliveOnSide(side) { return this.actors.filter(a => a.alive && a.team === side && !a.isRangeDummy).length; }
  get phase() { return this.fsm?.phase || 'INIT'; }
  combatAllowed() { return !this.paused && !this.ended && !this.placement && (this.phase === 'LIVE' || this.phase === 'SPIKE_PLANTED'); }
  buyAllowed() { if (this.ended || this.placement) return false; if (this.phase === 'BUY_PHASE') return true; if (this.mode.id === 'tdm' || this.mode.id === 'range') return true; return false; }

  // ================================================================ input
  _bindInput() {
    const sig = this.abort.signal;
    window.addEventListener('keydown', (e) => this._onKeyDown(e), { signal: sig });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); if (e.code === 'Tab') { this.scoreboardHeld = false; this.emitUi('scoreboard', false); } }, { signal: sig });
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.left = false; this.mouse.right = false; }, { signal: sig });
    window.addEventListener('resize', () => this.resize(), { signal: sig });
    window.addEventListener('mousemove', (e) => this._onMouseMove(e), { signal: sig });
    window.addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse.left = false; if (e.button === 2) this.mouse.right = false; }, { signal: sig });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal: sig });
    this.canvas.addEventListener('mousedown', (e) => this._onMouseDown(e), { signal: sig });
    document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement !== this.canvas) { this.mouse.left = false; this.mouse.right = false; } }, { signal: sig });
  }

  _typingTarget(e) { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable); }

  _onMouseDown(e) {
    this.audio.init(); this.audio.resume();
    if (this.paused || this.uiBlocked || this.ended) return;
    if (this.placement) return;
    if (e.button === 0) this.mouse.left = true; if (e.button === 2) this.mouse.right = true;
    if (this.combatAllowed() && document.pointerLockElement !== this.canvas && this.canvas.requestPointerLock) { try { this.canvas.requestPointerLock(); } catch (err) { /* ignore */ } }
  }

  _onMouseMove(e) {
    if (this.paused || this.ended || this.uiBlocked) return;
    if (document.pointerLockElement !== this.canvas) return;
    const p = this.player; if (!p || !p.alive) return;
    const adsMul = 1 - (1 - (this.settings.adsSens ?? 0.85)) * p.gun.adsT;
    const s = (this.settings.sensitivity ?? 0.35) * 0.07 * DEG * adsMul;
    const my = this.settings.invertY ? -e.movementY : e.movementY;
    p.yaw = wrapAngle(p.yaw - e.movementX * s); p.pitch = clamp(p.pitch - my * s, -1.45, 1.45);
    this.viewmodel.addSway(e.movementX, e.movementY);
  }

  _onKeyDown(e) {
    if (e.code === 'Tab') { e.preventDefault(); this.keys.add(e.code); if (!this.ended && !this.uiBlocked) { this.scoreboardHeld = true; this.emitUi('scoreboard', true); } return; }
    if (e.code === 'Escape') {
      if (this.placement) { this.cancelPlacement(); return; }
      if (this.buyOpen) { this.onBuyKey?.(); return; }
      if (!this.ended && !this.uiBlocked) { this.onEscape?.(); }
      return;
    }
    if (this._typingTarget(e)) return;
    if (this.uiBlocked || this.paused || this.ended) return;
    const b = this.binds, c = e.code;
    if (c === 'F3') { e.preventDefault(); this.settings.showFps = !this.settings.showFps; this.emitUi('settingsChanged', {}); return; }
    this.keys.add(c);
    if (e.repeat) return;
    if (this.player && this.player.alive && !this.placement) {
      if (c === b.reload) startReload(this, this.player);
      else if (c === b.inspect) { this.viewmodel.inspect(); if (this.player.weaponId === 'knife') this.emitUi('caption', { speaker: 'Melee', text: 'Stance: ' + this.viewmodel.meleeVariant }); }
      else if (c === b.drop) dropOrPickup(this, this.player);
      else if (c === 'Digit1') switchSlot(this, this.player, 'primary');
      else if (c === 'Digit2') switchSlot(this, this.player, 'secondary');
      else if (c === 'Digit3') switchSlot(this, this.player, 'melee');
      if (c === b.abilityQ) this.playerCast('Q');
      else if (c === b.abilityE) this.playerCast('E');
      else if (c === b.abilityC) this.playerCast('C');
      else if (c === b.abilityX) this.playerCast('X');
    } else if (this.player && this.player.alive && this.placement && c === b.reload) { this.cancelPlacement(); }
    if (c === b.buy) { if (this.buyAllowed() || this.buyOpen) this.onBuyKey?.(); }
    if (this.mode.id === 'range' && c === 'KeyH') this.toggleRangeHeadshotOnly();
  }

  playerCast(slot) {
    const p = this.player; if (!p || !p.alive || this.paused || this.buyOpen || this.placement) { this.audio.deny(); return { ok: false, reason: 'blocked' }; }
    if (!this.combatAllowed()) { this.audio.deny(); this.emitUi('caption', { speaker: 'System', text: 'Abilities are locked outside live combat' }); return { ok: false, reason: 'phase' }; }
    const r = this.abilities.tryCast(p, slot, {});
    if (r.needsPlacement) { this.beginPlacement(p.abilities[slot].def); return { ok: false, needsPlacement: true }; }
    if (!r.ok) { this.audio.deny(); this.emitUi('caption', { speaker: 'System', text: this._castFailText(r.reason, slot) }); }
    return r;
  }

  _castFailText(reason, slot) {
    const d = this.player.abilities[slot].def;
    return ({ 'no-charges': `${d.name}: no charges`, 'ult-points': `${d.name}: ultimate ${this.player.ultPoints}/${this.player.ultMax}`, stunned: 'Stunned', suppressed: 'Suppressed', cooldown: 'Cooling down', dead: 'Eliminated' }[reason] || 'Cannot cast now');
  }

  beginPlacement(def) { this.placement = { slot: 'E', def, actorId: this.player.id, x: this.player.x, z: this.player.z, range: def.range, radius: def.radius }; this.emitUi('placement', { active: true, type: def.id, radius: def.radius, range: def.range }); }
  movePlacement(x, z) { if (this.placement) { this.placement.tx = x; this.placement.tz = z; this.emitUi('placementMove', { x, z }); } }
  completePlacement(x, z) {
    const pl = this.placement; if (!pl) return false; const actor = this.actorById(pl.actorId);
    const r = this.abilities.tryCast(actor, pl.slot, { target: { x, z } });
    if (r.ok) { this.placement = null; this.emitUi('placement', { active: false }); this.audio.buy(); return true; }
    this.emitUi('caption', { speaker: 'System', text: r.reason === 'range' ? 'Target is out of range' : 'Cannot place smoke there' }); this.audio.deny(); return false;
  }
  cancelPlacement() { if (!this.placement) return; this.placement = null; this.emitUi('placement', { active: false }); }
  toggleRangeHeadshotOnly() { if (!this.rangeStats) return; this.rangeStats.headshotOnly = !this.rangeStats.headshotOnly; for (const d of this.rangeDummies) { d.alive = true; d.health = 100; d.respawnAt = 0; } this.emitUi('caption', { speaker: 'Range', text: 'Headshot-only: ' + (this.rangeStats.headshotOnly ? 'ON' : 'OFF') }); this.emitUi('rangeState', {}); }

  // ================================================================ ui events / sound helpers
  emitUi(type, data) { if (this.onUiEvent) { try { this.onUiEvent(type, data); } catch (e) { console.error('UI handler failed', type, e); } } }
  addSoundRing(x, z, r, type) { this.soundRings.push({ x, z, r, type, born: this.time }); if (this.soundRings.length > 24) this.soundRings.shift(); }
  emitSound(ev) {
    if (!ev || !ev.pos) return;
    for (const a of this.actors) { if (a.bot && a.alive) a.bot.hear(ev); }
    if (ev.type === 'gunshot' || ev.type === 'footstep' || ev.type === 'ability') { if (ev.actorId && this.actorById(ev.actorId)?.isPlayer) this.audio.combatDuck(0.4); }
  }
  notifyTeam(side, info) {
    const b = this.teamInfo[side]; if (!b) return; const now = this.time;
    if (info.type === 'sound' && info.actorId !== undefined) {
      const known = b.lastKnown.get(info.actorId);
      if (!known || info.t >= known.t) b.lastKnown.set(info.actorId, { x: info.x, z: info.z, t: now, strength: info.strength ?? 0.5 });
    } else if (info.type === 'reveal') {
      const ids = info.ids || (info.actorId !== undefined ? [info.actorId] : []);
      for (const id of ids) b.revealed.set(id, { until: now + 2.6, by: id });
    }
  }

  // ================================================================ round lifecycle
  beginRound() {
    const m = this.mode, now = this.time;
    this.roundActive = false; this.placement = null; this.ended = false;
    this.spike = { planted: false, dropped: false, x: 0, z: 0, carrierId: null, siteId: null, plantedThisRound: false, red: false, casingY: 0.05, nextBeepAt: 0, beep: 0, exploded: false };
    this.effects.clearRoundEffects(); this.pickups.length = 0; this.soundRings.length = 0; this.teamInfo.attack.lastKnown.clear(); this.teamInfo.attack.revealed.clear(); this.teamInfo.defense.lastKnown.clear(); this.teamInfo.defense.revealed.clear();
    for (const z of this.abilities.zones) { /* zones are cleared below */ } this.abilities.zones.length = 0; this.abilities.projectiles.length = 0;
    let homeIdx = 0, awayIdx = 0, ffaIdx = 0;
    for (const a of this.actors) {
      if (a.isRangeDummy) continue;
      const lost = !this.rules.respawn && this.roundNumber > 1 && !a.alive && m.economyEnabled !== false;
      const wipeLoadout = this.halfResetPending || this.overtimeRound;
      if (this.halfResetPending) { a.credits = m.startCredits ?? 800; a.ultPoints = 0; a.owned.primary = null; a.owned.secondary = 'classic'; }
      else if (this.overtimeRound) { a.credits = m.overtimeCredits ?? 5000; a.owned.primary = null; a.owned.secondary = 'classic'; }
      a.resetRoundLoadout({ lost: lost || wipeLoadout, mode: m });
      if (!m.economyEnabled && !m.freeBuy) a.credits = 0;
      makeAbilities(a, { free: m.abilityRules === 'all_charges' || this.rules.practice, mode: m });
      if (m.abilityRules === 'all_charges' || this.rules.practice) { a.abilities.X.charges = 1; a.ultPoints = a.ultMax; }
      if ((m.abilityChargeMul || 1) > 1) for (const slot of ['Q', 'E', 'C']) { const ab = a.abilities[slot]; if (ab.charges > 0) ab.charges = Math.min(ab.def.maxCharges, Math.round(ab.charges * m.abilityChargeMul)); }
      a.status = { blindUntil: 0, nearSightUntil: 0, stimUntil: 0, stunUntil: 0, slowUntil: 0, suppressUntil: 0 };
      a.revealedUntil = 0; a.revealedFor = null; a.lastHurtAt = -99; a.telemetry = { visibleFrames: 0, peekStart: 0, peeks: 0 }; a.roundKills = 0; a.roundDamage = 0; a.roundIncome = 0;
      // spawn point
      if (this.rules.ffa) { const sp = this._randomSpawn(a, ffaIdx++); a.x = sp.x; a.z = sp.z; a.yaw = sp.yaw; a.y = 0; a.pitch = 0; }
      else {
        const idx = a.team === this.homeSide ? homeIdx++ : awayIdx++;
        const sp = this._teamSpawn(a.team, idx); a.x = sp.x; a.z = sp.z; a.yaw = sp.yaw; a.y = 0; a.pitch = 0;
      }
      a.inputVel.x = 0; a.inputVel.z = 0; a.decel.active = false; a.stepDist = 0; a.input.fire = false; a.input.spikeHold = false;
      if (a.bot) { a.bot.bought = false; a.bot.resetForRound(); }
    }
    // mode-specific loadout / timer setup
    this.rules.prepareRound();
    if (this.mode.id === 'tdm') for (const a of this.actors) { if (!a.inv.primary) giveLoadout(a, 'phantom', 'heavy', m); if (a.armor <= 0) { a.shieldType = 'heavy'; a.armor = 50; } }
    if (this.rules.ffa) for (const a of this.actors) { if (!a.isRangeDummy) this.rules.giveSpawnLoadout?.(a); }
    // spike carrier
    if (m.spikeEnabled) {
      const attackers = this.actors.filter(a => a.team === 'attack' && a.alive && !a.isRangeDummy);
      const carrier = (this.player && this.homeSide === 'attack' && attackers.includes(this.player)) ? this.player : attackers[0];
      if (carrier) { carrier.hasSpike = true; this.spike.carrierId = carrier.id; }
    }
    // world barriers handled by FSM phase; assign spike visuals
    this.effects.setSpike({ x: 0, z: 0, visible: false });
    this._setupOrbs();
    // bot buying at the start of the buy phase (after credits/loadout are ready)
    if (m.economyEnabled && !m.freeLoadout && !this.rules.ffa) for (const a of this.actors) if (a.bot) a.bot.botBuy();
    if (this.player) {
      const slot = this.player.slot; this.viewmodel.configure({ accent: this.player.agent.color, tier: this.profileCfg.skinTier || 1, buddy: this.profileCfg.gunBuddy || null, meleeVariant: this.profileCfg.meleeVariant || 'knife' });
      this.viewmodel.setWeapon(this.player.weaponId, { equip: false });
      this.player.yaw = this.player.yaw; // already set
      this.camera.rotation.order = 'YXZ';
    }
    this.spikeTimerThisRound = m.spikeTimer || 45;
    this.fsm.beginRound();
    this.emitUi('roundStart', { round: this.roundNumber, phase: this.phase, homeSide: this.homeSide });
  }

  _teamSpawn(side, idx) {
    const base = this.map.spawns[side], m = this.mode;
    const cols = 5; const col = idx % cols, row = Math.floor(idx / cols);
    const offX = (col - (Math.min(4, (m.playerTeamSize || 5) - 1)) / 2) * 1.75;
    const offZ = (row ? 1.25 : -0.6) * (side === 'attack' ? -1 : 1);
    let x = base.x + offX, z = base.z + offZ;
    if (!this.world.walkableAt(x, z) || Math.abs(x) > 8) { x = base.x + clamp(offX, -5, 5); z = base.z; }
    if (!this.world.walkableAt(x, z)) { x = base.x; z = base.z; }
    return { x, z, yaw: side === 'attack' ? Math.PI : 0 };
  }

  _randomSpawn(actor, idx) {
    const B = this.map.bounds; let best = null, bestScore = -1;
    for (let i = 0; i < 24; i++) {
      const s = this.map.sites[i % this.map.sites.length];
      const x = s.x + (this.rng() * 2 - 1) * 7, z = s.z + (this.rng() * 2 - 1) * 7;
      if (!this.world.walkableAt(x, z)) continue;
      let md = 999; for (const o of this.actors) if (o !== actor && o.alive) md = Math.min(md, Math.hypot(o.x - x, o.z - z));
      if (md > bestScore) { bestScore = md; best = { x, z, yaw: Math.atan2(x, z) }; }
    }
    if (best) return best;
    const base = this.map.spawns[idx % 2 ? 'defense' : 'attack']; return { x: base.x + (idx % 3 - 1) * 1.5, z: base.z, yaw: base.yaw };
  }

  _setupOrbs() {
    const m = this.mode;
    if (!m.spikeEnabled || m.abilityRules === 'all_charges' || this.rules.practice || this.rules.ffa) { this.orbs = []; this.effects.setOrbs([]); return; }
    const pts = [];
    for (const s of this.map.sites) {
      const cands = [[s.x, s.z - 5], [s.x + 5, s.z - 5], [s.x - 5, s.z - 5], [s.x, s.z + 4.5]];
      for (const [x, z] of cands) if (pts.length < 5 && this.world.walkableAt(x, z) && !pts.some(p => Math.hypot(p.x - x, p.z - z) < 5)) { pts.push({ x, z, active: true }); break; }
    }
    if (pts.length < 6 && this.world.walkableAt(0, -4)) pts.push({ x: 0, z: -4, active: true });
    this.orbs = pts; this.effects.setOrbs(this.orbs.map(p => ({ x: p.x, z: p.z, active: p.active })));
  }

  onBuyPhaseEnd() { this.buyOpen = false; this.emitUi('buyPhaseEnd', {}); }
  onLiveStart(respawnMode) {
    if (this.player) this.player.input.fire = false;
    this.roundActive = true;
    if (respawnMode) { for (const a of this.actors) a.spawnProtectUntil = Math.max(a.spawnProtectUntil || 0, this.time + (this.mode.spawnProtection || 0)); }
    this.emitUi('live', { round: this.roundNumber, respawnMode: !!respawnMode });
  }

  advanceRound() {
    const m = this.mode; this.roundNumber++;
    this.halfResetPending = false; this.overtimeRound = false;
    if (m.sideSwapAfter > 0 && this.roundNumber === m.sideSwapAfter + 1 && !this.halftimeDone) {
      this.halftimeDone = true; this._swapSides(); this.halfResetPending = true;
      this.teamLossStreak = { home: 0, away: 0 };
      this.emitUi('halftime', { homeSide: this.homeSide });
    }
    if (m.overtime && this.teamScore.home >= m.roundsToWin - 1 && this.teamScore.away >= m.roundsToWin - 1) { this.overtimeActive = true; this.overtimeRound = true; }
    this.emitUi('nextRound', { round: this.roundNumber });
  }

  _swapSides() {
    const t = this.homeSide; this.homeSide = this.awaySide; this.awaySide = t;
    for (const a of this.actors) { if (this.rules.ffa) continue; a.team = a.team === t ? this.homeSide : this.awaySide; }
    if (this.mode.botsOnly) this.spectateId = this.actors.find(a => a.team === this.homeSide)?.id ?? this.spectateId;
  }

  applyEconomyUpdate() {
    const m = this.mode, last = this.lastRound; if (!last) return;
    const totals = { home: 0, away: 0 };
    for (const a of this.actors) {
      if (a.isRangeDummy) continue;
      if (!m.economyEnabled || this.rules.ffa) { a.roundIncome = 0; continue; }
      const teamId = this.teamIdOf(a), won = teamId === last.winnerTeam;
      const plant = a.team === 'attack' && last.planted; // 300 to every attacker, even in a lost round
      const attackerNoPlant = a.team === 'attack' && !last.planted && last.reason === 'time';
      const defenderAfterDetonation = a.team === 'defense' && last.reason === 'detonation';
      const survivedWithoutObjective = !won && a.alive && (attackerNoPlant || defenderAfterDetonation);
      const income = calculateRoundIncome({ won, lossStreak: last.lossBefore[teamId], kills: a.roundKills, plant, survivedWithoutObjective, multiplier: m.economyMultiplier || 1 });
      a.credits = capCredits(a.credits + income); a.roundIncome = income; totals[teamId] += a.credits;
    }
    this.economyHistory.push({ round: this.roundNumber, home: totals.home, away: totals.away });
  }

  endRound(winningSide, reason) {
    if (!['LIVE', 'SPIKE_PLANTED'].includes(this.phase) || !this.roundActive) return;
    this.roundActive = false;
    const m = this.mode, now = this.time;
    const winningTeam = winningSide === this.homeSide ? 'home' : 'away';
    const lossBefore = { ...this.teamLossStreak };
    this.lastRound = { winningSide, winnerTeam: winningTeam, reason, lossBefore, planted: this.spike.plantedThisRound || this.spike.planted, round: this.roundNumber };
    this.teamScore[winningTeam]++;
    this.teamLossStreak[winningTeam] = 0; this.teamLossStreak[winningTeam === 'home' ? 'away' : 'home'] = nextLossStreak(lossBefore[winningTeam === 'home' ? 'away' : 'home'], false);
    for (const a of this.actors) { a.input.fire = false; a.input.spikeHold = false; a.input.wishX = 0; a.input.wishZ = 0; a.planting = false; a.defusing = false; if (!a.alive) a.spikeProgress = 0; }
    this.spike.red = false; this.effects.setSpike({ x: this.spike.x, z: this.spike.z, visible: this.spike.planted, planted: true });
    if (reason === 'detonation') { this.effects.burst(this.spike.x, 1.5, this.spike.z, 0xff7b2e, 16, 1.1); this.effects.shake(1.0); this.audio.detonate(); }
    else if (reason === 'defused') this.audio.defused();
    const homeWon = winningTeam === 'home';
    if (this.player) { if (homeWon) this.audio.roundWin(); else this.audio.roundLose(); }
    this.roundHistory.push({ round: this.roundNumber, homeSide: this.homeSide, winningSide, winnerTeam: winningTeam, reason, scoreAfter: [this.teamScore.home, this.teamScore.away] });
    this.heatmap.push(...this.actors.filter(a => !a.alive && !a.isRangeDummy).map(a => ({ x: a.deathX, z: a.deathZ, team: this.teamIdOf(a), actorId: a.id })));
    this.buyOpen = false;
    this.fsm.roundEnded(this.rules.checkMatchOver());
    this.emitUi('roundEnd', { winnerSide: winningSide, winnerTeam: winningTeam, homeWon, reason, scores: { ...this.teamScore }, round: this.roundNumber, matchOver: this.fsm.matchOver });
  }

  endMatch() {
    if (this.ended) return; this.ended = true; this.paused = false; this.placement = null; this.buyOpen = false;
    const m = this.mode, winner = this.rules.winner();
    if (this.fsm) { this.fsm.phase = 'MATCH_END'; }
    const rows = this.actors.filter(a => !a.isRangeDummy).map(a => ({
      id: a.id, name: a.name, isPlayer: a.isPlayer, agentId: a.agentId, agentName: a.agent.name, role: a.role, team: a.team, teamId: this.teamIdOf(a),
      kills: a.kills, deaths: a.deaths, assists: a.assists, credits: a.credits, ultPoints: a.ultPoints, damage: Math.round(a.damageDealt), headshots: a.stats.headshots || 0, loadout: a.inv.primary ? WEAPONS[a.inv.primary].name : WEAPONS[a.inv.secondary || 'classic'].name, score: a.kills * 3 + a.assists * 1.2 + a.damageDealt * 0.008 - a.deaths * 0.25, bot: !a.isPlayer && !a.isRangeDummy
    })).sort((p, q) => q.score - p.score);
    const mvpRow = rows[0] || null;
    const duration = Math.round(this.time - this.matchStartTime);
    const summary = {
      modeId: m.id, modeName: m.name, mode: m, mapId: this.mapId, mapName: this.map.name, difficulty: this.botProfile.name + ' · ' + this.botProfile.label, tier: this.botProfile.id, isRanked: !!m.ranked,
      winner, homeWon: winner === 'home' ? true : winner === 'away' ? false : null, score: { home: this.teamScore.home, away: this.teamScore.away }, teamKills: { ...this.teamKills },
      rows, mvp: mvpRow, roundHistory: this.roundHistory.slice(), economyHistory: this.economyHistory.slice(), duration, abilityCasts: { ...this.stats.abilityCasts }, heatmap: this.heatmap.slice(), rangeStats: this.rangeStats || null, custom: this.opts.custom || null,
      playerRow: rows.find(r => r.isPlayer) || null
    };
    if (m.id === 'deathmatch') { const top = [...this.actors].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)[0]; summary.score.home = this.player ? this.player.kills : top.kills; summary.score.away = top && top !== this.player ? top.kills : (this.player ? Math.max(...this.actors.filter(a => a !== this.player).map(a => a.kills)) : 0); summary.winner = top?.isPlayer ? 'home' : 'away'; summary.homeWon = top?.isPlayer ? true : false; }
    if (this.mode.id === 'tdm') { summary.score = { home: this.teamKills.home, away: this.teamKills.away }; }
    this.emitUi('matchEnd', summary);
    if (this.onMatchEnd) { try { this.onMatchEnd(summary); } catch (e) { console.error('onMatchEnd failed', e); } }
  }

  // ================================================================ per-tick simulation
  tick(dt) {
    if (this.ended) return;
    this.time += dt; this.tickCount++;
    this.fsm.tick(dt);
    if (this.ended) return;
    const combat = this.combatAllowed();
    // human input
    const p = this.player;
    if (p) this._humanInput(p, combat);
    // bot AI
    if (combat) for (const a of this.actors) { if (a.bot && a.alive) a.bot.update(dt); }
    else for (const a of this.actors) { if (a.bot) { a.input.wishX = 0; a.input.wishZ = 0; a.input.fire = false; a.input.spikeHold = false; a.input.ads = false; } }
    // spike interaction (plant / defuse) must run before movement so rooting applies
    this._updateSpikeInteraction(dt);
    // actors
    for (const a of this.actors) {
      if (a.isRangeDummy) { if (!a.alive && a.respawnAt > 0 && this.time >= a.respawnAt) { a.alive = true; a.health = 100; a.respawnAt = 0; a.deaths = Math.max(0, a.deaths - 0); } continue; }
      if (!a.alive) {
        if (this.rules.respawn && a.respawnAt > 0 && this.time >= a.respawnAt && !this.ended) this._respawn(a);
        continue;
      }
      // shield regen (Regen Shields)
      if (a.shieldType === 'regen' && a.armor < 25 && this.tickCount % 128 === 0) a.armor = Math.min(25, a.armor + 1);
      stepActorMovement(this, a, dt);
      updateGun(this, a, dt);
    }
    // abilities, zones, projectiles
    this.abilities.tick(dt);
    // spike timers / beeps / visuals
    this._updateSpikeTimers(dt);
    // orbs
    this._updateOrbs();
    // pickups (auto-pickup spike)
    if (this.mode.spikeEnabled) for (const pk of [...this.pickups]) { if (pk.weaponId !== 'spike') continue; for (const a of this.actors) { if (!a.alive || a.team !== 'attack' || a.hasSpike || a.ffa) continue; if (Math.hypot(a.x - pk.x, a.z - pk.z) < 1.35) { this.pickUpSpike(a, pk); break; } } }
    // respawn / range refill
    if (this.rules.practice && p) { for (const slot of ['primary', 'secondary']) { const am = p.ammo[slot]; if (am && am.reserve < 300) am.reserve = 9999; } }
    // intel for minimap
    if (this.tickCount % 8 === 0) this._updateIntel();
    // round / match rules
    if (combat) this._tickRules(dt);
    // audio listener
    const v = this._viewActor();
    if (v) this.audio.updateListener(v.x, v.eyeY, v.z, v.yaw);
  }

  _humanInput(p, combat) {
    const inp = p.input, b = this.binds, k = this.keys;
    inp.fire = false; inp.ads = false; inp.jump = false; inp.crouch = false; inp.walk = false; inp.spikeHold = false; inp.wishX = 0; inp.wishZ = 0;
    if (!p.alive || this.paused || this.placement || this.uiBlocked) return;
    if (!['BUY_PHASE', 'BARRIER_DROP', 'LIVE', 'SPIKE_PLANTED'].includes(this.phase)) return;
    let f = 0, r = 0;
    if (k.has(b.forward)) f += 1; if (k.has(b.back)) f -= 1; if (k.has(b.right)) r += 1; if (k.has(b.left)) r -= 1;
    if (f || r) { const fw = yawForward(p.yaw), rt = yawRight(p.yaw); let wx = fw.x * f + rt.x * r, wz = fw.z * f + rt.z * r; const l = Math.hypot(wx, wz) || 1; inp.wishX = wx / l; inp.wishZ = wz / l; }
    inp.jump = k.has(b.jump); inp.crouch = k.has(b.crouch); inp.walk = k.has(b.walk);
    if (combat && !this.buyOpen) { inp.fire = this.mouse.left; inp.ads = this.mouse.right; inp.spikeHold = k.has(b.use); }
  }

  _tickRules(dt) {
    const m = this.mode;
    if (this.rules.practice) return;
    if (this.rules.respawn) {
      // TDM kill limit reaches as kills happen; checked at start of next tick by FSM. Nothing else here.
      return;
    }
    // elimination win
    if (this.phase !== 'LIVE' && this.phase !== 'SPIKE_PLANTED') return;
    const atk = this.aliveOnSide('attack'), def = this.aliveOnSide('defense');
    if (atk === 0 && def > 0) this.endRound('defense', 'elimination');
    else if (def === 0 && atk > 0) this.endRound('attack', 'elimination');
    else if (atk === 0 && def === 0) this.endRound('defense', 'elimination');
  }

  _updateIntel() {
    const now = this.time, side = this.player ? this.player.team : this.homeSide, isFfa = !!this.rules.ffa;
    const spotted = new Map(), revealed = new Map(), lk = [];
    const allies = isFfa ? (this.player && this.player.alive ? [this.player] : []) : this.actors.filter(a => a.alive && a.team === side && !a.isRangeDummy);
    const enemies = isFfa ? this.actors.filter(a => a.alive && a !== this.player && !a.isRangeDummy) : this.actors.filter(a => a.alive && a.team !== side && !a.isRangeDummy);
    for (const e of enemies) {
      if ((e.revealedUntil || 0) > now && (e.revealedFor === side || this.rules.ffa === false)) { if (e.revealedFor === side) revealed.set(e.id, { x: e.x, z: e.z }); }
      let seen = false;
      for (const al of allies) {
        if (al.isBlind(now)) continue;
        const dist = Math.hypot(e.x - al.x, e.z - al.z); if (dist > 75) continue;
        if (al.isNearSighted(now) && dist > 6) continue;
        if (dist < 1.6 || this.world.losClear(al.x, al.eyeY, al.z, e.x, e.z + 0.0001 + e.eyeY, e.z)) { seen = true; break; }
      }
      if (seen) spotted.set(e.id, { x: e.x, z: e.z });
    }
    // last-known enemy markers come from bot team intel (pings / sounds), never from unseen live positions
    const info = this.teamInfo[side];
    if (info) for (const [id, v] of info.lastKnown) { if (now - v.t <= 4) { const e = this.actorById(id); if (e && e.alive && !spotted.has(id) && !revealed.has(id)) lk.push({ x: v.x, z: v.z, age: now - v.t }); } }
    if (this.player && this.player.team === 'ffa') { /* FFA minimap uses spotted only */ }
    this.intel = { spotted, revealed, lastKnown: lk, rings: this.soundRings.filter(r => now - r.born < 1.4) };
    this.soundRings = this.soundRings.filter(r => now - r.born < 2);
  }

  _updateOrbs() {
    const now = this.time;
    for (const o of this.orbs) {
      if (!o.active) continue;
      for (const a of this.actors) {
        if (!a.alive || a.isRangeDummy || a.ffa) continue;
        if (Math.hypot(a.x - o.x, a.z - o.z) < 1.25) {
          o.active = false; if (a.ultPoints < a.ultMax) a.ultPoints = Math.min(a.ultMax, a.ultPoints + 1);
          this.effects.setOrbs(this.orbs);
          if (a.isPlayer) { this.audio.orbPickup(); this.emitUi('caption', { speaker: 'System', text: 'Ultimate orb collected (' + a.ultPoints + '/' + a.ultMax + ')' }); this.emitUi('abilityState', {}); }
          break;
        }
      }
    }
  }

  // ================================================================ spike
  _updateSpikeInteraction(dt) {
    const m = this.mode; if (!m.spikeEnabled) return;
    const sp = this.spike, now = this.time, phase = this.phase;
    if (sp.planted) {
      if (phase !== 'SPIKE_PLANTED') return;
      let defuser = null;
      for (const a of this.actors) {
        if (!a.alive || a.isRangeDummy || a.team !== 'defense') continue;
        if (Math.hypot(a.x - sp.x, a.z - sp.z) <= 1.9 && a.input.spikeHold && now >= a.status.stunUntil) { defuser = a; break; }
      }
      // cancel any actor who stopped defusing
      for (const a of this.actors) {
        if (a.defusing && a !== defuser) {
          a.defusing = false;
          if (a.defuseProgress >= 3.5) { a.defuseProgress = 3.5; a.defuseHalf = true; } else { a.defuseProgress = 0; a.defuseHalf = false; }
          if (a.isPlayer) { this.emitUi('caption', { speaker: 'System', text: 'Defuse cancelled at ' + a.defuseProgress.toFixed(1) + 's' + (a.defuseHalf ? ' (half checkpoint holds)' : '') }); }
        }
      }
      if (defuser) {
        if (!defuser.defusing) {
          defuser.defusing = true;
          if (!defuser.defuseHalf) defuser.defuseProgress = 0; else defuser.defuseProgress = Math.max(3.5, defuser.defuseProgress);
          this.audio.defuseStart({ half: defuser.defuseProgress >= 3.5 });
          this.emitSound({ type: 'ability', pos: { x: sp.x, y: 0.6, z: sp.z }, radius: 24, team: defuser.team, actorId: defuser.id });
          if (defuser.isPlayer) { this.addSoundRing(defuser.x, defuser.z, 32, 'defuse'); this.emitUi('caption', { speaker: 'System', text: defuser.defuseProgress > 0 ? 'Resuming defuse from 3.5 s' : 'Defusing...' }); }
        }
        defuser.rooted = true; defuser.vx = 0; defuser.vz = 0; defuser.inputVel.x = 0; defuser.inputVel.z = 0; defuser.decel.active = false;
        defuser.defuseProgress = Math.min(7, defuser.defuseProgress + dt * (m.defuseSpeed || 1));
        if (defuser.defuseProgress >= 3.5 && !defuser.defuseHalf) { defuser.defuseHalf = true; if (defuser.isPlayer) this.emitUi('caption', { speaker: 'System', text: 'Half defuse checkpoint reached' }); }
        sp.red = true; sp.casingY = 0.05 + (defuser.defuseProgress / 7) * 0.58;
        sp.defuseProgress = defuser.defuseProgress;
        if (defuser.defuseProgress >= 7) { defuser.defuseProgress = 0; defuser.defuseHalf = false; defuser.defusing = false; this.defuseSpike(defuser); }
      } else {
        sp.red = false;
        // outer casing rests at the highest held defuse progress (half checkpoint persists)
        let best = 0; for (const a of this.actors) if (a.defuseProgress > best) best = a.defuseProgress;
        sp.defuseProgress = best; sp.casingY = 0.05 + (best / 7) * 0.58;
      }
      return;
    }
    // planting
    let planter = null;
    if (phase === 'LIVE' || this.rules.practice) {
      for (const a of this.actors) {
        if (!a.alive || a.isRangeDummy || a.team !== 'attack' || !a.hasSpike) continue;
        if (!a.input.spikeHold || now < a.status.stunUntil) continue;
        const site = this.world.siteAt(a.x, a.z); if (!site) continue;
        planter = a; planter.plantSite = site; break;
      }
    }
    for (const a of this.actors) {
      if (a.planting && a !== planter) { a.planting = false; a.spikeProgress = 0; if (a.isPlayer) this.emitUi('caption', { speaker: 'System', text: 'Plant cancelled' }); }
    }
    if (planter) {
      if (!planter.planting) { planter.planting = true; planter.spikeProgress = 0; this.audio.spikePlantStart(); this.emitSound({ type: 'ability', pos: { x: planter.x, y: 0.5, z: planter.z }, radius: 20, team: planter.team, actorId: planter.id }); if (planter.isPlayer) this.emitUi('caption', { speaker: 'System', text: 'Planting Spike...' }); }
      planter.rooted = true; planter.vx = 0; planter.vz = 0; planter.inputVel.x = 0; planter.inputVel.z = 0; planter.decel.active = false;
      planter.spikeProgress = Math.min(4, planter.spikeProgress + dt);
      if (planter.spikeProgress >= 4) { planter.planting = false; planter.rooted = false; const site = planter.plantSite || this.world.siteAt(planter.x, planter.z); planter.spikeProgress = 0; this.plantSpike(planter, site); }
    }
  }

  plantSpike(actor, site) {
    const sp = this.spike, now = this.time;
    actor.hasSpike = false; actor.spikeProgress = 0; actor.planting = false; actor.rooted = false;
    sp.planted = true; sp.dropped = false; sp.x = actor.x; sp.z = actor.z; sp.siteId = site ? site.id : (this.world.siteAt(actor.x, actor.z)?.id || 'A'); sp.plantedAt = now; sp.plantedBy = actor.id; sp.plantedThisRound = true; sp.carrierId = null; sp.red = false; sp.casingY = 0.05; sp.nextBeepAt = now; sp.beep = 0;
    if (actor.ultPoints < actor.ultMax) actor.ultPoints++;
    for (const p of [...this.pickups]) if (p.weaponId === 'spike') this.removePickup(p);
    this.spikeTimerTotal = this.spikeTimerThisRound || this.mode.spikeTimer || 45;
    this.spikeTimeLeft = this.spikeTimerTotal;
    this.fsm.plantSpike(this.spikeTimerTotal);
    if (this.phase !== 'SPIKE_PLANTED') { return; }
    this.audio.spikePlanted(); if (actor.isPlayer) this.addSoundRing(actor.x, actor.z, 32, 'plant');
    this.emitUi('spikePlanted', { by: actor.name, site: sp.siteId, playerPlanted: actor.isPlayer });
    this.emitUi('caption', { speaker: actor.name, text: 'Spike planted at ' + sp.siteId + ' Site' });
    if (actor.isPlayer) this.emitUi('abilityState', {});
    this.effects.burst(actor.x, 1.2, actor.z, 0x35d7ff, 2.6, 0.4);
  }

  defuseSpike(actor) {
    const sp = this.spike; sp.planted = false; sp.red = false; actor.defusing = false; actor.defuseProgress = 0; actor.defuseHalf = false; actor.rooted = false;
    if (actor.ultPoints < actor.ultMax) actor.ultPoints++;
    this.audio.defused(); if (actor.isPlayer) this.addSoundRing(actor.x, actor.z, 32, 'defuse');
    this.emitUi('spikeDefused', { by: actor.name, playerDefused: actor.isPlayer });
    this.emitUi('caption', { speaker: actor.name, text: 'Spike defused' });
    this.endRound('defense', 'defused');
  }

  detonateSpike() {
    const sp = this.spike; if (!sp.planted) return; sp.exploded = true;
    this.effects.setSpike({ x: sp.x, z: sp.z, visible: true, planted: true, red: true, casingY: sp.casingY });
    this.endRound('attack', 'detonation');
  }

  _updateSpikeTimers(dt) {
    const sp = this.spike, m = this.mode; if (!m.spikeEnabled) return;
    if (sp.planted) {
      if (this.phase === 'SPIKE_PLANTED') {
        const total = this.spikeTimerTotal || 45, rem = Math.max(0, this.spikeTimeLeft);
        const elapsed = total - rem, mapped = (elapsed / total) * 45;
        const rate = mapped < 25 ? 1 : mapped < 35 ? 2 : mapped < 40 ? 4 : 8;
        if (this.time >= sp.nextBeepAt && rem > 0) {
          sp.nextBeepAt = this.time + 1 / rate; sp.beep = this.time + 0.09;
          this.audio.spikeBeep({ remaining: rem, final: rem <= 5, own: true });
          if (this.player && this.player.alive) this.emitUi('spikeBeep', { remaining: rem });
        }
      }
      this.effects.setSpike({ x: sp.x, z: sp.z, visible: true, planted: true, red: sp.red, casingY: sp.casingY, beep: this.time < sp.beep ? 1 : 0 });
    } else if (sp.dropped) {
      this.effects.setSpike({ x: sp.x, z: sp.z, visible: true, planted: false, red: false, casingY: 0.05, beep: 0 });
    } else this.effects.setSpike({ x: 0, z: 0, visible: false });
  }

  dropSpike(actor, isDeath = false) {
    const sp = this.spike; if (sp.planted) return;
    let x = actor.x, z = actor.z;
    if (!this.world.walkableAt(x, z)) { const c = this.world.nearestWalkable(x, z); if (c) { x = this.world.nav.x1 + c.ix + 0.5; z = this.world.nav.z1 + c.iz + 0.5; } }
    sp.dropped = true; sp.x = x; sp.z = z; sp.carrierId = null; actor.hasSpike = false;
    for (const p of [...this.pickups]) if (p.weaponId === 'spike') this.removePickup(p);
    const pk = spawnPickup(this, 'spike', 0, 0, x, z, true); pk.spike = true;
    this.emitSound({ type: 'ability', pos: { x, y: 0.3, z }, radius: 10, team: actor.team, actorId: actor.id });
  }

  pickUpSpike(actor, pickup) {
    this.spike.dropped = false; this.spike.carrierId = actor.id; actor.hasSpike = true;
    this.removePickup(pickup);
    if (actor.isPlayer) { this.audio.orbPickup(); this.emitUi('caption', { speaker: 'System', text: 'Spike picked up — hold 4 in a site to plant' }); this.emitUi('abilityState', {}); }
  }

  removePickup(p) { const i = this.pickups.indexOf(p); if (i >= 0) this.pickups.splice(i, 1); if (p.obj) this.effects.removePickup(p.obj); }

  // ================================================================ buy / economy API
  buyWeapon(actor, id, silent = false) {
    const w = WEAPONS[id]; if (!w || id === 'knife' || id === 'spike' || !actor.alive) return false;
    if (!this.buyAllowed()) { if (!silent) this.emitUi('caption', { speaker: 'System', text: 'Buy phase is over' }); return false; }
    const price = (this.mode.economyEnabled && !this.mode.freeBuy && !this.rules.practice) ? w.price : 0;
    if (price > actor.credits) { if (!silent) { this.audio.deny(); this.emitUi('caption', { speaker: 'System', text: 'Not enough credits' }); } return false; }
    actor.credits -= price;
    if (w.category === 'Sidearm') {
      actor.inv.secondary = id; actor.owned.secondary = id; actor.ammo.secondary = { mag: w.mag, reserve: w.reserve };
      actor.slot = 'secondary'; actor.weaponId = id;
    } else {
      actor.inv.primary = id; actor.owned.primary = id; actor.ammo.primary = { mag: w.mag, reserve: w.reserve };
      actor.slot = 'primary'; actor.weaponId = id;
    }
    actor.gun.reloading = false; actor.gun.adsT = 0; actor.gun.equipRemaining = w.equipTime || 0.3; actor.gun.fireTimer = 0; actor.gun.bladeStorm = null; actor.gun.resetSpray();
    if (actor.isPlayer) { this.viewmodel.setWeapon(id, { equip: true, equipDur: w.equipTime || 0.3 }); if (!silent) this.audio.buy(); }
    if (!silent) { this.emitUi('buyChanged', {}); this.emitUi('weaponState', {}); this.emitUi('caption', { speaker: 'Buy Menu', text: 'Purchased ' + w.name + (price ? ' (−' + price + ')' : '') }); }
    return true;
  }

  buyShield(actor, type, silent = false) {
    if (this.mode.noShields || !actor.alive) return false;
    const price = shieldCost(type); if (!price) return false;
    if (!this.buyAllowed()) { if (!silent) this.emitUi('caption', { speaker: 'System', text: 'Buy phase is over' }); return false; }
    const cost = (this.mode.economyEnabled && !this.mode.freeBuy) ? price : 0;
    if (cost > actor.credits) { if (!silent) { this.audio.deny(); this.emitUi('caption', { speaker: 'System', text: 'Not enough credits' }); } return false; }
    actor.credits -= cost; actor.shieldType = type; actor.armor = shieldArmor(type);
    if (!silent) { this.audio.buy(); this.emitUi('buyChanged', {}); this.emitUi('caption', { speaker: 'Buy Menu', text: 'Purchased ' + (type === 'heavy' ? 'Heavy Shields' : type === 'regen' ? 'Regen Shields' : 'Light Shields') + (cost ? ' (−' + cost + ')' : '') }); }
    return true;
  }

  buyAbility(actor, slot, silent = false) {
    if (slot === 'X' || slot === 'E') return false;
    const ab = actor.abilities[slot], d = ab.def; if (!ab || ab.charges >= d.maxCharges) return false;
    if (!this.buyAllowed()) { if (!silent) this.emitUi('caption', { speaker: 'System', text: 'Buy phase is over' }); return false; }
    const price = (this.mode.economyEnabled && !this.mode.freeBuy && !this.rules.practice) ? d.cost : 0;
    if (price > actor.credits) { if (!silent) { this.audio.deny(); this.emitUi('caption', { speaker: 'System', text: 'Not enough credits' }); } return false; }
    actor.credits -= price; ab.charges++;
    if (!silent) { this.audio.buy(); this.emitUi('buyChanged', {}); this.emitUi('abilityState', {}); this.emitUi('caption', { speaker: 'Buy Menu', text: 'Purchased ' + d.name + ' charge' + (price ? ' (−' + price + ')' : '') }); }
    return true;
  }

  // ================================================================ respawns & practice
  _respawn(a) {
    const m = this.mode;
    a.alive = true; a.health = 100; a.armor = 0; a.shieldType = null; a.respawnAt = 0; a.crouchT = 0; a.crouching = false; a.vy = 0; a.vx = 0; a.vz = 0; a.onGround = true; a.planting = false; a.defusing = false; a.spikeProgress = 0; a.defuseProgress = 0; a.defuseHalf = false; a.rooted = false;
    a.status = { blindUntil: 0, nearSightUntil: 0, stimUntil: 0, stunUntil: 0, slowUntil: 0, suppressUntil: 0 }; a.blindAmount = 0; a.nearSightAmount = 0; a.gun = new Gun(a); a.decel = { active: false, t: 0, A: 0, dx: 0, dz: 0 }; a.inputVel = { x: 0, z: 0 };
    if (this.rules.ffa) { const sp = this._randomSpawn(a, Math.floor(this.rng() * 6)); a.x = sp.x; a.z = sp.z; a.yaw = sp.yaw; a.pitch = 0; this.rules.giveSpawnLoadout?.(a); }
    else {
      // TDM: spawn near own base, give free default loadout + armor
      const idx = this.actors.filter(x => x.team === a.team).indexOf(a);
      const sp = this._teamSpawn(a.team, Math.max(0, idx)); a.x = sp.x; a.z = sp.z; a.yaw = sp.yaw; a.pitch = 0;
      giveLoadout(a, 'phantom', null, m); a.armor = 50; a.shieldType = 'heavy';
    }
    makeAbilities(a, { free: true, mode: m }); a.ultPoints = Math.min(a.ultPoints, a.ultMax);
    a.spawnProtectUntil = this.time + (m.spawnProtection || 0);
    if (a.bot) { a.bot.resetForRound(); a.bot.nextThink = this.time + 0.05; }
    if (a.isPlayer) { this.viewmodel.setWeapon(a.weaponId, { equip: false }); this.audio.orbPickup(); }
    this.effects.burst(a.x, 1.0, a.z, 0x8fe8ff, 2.2, 0.35);
  }

  startRange() {}
  startPractice() {
    const p = this.player; if (!p) return; const m = this.mode;
    p.resetRoundLoadout({ lost: false, mode: m });
    giveLoadout(p, 'vandal', null, m); p.ammo.primary = { mag: 25, reserve: 9999 }; p.ammo.secondary = { mag: 12, reserve: 9999 };
    p.x = this.rangeOrigin.x; p.z = this.rangeOrigin.z; p.yaw = this.rangeOrigin.yaw; p.pitch = 0; p.ultPoints = 7; makeAbilities(p, { free: true, mode: m }); p.ultPoints = 7;
    for (const d of this.rangeDummies || []) { d.alive = true; d.health = 100; d.respawnAt = 0; d.x = 0; d.z = this.rangeOrigin.z + d.rangeDist; }
    this.world.setBarriers(false); this.roundActive = true;
    this.viewmodel.configure({ accent: p.agent.color, tier: this.profileCfg.skinTier || 1, buddy: this.profileCfg.gunBuddy || null, meleeVariant: this.profileCfg.meleeVariant || 'knife' });
    this.viewmodel.setWeapon(p.weaponId, { equip: false });
    this.emitUi('roundStart', { round: 0, phase: 'LIVE', homeSide: 'attack', range: true });
    this.emitUi('live', { round: 0, respawnMode: true, range: true });
  }

  // ================================================================ view / loop / render
  _viewActor() {
    if (this.rules?.practice) return this.player;
    if (this.player && this.player.alive && !this.mode.botsOnly) return this.player;
    let a = this.actorById(this.spectateId);
    if (!a || !a.alive) {
      const pool = this.actors.filter(x => x.alive && !x.isRangeDummy);
      if (this.player && !this.rules.ffa) { a = pool.find(x => x.team === this.player.team) || pool[0]; } else a = pool[0];
      if (a) this.spectateId = a.id;
    }
    return a || null;
  }

  _spectateInfo() {
    if (!this.player || this.rules.practice) return null;
    if (this.player.alive && !this.mode.botsOnly) return null;
    const v = this._viewActor(); if (!v) return null;
    return { id: v.id, name: v.name, teammate: !this.rules.ffa && v.team === this.player.team, botsOnly: !!this.mode.botsOnly };
  }

  _loop(nowMs) {
    if (this.disposed) return;
    this._raf = requestAnimationFrame(this._boundLoop);
    const rawDt = (nowMs - this.lastTs) / 1000; this.lastTs = nowMs;
    const realDt = clamp(rawDt, 0.001, 0.1);
    this.fpsEMA += (rawDt * 1000 - this.fpsEMA) * 0.08;
    const cap = this.fpsCap || 0;
    if (cap > 0 && nowMs - this.lastRenderAt < 1000 / cap - 1.2) return;
    const frameStart = performance.now();
    let simMs = 0;
    if (!this.paused && !this.ended) {
      this.accumulator += realDt;
      const simStart = performance.now(); let steps = 0;
      const dt = this.tickDt;
      while (this.accumulator >= dt && steps < 12) { this.tick(dt); this.accumulator -= dt; steps++; if (this.ended) break; }
      if (steps === 12) this.accumulator = 0;
      simMs = performance.now() - simStart;
    }
    this.lastSimMs = this.lastSimMs ? this.lastSimMs * 0.9 + simMs * 0.1 : simMs;
    this.lastRenderAt = nowMs;
    this.renderer.info.reset();
    this.render(realDt);
    this._metricsUpdate(realDt, frameStart);
    if (this.onFrame) { try { this.onFrame(realDt); } catch (e) { if (!this._frameErr) { this._frameErr = true; console.error('frame callback error', e); } } }
  }

  _onGovernorChange(ev) {
    if (!ev) return;
    if (ev.changed?.includes('tickRateHz')) { this.tickRateHz = ev.tickRateHz; this.tickDt = 1 / this.tickRateHz; }
    if (ev.changed?.includes('renderScale') || !this.graphics || this.graphics.dynamicRes !== false) {
      if (this.dynScale !== ev.renderScale) { this.dynScale = ev.renderScale; this.resize(); }
    }
    if (ev.changed?.includes('fallbackNotice')) {
      this.fallbackActive = !!ev.fallbackActive;
      try { this.onPerfNotice?.({ fallbackActive: this.fallbackActive, fps: ev.avgFps }); } catch (e) { /* ignore */ }
      this.emitUi('perfNotice', { fallbackActive: this.fallbackActive, fps: ev.avgFps });
    }
  }

  _metricsUpdate(dt, frameStart) {
    const cpuMs = performance.now() - frameStart;
    if (!this.metrics) this.metrics = { frames: 0, times: [], cpu: [] };
    const m = this.metrics; m.frames++; m.times.push(dt * 1000); m.cpu.push(cpuMs); if (m.times.length > 240) { m.times.shift(); m.cpu.shift(); }
    const sorted = m.times.slice().sort((a, b) => a - b);
    m.avgFrameMs = m.times.reduce((s, v) => s + v, 0) / m.times.length; m.p99FrameMs = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))] || 0;
    m.avgCpuMs = m.cpu.reduce((s, v) => s + v, 0) / m.cpu.length; m.fps = m.avgFrameMs > 0 ? 1000 / m.avgFrameMs : 0;
    const ri = this.renderer.info;
    m.drawCalls = ri.render.calls; m.triangles = ri.render.triangles; m.geometries = ri.memory.geometries; m.textures = ri.memory.textures; m.simMs = this.lastSimMs || 0;
    m.width = this.renderW; m.height = this.renderH;
    m.tickRateHz = this.tickRateHz; m.renderScale = this.dynScale;
    // Rolling p95 governor: adapts render scale and tick rate (64/96/128 Hz) with hysteresis.
    if (this.graphics.dynamicRes !== false && !this.paused) {
      const gov = this.governor.sample(dt * 1000);
      if (gov) { m.p95Ms = gov.p95Ms; m.governorFps = gov.avgFps; }
    }
  }

  /** Synchronous deterministic stepping for tests/verification. Does not render. */
  simulate(seconds) { const n = Math.max(1, Math.round(seconds / TICK_DT)); return this.stepTicks(n); }
  stepTicks(n) {
    const t0 = performance.now(); const wasPaused = this.paused;
    this.paused = false; // direct tick calls are an explicit simulation step (the rAF loop still respects pause)
    try { for (let i = 0; i < n; i++) { if (this.ended) break; this.tick(TICK_DT); } }
    finally { this.paused = wasPaused; }
    this.lastSimMs = performance.now() - t0;
    return { ticks: n, time: this.time, phase: this.phase, ended: this.ended };
  }

  render(frameDt) {
    if (this.disposed) return;
    const dt = clamp(frameDt || 0.016, 0.0001, 0.1);
    this.frame++;
    this._renderCamera(dt);
    this.world.update(dt); this.effects.update(dt);
    // actor views
    const view = this._viewActor(); const hideId = view && (view.isPlayer || this._spectatingFirstPerson()) ? view.id : -1;
    for (const a of this.actors) { const v = this.actorViews.get(a.id); if (v) v.update(dt, a.id !== hideId); }
    // viewmodel
    const p = this.player, v = this._viewActor();
    const scoped = v && v.weapon.scope && v.gun.adsT > 0.72;
    this.viewmodel.update(dt, {
      adsT: v ? v.gun.adsT : 0, speed: v ? Math.hypot(v.vx, v.vz) : 0, onGround: v ? v.onGround : true, crouchT: v ? v.crouchT : 0,
      hidden: !p || !v || view !== p || this.placement || scoped || !p.alive || this.buyOpen || this.ended || this.phase === 'MATCH_END' || (this.phase === 'ROUND_END' && this._roundEndHidden?.()),
      scoped: !!scoped
    });
    const gu = this.gradePass?.material.uniforms;
    if (gu) {
      gu.uTime.value = this.time;
      const mb = this.settings.motionBlur && v ? clamp(Math.hypot(v.vx, v.vz) / Math.max(0.1, v.vmax), 0, 1) * 0.85 : 0;
      const dof = this.settings.dof && v ? clamp(v.gun.adsT, 0, 1) * 0.45 : 0;
      gu.uBlur.value = Math.max(mb, dof);
    }
    this.composer.render(dt);
    const sz = this.renderer.getDrawingBufferSize(this._sz || (this._sz = new THREE.Vector2())); this.renderW = sz.x; this.renderH = sz.y;
  }

  _spectatingFirstPerson() { if (!this.player) return false; const v = this._viewActor(); if (!v) return false; if (this.mode.botsOnly) return true; return !(this.player.alive && v === this.player); }
  _roundEndHidden() { return false; }

  _renderCamera(dt) {
    const v = this._viewActor(); const cam = this.camera;
    let px = 0, py = 1.65, pz = 0, yaw = 0, pitch = 0, zoom = 1, roll = 0;
    if (v) {
      px = v.x; py = v.eyeY; pz = v.z; yaw = v.yaw + v.gun.recoilYaw; pitch = v.pitch + v.gun.recoilPitch;
      const w = activeWeapon(v); zoom = lerp(1, w.adsZoom || 1, v.gun.adsT); if (w.isBlade) zoom = 1;
      if (v.isBlind(this.time) || (v.blindUntil || 0) > this.time) pitch += Math.sin(this.time * 23) * 0.01 * clamp(((v.blindUntil || 0) - this.time), 0, 1);
    }
    // small camera shake
    const sh = this.effects.shakeAmt * (this.settings.reducedMotion ? 0.15 : 1);
    if (sh > 0.001) { yaw += Math.sin(this.time * 61.3) * sh * 0.02; pitch += Math.cos(this.time * 53.7) * sh * 0.018; roll = Math.sin(this.time * 81) * sh * 0.02; }
    cam.position.set(px, py, pz);
    cam.rotation.set(clamp(pitch, -1.53, 1.53), yaw, roll, 'YXZ');
    const fov = BASE_VFOV / Math.max(0.2, zoom);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
  }

  dispose() {
    if (this.disposed) return; this.disposed = true; cancelAnimationFrame(this._raf); this.abort.abort();
    try { this.renderer.dispose(); } catch (e) {}
    try { this.scene.traverse(o => { o.geometry?.dispose?.(); if (o.material) { const mats = Array.isArray(o.material) ? o.material : [o.material]; for (const m of mats) { m.map?.dispose?.(); m.dispose?.(); } } }); } catch (e) {}
    try { this.envRT?.dispose?.(); } catch (e) {}
  }
}

export { GRAPHICS_PRESETS, DEFAULT_BINDS, BASE_VFOV };
