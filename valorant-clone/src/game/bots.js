import DIFFICULTY from '../data/bot_difficulty.json' with { type: 'json' };
import { WEAPONS, AGENT_BY_ID, AGENT_LIST, activeWeapon } from './actors.js';
import { MOVE, approachAngle, wrapAngle, yawPitchToForward, NET } from './movement.js';
import { switchSlot, startReload, dropOrPickup } from './combat.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rnd = (rng, a, b) => a + (b - a) * rng();

/** Six hard anchor tiers plus optional continuous interpolation (custom bot_skill in [0,1]). */
export function getProfile(tierId, skill = null) {
  const tiers = DIFFICULTY.tiers, base = tiers[clamp(tierId ?? DIFFICULTY.defaultTier, 0, tiers.length - 1)];
  if (skill === null || skill === undefined) return { ...base, interpolated: false };
  const s = clamp(skill, 0, 1) * (tiers.length - 1), lo = Math.floor(s), hi = Math.min(tiers.length - 1, lo + 1), t = s - lo;
  const A = tiers[lo], B = tiers[hi], out = { ...A, interpolated: true, skill: clamp(skill, 0, 1), name: 'Custom', label: 'Skill ' + Math.round(clamp(skill, 0, 1) * 100), key: 'custom-' + tierId };
  for (const key of Object.keys(A)) {
    if (Array.isArray(A[key]) && A[key].every(v => typeof v === 'number')) out[key] = A[key].map((v, i) => v + (B[key][i] - v) * t);
    else if (typeof A[key] === 'number') out[key] = A[key] + (B[key] - A[key]) * t;
  }
  return out;
}

export class BotController {
  constructor(game, actor, profile, opts = {}) {
    this.game = game; this.a = actor; this.profile = profile;
    this.index = opts.index ?? 0; this.side = opts.side || 'balanced';
    this.state = 'IDLE'; this.stateSince = game.time; this.nextThink = game.time + Math.random() * 0.2;
    this.path = []; this.pathIdx = 0; this.pathGoal = null; this.pathAt = 0; this.pathStart = 0;
    this.goal = null; this.targetSite = null; this.holdPoint = null; this.lane = null; this.siteOrder = [];
    this.targetEnemy = null; this.targetVisible = false; this.lastSeenAt = -99; this.lastSeenPos = null; this.acquiredAt = 0; this.reactAt = 0;
    this.errYaw = 0; this.errPitch = 0; this.aimHead = false; this.noiseSeed = Math.random() * 10;
    this.cycleEnd = 0; this.nextBurstAt = 0; this.fireToggle = false; this.peekAt = 0; this.peekUntil = 0; this.peekDx = 0; this.peekDz = 0; this.peekMode = null;
    this.strafeDir = this.index % 2 ? 1 : -1; this.strafeSwitchAt = 0; this.retreatUntil = 0; this.retreatGoal = null; this.investigate = null;
    this.lastX = actor.x; this.lastZ = actor.z; this.lastMoveCheck = 0; this.stuckCount = 0; this.castCooldown = 0;
    this.plantStartAt = 0; this.defuseFakeAt = 0; this.bought = false; this.holdYaw = actor.yaw; this.defuser = false;
    this.patrolSeed = Math.random();
  }

  resetForRound() {
    const g = this.game, a = this.a, now = g.time;
    this.state = 'IDLE'; this.stateSince = now; this.nextThink = now + 0.05 + Math.random() * 0.15;
    this.path = []; this.pathIdx = 0; this.pathGoal = null; this.pathAt = 0; this.goal = null; this.holdPoint = null;
    this.targetEnemy = null; this.targetVisible = false; this.lastSeenAt = -99; this.lastSeenPos = null; this.reactAt = 0; this.cycleEnd = 0; this.nextBurstAt = 0;
    this.peekAt = now + 1.2 + Math.random() * 2.5; this.peekUntil = 0; this.retreatUntil = 0; this.retreatGoal = null; this.investigate = null;
    this.lastX = a.x; this.lastZ = a.z; this.lastMoveCheck = now; this.stuckCount = 0; this.castCooldown = 0; this.defuseFakeAt = 0; this.defuser = false;
    const map = g.world.map, mode = g.mode;
    const sites = map.sites;
    // assign a target site / lane with role coverage
    if (mode.spikeEnabled) {
      if (a.team === 'attack') {
        const lanes = map.lanes;
        const pool = a.hasSpike ? lanes.filter(l => l.site === (this.siteOrder[0] || lanes[0].site)) : lanes;
        const lane = (a.hasSpike ? pool[0] : lanes[(this.index + (a.agent.role === 'Controller' ? 0 : 1)) % lanes.length]);
        this.lane = lane; this.targetSite = sites.find(s => s.id === lane.site) || sites[0];
        const ap = map.attackPoints[this.targetSite.id] || [this.targetSite.x, this.targetSite.z];
        this.holdPoint = { x: ap[0], z: ap[1] };
      } else {
        // Defenders spread across sites; the first two hold the selected sites, the rest float.
        this.targetSite = sites[this.index % sites.length];
        const hp = map.holdPoints[this.targetSite.id] || [{ x: this.targetSite.x, z: this.targetSite.z }];
        this.holdPoint = hp[(this.index + 1) % hp.length];
        this.state = 'HOLD_ANGLE';
      }
    }
  }

