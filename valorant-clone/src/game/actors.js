import WEAPONS from '../data/weapons.json' with { type: 'json' };
import AGENTS from '../data/agents.json' with { type: 'json' };
import { MOVE, deadZoneSpeed, inAccuracyDeadZone } from './movement.js';

export { WEAPONS };
export const AGENT_LIST = AGENTS.agents;
export const AGENT_BY_ID = Object.fromEntries(AGENT_LIST.map(a => [a.id, a]));
export const SLOTS = ['Q', 'E', 'C', 'X'];
export const SLOT_KEYS = { Q: 'Q', E: 'E', C: 'C', X: 'X' };

export class Gun {
  constructor(actor) {
    this.fireTimer = 0; this.bloom = 0; this.shotsInSpray = 0; this.lastShotAt = -99; this.protectedIndex = 0;
    this.horizDir = actor.id % 2 ? 1 : -1; this.patternStep = 0;
    this.recoilPitch = 0; this.recoilYaw = 0; this.recoilDelay = 0;
    this.reloading = false; this.reloadRemaining = 0; this.reloadDur = 0;
    this.equipRemaining = 0; this.adsT = 0; this.prevTrigger = false; this.knifeCooldown = 0; this.triggerReset = true;
    this.bladeStorm = null; // { count, until }
  }
  resetSpray() { this.bloom = 0; this.shotsInSpray = 0; this.protectedIndex = 0; this.patternStep = 0; this.triggerReset = true; }
}

let nextId = 1;
export class Actor {
  constructor(opts) {
    this.id = nextId++;
    this.name = opts.name || 'Player';
    this.team = opts.team || 'attack';
    this.isPlayer = !!opts.isPlayer;
    this.agentId = opts.agentId || 'duelist';
    this.agent = AGENT_BY_ID[this.agentId] || AGENT_LIST[0];
    this.role = this.agent.role; this.agentColor = this.agent.color;
    this.ffa = !!opts.ffa;
    this.x = 0; this.y = 0; this.z = 0; this.vx = 0; this.vy = 0; this.vz = 0; this.yaw = 0; this.pitch = 0;
    this.health = 100; this.armor = 0; this.shieldType = null; this.alive = true;
    this.crouching = false; this.crouchT = 0; this.onGround = true; this.coyote = 0; this.jumpBuffer = 0; this.jumpHeld = false;
    this.credits = 800; this.kills = 0; this.deaths = 0; this.assists = 0; this.damageDealt = 0; this.roundKills = 0; this.roundDamage = 0;
    this.ultPoints = 0; this.ultMax = 7; this.spikeKills = 0; this.eKills = 0;
    this.inv = { primary: null, secondary: 'classic', melee: 'knife' };
    this.ammo = { primary: { mag: 0, reserve: 0 }, secondary: { mag: 12, reserve: 36 }, melee: { mag: 0, reserve: 0 } };
    this.owned = { primary: null, secondary: 'classic' }; // weapon held from previous rounds
    this.slot = 'secondary'; this.weaponId = 'classic'; this.gun = new Gun(this);
    this.hasSpike = false; this.rooted = false;
    this.planting = false; this.defusing = false; this.spikeProgress = 0; this.defuseProgress = 0; this.defuseHalf = false;
    this.status = { blindUntil: 0, nearSightUntil: 0, stimUntil: 0, stunUntil: 0, slowUntil: 0, suppressUntil: 0 };
    this.abilities = {};
    for (const s of SLOTS) { const d = this.agent.abilities[s]; this.abilities[s] = { def: d, charges: 0, cooldownUntil: 0 }; }
    this.input = { wishX: 0, wishZ: 0, jump: false, crouch: false, walk: false, fire: false, ads: false, spikeHold: false };
    this.blindAmount = 0; this.nearSightAmount = 0;
    this.recentDamagers = new Map(); this.recentUtility = new Map();
    this.respawnAt = 0; this.spawnProtectUntil = 0; this.deathX = 0; this.deathZ = 0;
    this.stepDist = 0; this.lastHurtAt = -99; this.lastHurtFrom = null; this.lastHurtAmount = 0;
    this.telemetry = { visibleFrames: 0, peekStart: 0, peeks: 0 }; this.visibleToPlayer = false;
    this.bot = null; this.autoBuyDone = false; this.stats = { headshots: 0 };
  }

  get weapon() { return WEAPONS[this.weaponId] || WEAPONS.classic; }
  get vmax() { return this.weapon.speed || 5.4; }
  get height() { return MOVE.standHeight + (MOVE.crouchHeight - MOVE.standHeight) * this.crouchT; }
  get eyeH() { return MOVE.standEye + (MOVE.crouchEye - MOVE.standEye) * this.crouchT; }
  get eyeY() { return this.y + this.eyeH; }
  get deadZone() { return deadZoneSpeed(this.vmax); }
  get speed2D() { return Math.hypot(this.vx, this.vz); }
  get inDeadZone() { return this.onGround && inAccuracyDeadZone(this.speed2D, this.vmax); }
  get adsActive() { return this.gun.adsT > 0.55; }
  isStunned(now) { return now < this.status.stunUntil; }
  isBlind(now) { return now < this.status.blindUntil; }
  isNearSighted(now) { return now < this.status.nearSightUntil; }
  isStimmed(now) { return now < this.status.stimUntil; }
  isSlowed(now) { return now < this.status.slowUntil; }
  isSuppressed(now) { return now < this.status.suppressUntil; }
  ability(slot) { return this.abilities[slot]; }