  // ---------------------------------------------------------------- senses
  canSee(enemy) {
    const a = this.a, g = this.game, now = g.time;
    if (!enemy.alive) return false;
    if (a.isBlind(now)) return false;
    const d = Math.hypot(enemy.x - a.x, enemy.z - a.z);
    const maxView = a.isNearSighted(now) ? 6 : 80;
    if (d > maxView) return false;
    const eye = a.eyeY;
    // three LOS probes: head, chest, feet-ish (catches partial cover peeks)
    for (const yy of [enemy.eyeY, enemy.y + 1.05 - enemy.crouchT * 0.4, enemy.y + 0.55]) {
      if (g.world.losClear(a.x, eye, a.z, enemy.x, yy, enemy.z)) return true;
    }
    return false;
  }

  hear(sound) {
    const a = this.a, g = this.game, now = g.time;
    if (!a.alive || !sound.pos) return;
    if (sound.actorId === a.id) return;
    if (!a.ffa && sound.team === a.team) return;
    const d = Math.hypot(sound.pos.x - a.x, sound.pos.z - a.z);
    const radius = (sound.radius || 20) * (this.profile.hearingMul || 1);
    if (d > radius) return;
    const err = Math.min(2.5, d * 0.08);
    const ex = sound.pos.x + (g.rng() * 2 - 1) * err, ez = sound.pos.z + (g.rng() * 2 - 1) * err;
    if (sound.type === 'gunshot' || sound.type === 'ability' || sound.type === 'reload' || sound.type === 'land') {
      if (!this.targetVisible) this.investigate = { x: ex, z: ez, until: now + (sound.type === 'ability' ? 2.5 : 3.5), yaw: Math.atan2(-(ex - a.x), -(ez - a.z)) };
      if (this.profile.comms !== 'none') g.notifyTeam(a.team, { type: 'sound', x: ex, z: ez, actorId: sound.actorId, t: now, strength: sound.type === 'gunshot' ? 0.8 : 0.4 });
    } else if (sound.type === 'footstep') {
      if (!this.targetVisible && !this.investigate) this.investigate = { x: ex, z: ez, until: now + 1.8, yaw: Math.atan2(-(ex - a.x), -(ez - a.z)) };
    }
  }

  // ---------------------------------------------------------------- per-tick update
  update(dt) {
    const g = this.game, a = this.a, now = g.time, inp = a.input;
    inp.wishX = 0; inp.wishZ = 0; inp.fire = false; inp.spikeHold = false; inp.ads = false; inp.walk = false; inp.jump = false; inp.crouch = false;
    if (!a.alive) { inp.wishX = 0; inp.spikeHold = false; return; }
    if (now < a.status.stunUntil) return;

    if (now >= this.nextThink) { this.think(); this.nextThink = now + this.profile.decisionMs / 1000 + Math.random() * 0.05; }

    const mode = g.mode;
    // pick up dropped Spike or weapons when close (attackers / anyone)
    if (a.team === 'attack' && mode.spikeEnabled && !g.spike.planted) {
      if (!a.hasSpike) for (const p of g.pickups) if (p.weaponId === 'spike' && Math.hypot(p.x - a.x, p.z - a.z) < 1.4) { dropOrPickup(g, a); break; }
    }
    // no guns? buy-less fallback none; reload when empty
    const wp = activeWeapon(a);
    if (!wp.melee && !wp.isBlade && a.gun.equipRemaining <= 0 && !a.gun.reloading) {
      const am = a.ammo[a.slot];
      if (am && am.mag <= 0 && am.reserve > 0) startReload(g, a);
    }
    // weapon slot preference for range
    if (a.slot !== 'primary' && a.inv.primary && !a.gun.reloading && a.gun.equipRemaining <= 0 && Math.hypot(a.x - (this.targetEnemy?.x ?? a.x), a.z - (this.targetEnemy?.z ?? a.z)) < 40) {
      // switch at round start / after pickup
      if (this.targetEnemy || a.slot === 'melee') switchSlot(g, a, 'primary');
    }

    // ---- objective interaction (plant / defuse) takes priority over combat
    let holdingSpike = false;
    if (mode.spikeEnabled) holdingSpike = this.updateObjective(now, inp);

    // rotate / peek / movement when not actively holding an angle
    if (!holdingSpike && now >= this.reactAt - 0.02) this.updateAimAndFire(dt, now, inp);
    else { a.gun.trigger = false; }

    if (!holdingSpike) this.updateMovement(now, inp);
    inp.crouch = this.state === 'HOLD_ANGLE' && this.profile.jigglePeekProb > 0.6 && Math.sin(now * 0.7 + this.noiseSeed) > 0.86 && this.targetVisible === false;

    // ADS for bots at mid range with automatic weapons
    if (this.targetVisible && this.targetEnemy && ['vandal', 'phantom', 'bulldog', 'spectre', 'stinger', 'guardian', 'warden'].includes(a.weaponId)) {
      const d = Math.hypot(this.targetEnemy.x - a.x, this.targetEnemy.z - a.z); inp.ads = d > 11 && this.profile.id >= 1;
    }
  }

  // ---------------------------------------------------------------- think: perception + goals + utility
  think() {
    const g = this.game, a = this.a, now = g.time, mode = g.mode;
    // 1. perception
    let best = null, bestD = Infinity, visCount = 0;
    const blind = a.isBlind(now);
    if (!blind) {
      for (const e of g.actors) {
        if (!e.alive || e === a) continue; if (!a.ffa && !e.ffa && e.team === a.team) continue;
        if (this.canSee(e)) {
          visCount++;
          const d = Math.hypot(e.x - a.x, e.z - a.z) * (e === this.targetEnemy ? 0.7 : 1);
          if (this.targetEnemy === e) { best = e; bestD = d; }
          else if (d < bestD) { if (this.targetEnemy && this.canSee(this.targetEnemy) && !best) { best = this.targetEnemy; bestD = Math.hypot(e.x - a.x, e.z - a.z); } else { best = e; bestD = d; } }
        }
      }
    }
    if (best) {
      if (best !== this.targetEnemy || now - this.lastSeenAt > 1.0 || !this.targetVisible) {
        const prevVisible = this.targetVisible;
        this.targetEnemy = best; this.acquiredAt = now;
        const rt = rnd(g.rng, this.profile.reactionMs[0], this.profile.reactionMs[1]) / 1000;
        this.reactAt = Math.max(this.reactAt, now + rt + (best.isPlayer ? NET.INFO_DELAY : 0.02));
        if (!prevVisible || best !== this.lastEnemySeen) {
          const errMax = this.profile.aimErrorDeg[1] * DEG, errMin = this.profile.aimErrorDeg[0] * DEG;
          const mag = rnd(g.rng, errMin, errMax), ang = g.rng() * Math.PI * 2;
          this.errYaw = Math.cos(ang) * mag; this.errPitch = Math.sin(ang) * mag * 0.6;
          this.aimHead = g.rng() < rnd(g.rng, this.profile.headshotProb[0], this.profile.headshotProb[1]);
          this.cycleEnd = 0; this.nextBurstAt = now + rt;
        }
        this.lastEnemySeen = best;
        a.telemetry.visibleFrames++; best.telemetry.visibleFrames++;
      }
      this.targetVisible = true; this.lastSeenAt = now; this.lastSeenPos = { x: best.x, z: best.z };
      this.markVisible(best);
      if (!this.targetVisibleEver || this.lastVisibleCheck !== true) { a.telemetry.peeks++; }
      this.lastVisibleCheck = true;
      if (this.profile.comms !== 'none') g.notifyTeam(a.team, { type: 'sound', x: best.x, z: best.z, actorId: best.id, t: now, strength: 1 });
    } else {
      this.targetVisible = false; this.lastVisibleCheck = false;
      if (this.targetEnemy && (!this.targetEnemy.alive || now - this.lastSeenAt > 1.6)) this.targetEnemy = null;
    }

    // 2. team blackboard / investigate
    const info = g.teamInfo[a.team];
    if (info) {
      const rev = info.revealed.get(a.id);
      if (rev && now < rev.until) { const t = g.actorById(rev.by); if (t && t.alive && (!a.ffa && t.team !== a.team)) { this.investigate = { x: t.x, z: t.z, until: now + 1.2, yaw: Math.atan2(-(t.x - a.x), -(t.z - a.z)) }; } }
    }
    if (!this.targetVisible && !this.investigate && this.profile.comms !== 'none' && info?.lastKnown) {
      let lk = null, lkt = -99;
      for (const [id, v] of info.lastKnown) { if (now - v.t < 4 && v.t > lkt) { const t = g.actorById(id); if (t && t.alive) { lk = v; lkt = v.t; } } }
      if (lk) this.investigate = { x: lk.x, z: lk.z, until: now + 2.0, yaw: Math.atan2(-(lk.x - a.x), -(lk.z - a.z)) };
    }
    if (this.investigate && now > this.investigate.until) this.investigate = null;

    // 3. goal selection
    this.pickGoal(now);

    // 4. utility usage
    if (now >= this.castCooldown && now >= this.reactAt - 0.05) this.tryAbilities(now);
  }

  markVisible(enemy) {
    const g = this.game, a = this.a, now = g.time;
    enemy.visibleToPlayer = a.isPlayer ? true : enemy.visibleToPlayer; // enemies visible to player are computed separately
    if (!enemy.teamKnownTo) enemy.teamKnownTo = new Set();
    if (a.isPlayer) { enemy.lastSpottedByPlayerAt = now; return; }
    // Bots share intel with the human through the team blackboard.
    if (this.profile.comms !== 'none' && !a.ffa) {
      const info = g.teamInfo[a.team]; if (info && enemy.team !== a.team) {
        info.lastKnown.set(enemy.id, { x: enemy.x, z: enemy.z, t: now, actorId: enemy.id, seen: true });
        if (enemy.isPlayer) g.playerSpottedUntil = Math.max(g.playerSpottedUntil || 0, now + 1.4);
      }
    }
    if (a.isPlayer) enemy.lastSpottedByPlayerAt = now;
  }