  resetRoundLoadout({ lost = false, mode = {} } = {}) {
    if (lost && mode.economyEnabled !== false) {
      // Died last round: primary is gone, armor is gone, Classic is free.
      this.owned.primary = null; this.owned.secondary = 'classic';
    }
    this.inv.primary = this.owned.primary; this.inv.secondary = this.owned.secondary || 'classic'; this.inv.melee = 'knife';
    this.ammo.primary = this.inv.primary ? { mag: WEAPONS[this.inv.primary].mag, reserve: WEAPONS[this.inv.primary].reserve } : { mag: 0, reserve: 0 };
    this.ammo.secondary = { mag: WEAPONS[this.inv.secondary].mag, reserve: WEAPONS[this.inv.secondary].reserve };
    this.ammo.melee = { mag: 0, reserve: 0 };
    this.slot = this.inv.primary ? 'primary' : 'secondary'; this.weaponId = this.inv[this.slot];
    this.armor = 0; this.shieldType = null;
    this.gun = new Gun(this); this.hasSpike = false; this.spikeProgress = 0; this.defuseProgress = 0; this.defuseHalf = false; this.planting = false; this.defusing = false;
    this.alive = true; this.health = 100; this.vy = 0; this.vx = 0; this.vz = 0; this.onGround = true;
    this.status = { blindUntil: 0, nearSightUntil: 0, stimUntil: 0, stunUntil: 0, slowUntil: 0, suppressUntil: 0 }; this.blindAmount = 0; this.nearSightAmount = 0;
    this.rooted = false; this.recentDamagers.clear(); this.recentUtility.clear(); this.roundKills = 0; this.roundDamage = 0; this.eKills = 0;
    this.decel = { active: false, t: 0, A: 0, dx: 0, dz: 0 }; this.inputVel = { x: 0, z: 0 };
  }
}

export function makeAbilities(actor, { free = false, multiplier = 1, mode = {} } = {}) {
  for (const s of SLOTS) {
    const ab = actor.abilities[s], d = ab.def;
    if (s === 'X') { ab.charges = 0; continue; } // ultimate is earned with points
    if (mode.abilityRules === 'all_charges' || free) ab.charges = d.maxCharges;
    else if (d.kind === 'signature') {
      // Signature: one free charge each round, unused charges carry over, never stack a new one on top.
      if (d.smokesPerRound) ab.charges = d.maxCharges; // map-smoke signature refreshes its full round allotment (up to 3)
      else ab.charges = Math.min(d.maxCharges, ab.charges === 0 ? 1 : ab.charges);
    } else {
      ab.charges = Math.min(d.maxCharges, ab.charges); // bought basics carry over
    }
    ab.cooldownUntil = 0;
  }
}

export function giveLoadout(actor, weaponId, shieldType = null, mode = {}) {
  const w = WEAPONS[weaponId]; if (!w) return;
  if (w.category === 'Sidearm') {
    actor.inv.secondary = weaponId; actor.owned.secondary = weaponId;
    actor.ammo.secondary = { mag: w.mag, reserve: w.reserve };
    if (!actor.inv.primary) { actor.slot = 'secondary'; actor.weaponId = weaponId; actor.gun.equipRemaining = w.equipTime; }
  } else {
    actor.inv.primary = weaponId; actor.owned.primary = weaponId;
    actor.ammo.primary = { mag: w.mag, reserve: w.reserve };
    actor.slot = 'primary'; actor.weaponId = weaponId; actor.gun.equipRemaining = w.equipTime;
  }
  if (shieldType && !mode.noShields) {
    actor.shieldType = shieldType; actor.armor = { light: 25, regen: 25, heavy: 50 }[shieldType] || 0;
  }
}

export function currentAmmo(actor) { return actor.ammo[actor.slot] || actor.ammo.secondary; }

/** Active weapon definition considering the Blade Storm ultimate override. */
export function activeWeapon(actor) {
  if (actor.gun.bladeStorm && actor.gun.bladeStorm.count > 0) return BLADE_WEAPON;
  return actor.weapon;
}

export const BLADE_WEAPON = {
  name: 'Blade Storm', category: 'Ability', fireRate: 2.8, mag: 1, reserve: 0, auto: false, reloadTime: 0,
  pellets: 1, wallPen: 'High', speed: 6.73, adsZoom: 1, adsTime: 0.1, equipTime: 0.1,
  baseSpread: 0, moveSpread: 0, airSpread: 0.2, bloom: 0, maxSpread: 0.2, recoveryDelay: 0.3, spreadRecovery: 9,
  recoil: { vKick: 0, hKick: 0, recoveryDelay: 0.2, recoveryRate: 10, protectedBullets: 10, flipChance: 0 },
  damages: { head: 150, body: 150, legs: 150 }, isBlade: true
};

export function weaponForCategory(category) {
  const order = category === 'Sidearm' ? ['classic', 'shorty', 'frenzy', 'ghost', 'sheriff']
    : category === 'SMG' ? ['stinger', 'spectre'] : category === 'Shotgun' ? ['bucky', 'judge']
      : category === 'Rifle' ? ['bulldog', 'guardian', 'phantom', 'vandal', 'warden'] : category === 'Sniper' ? ['marshal', 'operator'] : [];
  return order;
}