  pickGoal(now) {
    const g = this.game, a = this.a, map = g.world.map, mode = g.mode, sp = g.spike;
    if (a.ffa || mode.id === 'deathmatch' || mode.id === 'tdm' || mode.id === 'escalation') {
      // deathmatch-style: chase the nearest known/visible enemy or roam the map
      if (this.targetEnemy?.alive) { this.goal = { x: this.targetEnemy.x, z: this.targetEnemy.z }; this.state = 'ENGAGE'; return; }
      if (this.investigate) { this.goal = { x: this.investigate.x, z: this.investigate.z }; return; }
      // bots in respawn modes push toward the enemy half / centre
      if (!this.goal || now > (this.roamUntil || 0) || Math.hypot(this.goal.x - a.x, this.goal.z - a.z) < 2) {
        this.roamUntil = now + 5 + g.rng() * 3;
        const sites = map.sites; const s = sites[(this.index + Math.floor(now / 9)) % sites.length];
        this.goal = { x: s.x + (g.rng() * 2 - 1) * 5, z: s.z + (g.rng() * 2 - 1) * 5 };
      }
      if (a.team !== 'attack' && !a.ffa && a.team !== 'ffa') { /* TDM: enemies are the other team; goal stays map centre/sites */ }
      return;
    }
    if (!mode.spikeEnabled) { this.goal = this.holdPoint || { x: 0, z: 0 }; return; }
    if (a.team === 'attack') {
      if (sp.planted) {
        // post-plant: hold a point near the Spike
        const hp = map.holdPoints[sp.siteId] || map.holdPoints[this.targetSite?.id] || [{ x: sp.x, z: sp.z }];
        this.holdPoint = hp[this.index % hp.length];
        this.goal = this.holdPoint; this.state = 'POST_PLANT';
      } else if (!a.hasSpike && sp.dropped) {
        // someone must pick up the dropped Spike
        const alive = g.actors.filter(x => x.alive && x.team === 'attack').sort((p, q) => Math.hypot(p.x - sp.x, p.z - sp.z) - Math.hypot(q.x - sp.x, q.z - sp.z));
        if (alive[0] === a) { this.goal = { x: sp.x, z: sp.z }; this.state = 'PICKUP_SPIKE'; }
        else this.goal = this.targetSite ? { x: this.targetSite.x, z: this.targetSite.z } : null;
      } else {
        const s = this.targetSite; const hp = map.holdPoints[s.id] || [{ x: s.x, z: s.z }];
        const support = !a.hasSpike && this.index % 2 === 1;
        if (a.hasSpike) { this.goal = { x: s.x, z: s.z }; this.state = 'PLANT_PUSH'; }
        else { this.goal = support ? hp[(this.index + 1) % hp.length] : { x: s.x + (this.index % 2 ? 2.5 : -2.5), z: s.z + 1.5 }; this.state = 'PUSH'; }
      }
      return;
    }
    // defenders
    if (sp.planted) {
      const alive = g.actors.filter(x => x.alive && x.team === 'defense');
      const dists = alive.map(x => ({ x, d: Math.hypot(x.x - sp.x, x.z - sp.z) })).sort((p, q) => p.d - q.d);
      const rank = dists.findIndex(o => o.x === a);
      this.defuser = rank === 0 || (rank === 1 && dists[0]?.d > 9);
      if (this.defuser) { this.goal = { x: sp.x, z: sp.z }; this.state = 'DEFUSE'; }
      else {
        const base = dists[0]?.x || a; const ang = (this.index % 4) * 1.57 + 0.8;
        this.goal = { x: clamp(sp.x + Math.cos(ang) * 5.5, map.bounds.x1 + 1, map.bounds.x2 - 1), z: clamp(sp.z + Math.sin(ang) * 5.5, map.bounds.z1 + 1, map.bounds.z2 - 1) };
        this.state = 'RETAKE';
      }
      return;
    }
    this.defuser = false;
    // hold the assigned site; rotate if squad intel shows enemies on another site
    let s = this.targetSite;
    if (this.investigate && this.profile.id >= 2) {
      // Elite+ defenders rotate toward confirmed enemy activity.
      const nearSite = map.sites.find(x => Math.hypot(x.x - this.investigate.x, x.z - this.investigate.z) < 16);
      if (nearSite && nearSite.id !== s?.id) {
        this.targetSite = nearSite; s = nearSite;
        const hp = map.holdPoints[s.id] || [{ x: s.x, z: s.z }]; this.holdPoint = hp[this.index % hp.length];
      }
    }
    if (!s) s = map.sites[this.index % map.sites.length];
    if (!this.holdPoint) { const hp = map.holdPoints[s.id] || [{ x: s.x, z: s.z }]; this.holdPoint = hp[this.index % hp.length]; }
    this.goal = this.holdPoint; this.state = this.targetVisible ? 'HOLD_ANGLE' : 'HOLD_ANGLE';
    if (this.targetVisible) this.goal = { x: a.x, z: a.z }; // stand ground while fighting
    if (this.investigate && this.profile.id >= 1) { this.state = 'ROTATE'; this.goal = { x: this.investigate.x, z: this.investigate.z }; }
  }

  // ---------------------------------------------------------------- plant / defuse / pickup
  updateObjective(now, inp) {
    const g = this.game, a = this.a, sp = g.spike, map = g.world.map;
    if (a.team === 'attack') {
      if (sp.planted || !a.hasSpike) return false;
      const site = g.world.siteAt(a.x, a.z);
      if (!site) return false;
      // keep planting once started; start when the site is clear, time is short, or enemies are not looking
      if (a.spikeProgress > 0) { inp.spikeHold = true; return true; }
      const enemyClose = this.targetVisible && this.targetEnemy && Math.hypot(this.targetEnemy.x - a.x, this.targetEnemy.z - a.z) < 9;
      const remaining = g.roundTimeLeft ?? 99;
      if ((!this.targetVisible || remaining < 22 || !enemyClose) && now >= this.reactAt - 0.02) {
        inp.spikeHold = true; if (a.spikeProgress === 0) this.plantStartAt = now; return true;
      }
      return false;
    }
    if (a.team === 'defense' && sp.planted) {
      const d = Math.hypot(a.x - sp.x, a.z - sp.z);
      if (d > 1.8) return false;
      if (now < this.defuseFakeAt) return false;
      const rem = g.spikeTimeLeft ?? 0;
      // A bot that already started defusing keeps holding unless it is fake-cancelling after a half defuse.
      if (a.defusing || a.defuseProgress > 0) {
        const canFake = (this.profile.defuseRule === 'fake') && a.defuseHalf && this.targetVisible && rem > 8.5 && now > this.defuseFakeAt + 1.2 && g.rng() < 0.004;
        if (canFake) { this.defuseFakeAt = now + 0.45; return false; } // half-defuse persists at 3.5 s and resumes
        inp.spikeHold = true; return true;
      }
      let allowed = false;
      const enemyVis = this.targetVisible && this.targetEnemy && Math.hypot(this.targetEnemy.x - a.x, this.targetEnemy.z - a.z) < 22;
      if (this.profile.defuseRule === 'clear20m') allowed = !(this.targetVisible && this.targetEnemy && Math.hypot(this.targetEnemy.x - a.x, this.targetEnemy.z - a.z) < 20) || rem < 7.2;
      else if (this.profile.defuseRule === 'backup') { const mate = g.actors.some(x => x.alive && x !== a && x.team === a.team && Math.hypot(x.x - a.x, x.z - a.z) < 14); allowed = (!enemyVis && mate) || rem < 7.2; }
      else allowed = !enemyVis || rem < 7.4;
      if (this.defuser || (g.actors.filter(x => x.alive && x.team === 'defense').sort((p, q) => Math.hypot(p.x - sp.x, p.z - sp.z) - Math.hypot(q.x - sp.x, q.z - sp.z))[0] === a)) {
        if (allowed) { inp.spikeHold = true; return true; }
      }
      return false;
    }
    return false;
  }

  // ---------------------------------------------------------------- aiming & firing
  updateAimAndFire(dt, now, inp) {
    const g = this.game, a = this.a, prof = this.profile, t = this.targetEnemy;
    // rotate toward investigate point when idle
    if (!t || !t.alive) {
      if (this.investigate) a.yaw = approachAngle(a.yaw, this.investigate.yaw, 5 * dt);
      else if (a.team === 'defense' && this.holdPoint) { const look = { x: this.targetSite.x, z: this.targetSite.z }; a.yaw = approachAngle(a.yaw, Math.atan2(-(look.x - a.x), -(look.z - a.z)), 4 * dt); }
      if (Math.abs(a.pitch) > 0.02) a.pitch = approachAngle(a.pitch, 0, 3 * dt);
      return;
    }
    const blind = a.isBlind(now);
    if (blind) return;
    const targetY = this.aimHead ? (t.y + MOVE.standEye - 0.06 - t.crouchT * (MOVE.standEye - MOVE.crouchEye)) : (t.y + 1.08 - t.crouchT * 0.42);
    const dx = t.x - a.x, dz = t.z - a.z, hd = Math.hypot(dx, dz), dy = targetY - a.eyeY;
    const wantYaw = Math.atan2(-dx, -dz), wantPitch = Math.atan2(dy, hd);
    // aim error decays over time (aim smoothing) + small tracking jitter
    const decay = 1.2 + prof.aimSmooth * 8.5;
    this.errYaw *= Math.exp(-decay * dt); this.errPitch *= Math.exp(-decay * dt);
    const jitter = prof.aimErrorDeg[0] * DEG * 0.5;
    const jY = Math.sin(now * 7.3 + this.noiseSeed) * jitter, jP = Math.cos(now * 5.1 + this.noiseSeed * 1.7) * jitter;
    // recoil compensation: higher tiers pull down against their own spray
    const comp = clamp(0.25 + prof.aimSmooth * 0.85, 0, 1);
    const desYaw = wantYaw + this.errYaw + jY - a.gun.recoilYaw * comp;
    const desPitch = clamp(wantPitch + this.errPitch + jP - a.gun.recoilPitch * comp, -1.3, 1.3);
    const turn = (3.2 + prof.aimSmooth * 11.5) * dt;
    a.yaw = approachAngle(a.yaw, desYaw, turn); a.pitch = approachAngle(a.pitch, desPitch, turn);
    // fire when the muzzle direction is on target after the reaction delay
    const f = yawPitchToForward(a.yaw + a.gun.recoilYaw, a.pitch + a.gun.recoilPitch, { x: 0, y: 0, z: 0 });
    const tx = t.x - a.x, ty = targetY - a.eyeY, tz = t.z - a.z, tl = Math.hypot(tx, ty, tz) || 1;
    const dot = (f.x * tx + f.y * ty + f.z * tz) / tl; const errDeg = Math.acos(clamp(dot, -1, 1)) / DEG;
    const tol = Math.max(5.8 - prof.aimSmooth * 4.6, 0.9) + (hd < 6 ? 4 : 0);
    if (now < this.reactAt) return;
    if (a.gun.reloading || a.gun.equipRemaining > 0) return;
    if (a.isSuppressed(now)) return;
    const w = activeWeapon(a);
    if (t.spawnProtectUntil > now) return;
    if (hd > 55) return;
    const canFire = errDeg <= tol;
    // bursts
    if (now >= this.nextBurstAt && now >= this.cycleEnd) {
      const b = prof.burst || [3, 5];
      const count = Math.round(rnd(g.rng, b[0], b[1]));
      const rate = w.fireRate || 6;
      this.cycleEnd = now + Math.max(0.16, count / rate * (w.auto ? 1 : 1.35));
      this.nextBurstAt = this.cycleEnd + 0.18 + g.rng() * (0.35 - prof.aimSmooth * 0.15);
    }
    const inBurst = now < this.cycleEnd;
    if (!canFire || !inBurst) return;
    if (w.auto) { inp.fire = true; }
    else {
      // non-automatic weapons: pulse the trigger so the edge is registered every shot
      this.fireToggle = !this.fireToggle; inp.fire = this.fireToggle;
    }
  }

  // ---------------------------------------------------------------- navigation & combat movement
  updateMovement(now, inp) {
    const g = this.game, a = this.a, prof = this.profile, t = this.targetEnemy, sp = g.spike;
    // 1. Retreat when hurt
    if (t && t.alive && this.targetVisible && prof.retreatHp > 0 && a.health <= prof.retreatHp && now < this.retreatUntil + 0.01 && !a.planting && !a.defusing) { this._moveTo(this.retreatGoal, inp, now); return; }
    if (t && t.alive && this.targetVisible && prof.retreatHp > 0 && a.health <= prof.retreatHp && now >= this.retreatUntil && a.lastHurtAt > now - 0.8 && !a.planting && !a.defusing) {
      const dx = a.x - t.x, dz = a.z - t.z, l = Math.hypot(dx, dz) || 1;
      const rx = clamp(a.x + dx / l * 7, g.world.map.bounds.x1 + 2, g.world.map.bounds.x2 - 2), rz = clamp(a.z + dz / l * 7, g.world.map.bounds.z1 + 2, g.world.map.bounds.z2 - 2);
      if (g.world.walkableAt(rx, rz)) { this.retreatGoal = { x: rx, z: rz }; this.retreatUntil = now + 2.2; this.state = 'RETREAT'; }
      else this.retreatUntil = now + 0.5;
    }
    if (now < this.retreatUntil && this.retreatGoal) { this._moveTo(this.retreatGoal, inp, now); return; }

    // 2. Peeking from a hold angle (jiggle / shoulder peek with 0.2-0.3 s exposure)
    if (!t && this.state === 'HOLD_ANGLE' && this.holdPoint && Math.hypot(a.x - this.holdPoint.x, a.z - this.holdPoint.z) < 1.4 && prof.jigglePeekProb > 0) {
      if (this.peekUntil === 0 && now >= this.peekAt) {
        const shoulder = prof.shoulderPeekProb > 0 && g.rng() < prof.shoulderPeekProb * 0.5;
        const dur = shoulder ? 0.1 : rnd(g.rng, prof.jiggleExposure[0] || 0.2, prof.jiggleExposure[1] || 0.3);
        this.peekMode = shoulder ? 'shoulder' : 'jiggle'; this.peekUntil = now + dur; this.peekAt = this.peekUntil + 0.8 + g.rng() * 1.8;
        // step toward the site / enemy side and back
        const tx = this.targetSite ? this.targetSite.x : this.holdPoint.x, tz = this.targetSite ? this.targetSite.z : this.holdPoint.z;
        const dx = tx - a.x, dz = tz - a.z, l = Math.hypot(dx, dz) || 1; this.peekDx = dx / l; this.peekDz = dz / l;
        a.telemetry.peeks++;
      }
      if (this.peekUntil > 0) {
        if (now < this.peekUntil) { inp.wishX = this.peekDx * 0.9; inp.wishZ = this.peekDz * 0.9; }
        else { const bx = this.holdPoint.x - a.x, bz = this.holdPoint.z - a.z, bl = Math.hypot(bx, bz); if (bl > 0.25) { inp.wishX = bx / bl; inp.wishZ = bz / bl; } else this.peekUntil = 0; }
      }
      return;
    }

    // 3. Combat movement: strafe / stop-to-shoot
    if (t && t.alive && this.targetVisible) {
      const dx = t.x - a.x, dz = t.z - a.z, dist = Math.hypot(dx, dz) || 1;
      if (now < this.cycleEnd) {
        // while shooting: high tiers counter-strafe to a stop; low tiers keep moving (less accurate)
        if (prof.counterStrafe) return;
        if (prof.strafeProb <= 0) return;
      }
      if (prof.strafeProb > 0 && dist < 24) {
        if (now >= this.strafeSwitchAt) { this.strafeDir = g.rng() < 0.5 ? 1 : -1; this.strafeSwitchAt = now + 0.35 + g.rng() * 0.5; }
        // strafe around the target; also close distance when far
        const px = -dz / dist * this.strafeDir, pz = dx / dist * this.strafeDir;
        let mx = px, mz = pz;
        if (dist > 15) { mx += dx / dist * 0.7; mz += dz / dist * 0.7; }
        if (dist < 4.5) { mx -= dx / dist * 0.5; mz -= dz / dist * 0.5; }
        const l = Math.hypot(mx, mz) || 1;
        if (g.world.walkableAt(a.x + mx / l * 0.9, a.z + mz / l * 0.9)) { inp.wishX = mx / l; inp.wishZ = mz / l; inp.walk = g.rng() < prof.silentWalkProb && false; return; }
      }
      if (this.goal && dist > 22) { this._moveTo(this.goal, inp, now); return; }
      return;
    }

    // 4. Objective / path navigation
    if (a.team === 'attack' && !g.spike.planted && a.hasSpike) {
      const site = g.world.siteAt(a.x, a.z);
      if (site && (this.targetSite?.id === site.id || true)) return; // plant logic holds position in updateObjective
      const s = this.targetSite || g.world.map.sites[0];
      this._moveTo({ x: s.x, z: s.z }, inp, now); return;
    }
    if (a.team === 'defense' && g.spike.planted && this.defuser) {
      if (Math.hypot(a.x - sp.x, a.z - sp.z) < 1.6) return;
      this._moveTo({ x: sp.x, z: sp.z }, inp, now); return;
    }
    if (this.goal) this._moveTo(this.goal, inp, now);
  }

  _moveTo(goal, inp, now) {
    if (!goal) return;
    const g = this.game, a = this.a;
    if (!this.pathGoal || Math.hypot(goal.x - this.pathGoal.x, goal.z - this.pathGoal.z) > 1.5 || now > this.pathAt) this._repath(goal, now);
    if (!this.path || this.pathIdx >= this.path.length) return;
    // skip reached waypoints
    while (this.pathIdx < this.path.length - 1 && Math.hypot(this.path[this.pathIdx].x - a.x, this.path[this.pathIdx].z - a.z) < 0.75) this.pathIdx++;
    const node = this.path[this.pathIdx];
    let dx = node.x - a.x, dz = node.z - a.z; const d = Math.hypot(dx, dz);
    if (d < 0.35) return;
    dx /= d; dz /= d;
    // stuck detection
    if (now - this.lastMoveCheck > 1.0) {
      if (Math.hypot(a.x - this.lastX, a.z - this.lastZ) < 0.25) {
        this.stuckCount++; this.pathAt = 0; inp.jump = this.stuckCount % 2 === 1;
        if (this.stuckCount >= 3) { // offset the goal and repath
          this.stuckCount = 0; this.pathGoal = null;
        }
      } else this.stuckCount = 0;
      this.lastX = a.x; this.lastZ = a.z; this.lastMoveCheck = now;
    }
    inp.wishX = dx; inp.wishZ = dz;
    if (!this.targetVisible) a.yaw = approachAngle(a.yaw, Math.atan2(-dx, -dz), 6.5 * (this.game.fixedDt || 0.0078125));
  }

  _repath(goal, now) {
    const a = this.a;
    const jitterX = this.stuckCount >= 2 ? (this.patrolSeed - 0.5) * 3 : 0;
    let path = this.game.world.findPath(a.x, a.z, goal.x + jitterX, goal.z);
    if (!path.length) path = this.game.world.findPath(a.x, a.z, a.x + (this.patrolSeed - 0.5) * 6, a.z + (this.index % 2 ? 3 : -3));
    this.path = path; this.pathIdx = 0; this.pathGoal = { x: goal.x, z: goal.z };
    this.pathAt = now + 1.4 + Math.random() * 0.8;
  }

  // ---------------------------------------------------------------- utility usage
  tryAbilities(now) {
    const g = this.game, a = this.a, prof = this.profile, t = this.targetEnemy, sp = g.spike, map = g.world.map;
    if (prof.utilityCastRate <= 0) return;
    const rate = prof.utilityCastRate;
    // spend points on the ultimate when it is available
    if (a.ultPoints >= a.ultMax && g.rng() < prof.ultUseProb) {
      const slotX = a.abilities.X.def;
      let target = null;
      if (slotX.id === 'orbital') {
        if (sp.planted) target = { x: sp.x, z: sp.z };
        else if (this.lastSeenPos) target = { x: this.lastSeenPos.x, z: this.lastSeenPos.z };
        else if (this.targetSite) target = { x: this.targetSite.x, z: this.targetSite.z };
      }
      const needVision = ['bladestorm', 'shockwave', 'nullcmd'].includes(slotX.id);
      if ((!needVision || (t && this.targetVisible)) && (target || !needVision) && g.rng() < 0.5) {
        if (needVision && t) this._face(t.x, t.y + 1.1, t.z, 1);
        const r = g.abilities.tryCast(a, 'X', target ? { target } : {});
        if (r.ok) { this.castCooldown = now + 0.8; return; }
      }
    }
    if (g.rng() > rate * 0.38) return;
    const cdef = a.abilities.C.def, qdef = a.abilities.Q.def, edef = a.abilities.E.def;
    const site = this.targetSite || map.sites[0];
    const agentId = a.agentId;
    const enemyPos = t && this.targetVisible ? { x: t.x, z: t.z } : (this.investigate ? { x: this.investigate.x, z: this.investigate.z } : (this.lastSeenPos || null));
    const canCast = (slot) => a.abilities[slot].charges > 0 || slot === 'X';
    const cast = (slot, opts = {}) => { const r = g.abilities.tryCast(a, slot, opts); if (r.ok) { this.castCooldown = now + 0.7; return true; } return false; };
    const face = (x, y, z) => this._face(x, y, z, 0.5);

    if (agentId === 'duelist') {
      if (canCast('X') && t && this.targetVisible && a.ultPoints >= a.ultMax && Math.hypot(t.x - a.x, t.z - a.z) < 22) { if (cast('X')) return; }
      if (canCast('C') && t && this.targetVisible && g.rng() < 0.4) { face(t.x, t.y + 1, t.z); if (cast('C')) return; }
      if (canCast('E') && t && this.targetVisible) { const d = Math.hypot(t.x - a.x, t.z - a.z); if (d > 6 && d < 16 && (a.health < 55 || g.rng() < 0.35)) { a.yaw = Math.atan2(-(t.x - a.x), -(t.z - a.z)); if (cast('E')) return; } }
      if (canCast('Q') && t && this.targetVisible && Math.hypot(t.x - a.x, t.z - a.z) < 12 && g.rng() < 0.25) { if (cast('Q')) return; }
    } else if (agentId === 'controller') {
      if (canCast('E') && this.targetSite && a.team === 'attack' && !sp.planted && g.rng() < 0.55) {
        const d = Math.hypot(site.x - a.x, site.z - a.z);
        if (d > 8 && d < edef.range) { const tx = site.x + (g.rng() * 2 - 1) * 3, tz = site.z + (g.rng() * 2 - 1) * 3; if (cast('E', { target: { x: tx, z: tz } })) return; }
      }
      if (canCast('E') && sp.planted && a.team === 'defense' && g.rng() < 0.35) { if (cast('E', { target: { x: sp.x, z: sp.z } })) return; }
      if (canCast('Q') && t && this.targetVisible && Math.hypot(t.x - a.x, t.z - a.z) < 20) { face(t.x, t.y + 1.2, t.z); if (cast('Q')) return; }
      if (canCast('C') && (a.spikeProgress > 0 || (t && this.targetVisible && Math.hypot(t.x - a.x, t.z - a.z) < 18))) { if (cast('C')) return; }
    } else if (agentId === 'initiator') {
      if (canCast('Q') && t && this.targetVisible) { const d = Math.hypot(t.x - a.x, t.z - a.z); if (d > 5 && d < 20) { const lead = { x: t.x + t.vx * 0.25, y: t.eyeY + 0.3, z: t.z + t.vz * 0.25 }; face(lead.x, lead.y, lead.z); if (cast('Q')) return; } }
      if (canCast('E') && g.rng() < 0.45) {
        const tx = enemyPos ? enemyPos.x : (site.x + (a.team === 'attack' ? 0 : (g.rng() * 2 - 1) * 4)), tz = enemyPos ? enemyPos.z : site.z;
        const d = Math.hypot(tx - a.x, tz - a.z);
        if ((enemyPos || a.team === 'defense' || this.state === 'PUSH') && d > 6 && d < 40) { face(tx, 1.3, tz); if (cast('E')) return; }
      }
      if (canCast('C') && enemyPos && g.rng() < 0.5) { const tx = sp.planted ? sp.x : enemyPos.x, tz = sp.planted ? sp.z : enemyPos.z; const d = Math.hypot(tx - a.x, tz - a.z); if (d > 5 && d < 26) { face(tx, 0.3, tz); if (cast('C')) return; } }
    } else if (agentId === 'sentinel') {
      if (canCast('Q') && ((a.team === 'defense' && !sp.planted && this.holdPoint && Math.hypot(a.x - this.holdPoint.x, a.z - this.holdPoint.z) < 2.5 && g.rng() < 0.3) || (t && this.targetVisible && Math.hypot(t.x - a.x, t.z - a.z) < 6))) { if (cast('Q', { target: { x: a.x, z: a.z + (a.team === 'attack' ? -1.8 : 1.8) } })) return; }
      if (canCast('C') && a.team === 'defense' && !sp.planted && g.rng() < 0.25) { face(site.x, 1.2, site.z); if (cast('C')) return; }
      if (canCast('E') && t && this.targetVisible && Math.hypot(t.x - a.x, t.z - a.z) < 14) { if (cast('E', { target: { x: (a.x + t.x) / 2, z: (a.z + t.z) / 2 } })) return; }
    }
  }

  _face(x, y, z, pitchScale = 1) {
    const a = this.a, dx = x - a.x, dz = z - a.z;
    a.yaw = Math.atan2(-dx, -dz);
    a.pitch = clamp(Math.atan2((y - a.eyeY) * pitchScale, Math.hypot(dx, dz) || 1), -1.2, 1.2);
  }

  // ---------------------------------------------------------------- economy
  botBuy() {
    const g = this.game, a = this.a, prof = this.profile, mode = g.mode;
    if (this.bought || !mode.economyEnabled || mode.freeLoadout || a.ffa) return;
    this.bought = true;
    if (mode.noShields) { /* Spike Rush: no shields, full loadout handled by round rules */ }
    const rng = g.rng;
    const team = g.actors.filter(x => x.team === a.team && !x.isPlayer);
    const avg = team.length ? team.reduce((s, x) => s + x.credits, 0) / team.length : a.credits;
    const style = prof.buyStyle;
    let plan = [];
    const hasPrimary = () => !!a.inv.primary;
    const buyGun = (id) => { if (g.buyWeapon(a, id, true)) return true; return false; };
    const buyShield = (type) => { if (mode.noShields) return false; return g.buyShield(a, type, true); };
    if (style === 'pistol') {
      // Recruit: pistol only, never force-buys. A free Classic and a Light Shield if affordable.
      if (!mode.noShields && a.credits >= 400) buyShield('light');
      this.boughtGun = true; return;
    }
    if (style === 'basic') {
      let wantsForce = rng() < prof.forceBuyProb && avg >= 1500;
      if (a.credits >= 3300 || (wantsForce && a.credits >= 2100)) {
        if (!hasPrimary()) buyGun(rng() < 0.5 ? 'vandal' : 'phantom');
        if (!mode.noShields) buyShield(a.credits >= 1000 ? 'heavy' : 'light');
      } else if (a.credits >= 1900 || wantsForce) {
        if (!hasPrimary()) buyGun(rng() < 0.5 ? 'spectre' : (rng() < 0.5 ? 'bulldog' : 'marshal'));
        if (!mode.noShields) buyShield('light');
      } else if (a.credits >= 950 && !hasPrimary() && rng() < 0.4) { buyGun('marshal'); }
    } else {
      // team-style: full buy, force buy on a bad bank/poor economy, otherwise save
      const mustForce = g.teamLossStreak[a.team] >= 2 || avg >= 2300;
      if (a.credits >= 3900 && avg >= 3300) {
        if (!hasPrimary()) buyGun(rng() < 0.5 ? 'vandal' : (rng() < 0.6 ? 'phantom' : 'warden'));
        if (!mode.noShields) buyShield('heavy');
      } else if ((mustForce || rng() < prof.forceBuyProb) && a.credits >= 1700) {
        if (!hasPrimary()) buyGun(a.credits >= 2900 + 400 ? (rng() < 0.5 ? 'vandal' : 'phantom') : (a.credits >= 2500 ? 'spectre' : (rng() < 0.5 ? 'spectre' : 'bulldog')));
        if (!mode.noShields) buyShield(a.credits >= 1400 ? 'heavy' : 'light');
      } else if (a.credits >= 2900 + 1000 && avg >= 2900) {
        if (!hasPrimary()) buyGun(rng() < 0.5 ? 'vandal' : 'phantom'); if (!mode.noShields) buyShield('heavy');
      } else if (a.credits >= 1600 && !hasPrimary() && rng() < 0.35) { buyGun('spectre'); }
      // save round: upgrade sidearm if rich
      if (!hasPrimary() && a.credits >= 2300 && rng() < 0.4) buyGun('sheriff');
    }
    // ability basics: buy when affordable and useful
    for (const slot of ['Q', 'C']) {
      const ab = a.abilities[slot], d = ab.def;
      if (ab.charges >= d.maxCharges) continue;
      if (a.credits >= d.cost + 300 && rng() < 0.45 + prof.utilityCastRate * 0.5) g.buyAbility(a, slot, true);
    }
  }
}
