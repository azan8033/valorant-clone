import { SLOTS } from './actors.js';
import { yawPitchToForward } from './movement.js';
import { damageActor } from './combat.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
let pid = 1;

export class AbilitySystem {
  constructor(game) {
    this.game = game; this.projectiles = []; this.zones = [];
  }

  /** Checks cost/charges and casts, or asks for map placement. Returns { ok, reason?, needsPlacement? }. */
  tryCast(actor, slot, opts = {}) {
    const g = this.game, now = g.time, ab = actor.abilities[slot];
    if (!ab) return { ok: false, reason: 'no-ability' };
    if (!actor.alive) return { ok: false, reason: 'dead' };
    if (now < actor.status.stunUntil) return { ok: false, reason: 'stunned' };
    if (now < actor.status.suppressUntil) return { ok: false, reason: 'suppressed' };
    if (now < ab.cooldownUntil) return { ok: false, reason: 'cooldown' };
    const d = ab.def;
    if (slot === 'X') {
      if (actor.ultPoints < actor.ultMax) return { ok: false, reason: 'ult-points' };
    } else if (ab.charges <= 0) return { ok: false, reason: 'no-charges' };
    // human controller smoke uses the top-down placement camera unless a target is given (bots / tests / placement confirm)
    if (d.id === 'mapsmoke' && actor.isPlayer && !opts.target) return { ok: false, needsPlacement: true, reason: 'placement' };
    if (d.id === 'mapsmoke') {
      const t = opts.target || this.defaultGroundTarget(actor, d.range);
      if (!t) return { ok: false, reason: 'no-target' };
      const dx = t.x - actor.x, dz = t.z - actor.z;
      if (Math.hypot(dx, dz) > d.range) return { ok: false, reason: 'range' };
      if (!g.world.map.bounds || t.x < g.world.map.bounds.x1 + 1 || t.x > g.world.map.bounds.x2 - 1 || t.z < g.world.map.bounds.z1 + 1 || t.z > g.world.map.bounds.z2 - 1) return { ok: false, reason: 'out-of-bounds' };
      // consume + cast
      this.consume(actor, slot, d);
      g.effects.addSmoke({ x: t.x, z: t.z, r: d.radius, duration: d.duration, color: ab.def.agentId === 'sentinel' ? '#8b82ff' : '#b8c3ce', kind: 'mapsmoke', visionFactor: 1 });
      g.audio.abilityImpact('Map Smoke', { pos: { x: t.x, y: 1.5, z: t.z } });
      this.afterCast(actor, slot, d, { x: t.x, z: t.z });
      return { ok: true };
    }
    // no extra target needed from here on
    this.consume(actor, slot, d);
    const dir = yawPitchToForward(actor.yaw, actor.pitch, { x: 0, y: 0, z: 0 });
    const foot = { x: actor.x, y: 0.4, z: actor.z };
    let castPos = null;
    if (d.id === 'updraft') {
      actor.vy = Math.max(actor.vy, 0) + 6.8; actor.onGround = false; actor.y += 0.02;
      g.effects.burst(actor.x, 0.4, actor.z, 0xbfe9ff, 2.2, 0.3);
      g.audio.abilityCast('Updraft', { own: actor.isPlayer, pos: { x: actor.x, y: 1, z: actor.z } });
      castPos = { x: actor.x, z: actor.z };
    } else if (d.id === 'tailwind') {
      let dx = actor.input.wishX, dz = actor.input.wishZ; const wl = Math.hypot(dx, dz);
      if (wl > 0.1) { dx /= wl; dz /= wl; } else { dx = -Math.sin(actor.yaw); dz = -Math.cos(actor.yaw); }
      const maxD = 11.5; const wh = g.world.raycast(actor.x, 1.0, actor.z, dx, 0, dz, maxD + 0.4, { ignoreBarriers: false });
      const dist = Math.max(0, Math.min(maxD, (wh.hit ? wh.t : maxD) - 0.55));
      const sx = actor.x, sz = actor.z;
      actor.x += dx * dist; actor.z += dz * dist; actor.vx = dx * 6; actor.vz = dz * 6; actor.decel.active = false; actor.inputVel.x = dx * 6; actor.inputVel.z = dz * 6;
      for (let i = 0; i < 5; i++) g.effects.burst(sx + dx * dist * i / 5, 1.0, sz + dz * dist * i / 5, 0x9fe8ff, 1.5, 0.26);
      g.audio.abilityCast('Dash', { own: actor.isPlayer, pos: { x: actor.x, y: 1, z: actor.z } });
      castPos = { x: actor.x, z: actor.z };
    } else if (d.id === 'cloudburst' || d.id === 'paranoia' || d.id === 'flashbang' || d.id === 'recondart' || d.id === 'spycam' || d.id === 'molotov') {
      const eye = actor.eyeY;
      let vx = dir.x, vy = dir.y, vz = dir.z, speed = 22;
      if (d.id === 'cloudburst') { speed = 15; vx = dir.x * speed; vy = dir.y * speed + 4.2; vz = dir.z * speed; }
      else if (d.id === 'molotov') { speed = 15.5; vx = dir.x * speed; vy = dir.y * speed + 4.6; vz = dir.z * speed; }
      else if (d.id === 'flashbang') { speed = 18; vx = dir.x * speed; vy = dir.y * speed + 2.6; vz = dir.z * speed; }
      else if (d.id === 'paranoia') { speed = 25; vx = dir.x * speed; vy = dir.y * speed + 0.3; vz = dir.z * speed; }
      else if (d.id === 'recondart') { speed = 64; vx = dir.x * speed; vy = dir.y * speed; vz = dir.z * speed; }
      else if (d.id === 'spycam') { speed = 24; vx = dir.x * speed; vy = dir.y * speed + 1.0; vz = dir.z * speed; }
      const spec = {
        cloudburst: { gravity: 11, life: 1.4, color: 0xbfe9ff, scale: 0.24, ability: 'Smoke Orb' },
        paranoia: { gravity: 0, life: 0.62, color: 0x7b5cff, scale: 0.3, ability: 'Nearsight' },
        flashbang: { gravity: 8, life: 0.7, color: 0xffffff, scale: 0.2, ability: 'Flashblind' },
        recondart: { gravity: 0, life: 0.65, color: 0xffd166, scale: 0.14, ability: 'Recon' },
        spycam: { gravity: 7, life: 0.7, color: 0x8fffe0, scale: 0.16, ability: 'Recon' },
        molotov: { gravity: 13, life: 2.0, color: 0xff7b2e, scale: 0.26, ability: 'Molotov' }
      }[d.id];
      const id = pid++;
      this.projectiles.push({ id, kind: d.id, x: actor.x + dir.x * 0.45, y: eye - 0.1 + dir.y * 0.45, z: actor.z + dir.z * 0.45, vx, vy, vz, gravity: spec.gravity, life: spec.life, age: 0, ownerId: actor.id, team: actor.team, radius: d.radius || 3.4, duration: d.duration || 7, color: spec.color, scale: spec.scale, ability: spec.ability });
      g.effects.addProjectile(id, spec.color, spec.scale); g.effects.moveProjectile(id, actor.x + dir.x * 0.45, eye - 0.1 + dir.y * 0.45, actor.z + dir.z * 0.45);
      g.audio.abilityCast(spec.ability, { own: actor.isPlayer, pos: { x: actor.x, y: eye, z: actor.z } });
      castPos = { x: actor.x, z: actor.z };
    } else if (d.id === 'stimbeacon') {
      g.effects.addStim({ x: actor.x, z: actor.z, r: 6.5, duration: 8 });
      this.zones.push({ kind: 'stim', x: actor.x, z: actor.z, r: 6.5, t: 0, duration: 8, team: actor.team, ownerId: actor.id });
      g.audio.abilityCast('Stimulation', { own: actor.isPlayer, pos: { x: actor.x, y: 1, z: actor.z } });
      castPos = { x: actor.x, z: actor.z };
    } else if (d.id === 'orbital') {
      let t = opts.target || this.defaultGroundTarget(actor, 48);
      if (!t) t = { x: actor.x - Math.sin(actor.yaw) * 14, z: actor.z - Math.cos(actor.yaw) * 14 };
      g.effects.addOrbital({ x: t.x, z: t.z, r: 6, delay: 1.4, pulses: 5, team: actor.team, owner: actor });
      this.zones.push({ kind: 'orbital', x: t.x, z: t.z, r: 6, t: 0, delay: 1.4, pulses: 5, interval: 0.55, nextPulse: 1.4, pulseIdx: 0, team: actor.team, ownerId: actor.id });
      g.audio.abilityCast('Orbital Strike', { own: actor.isPlayer, pos: { x: t.x, y: 2, z: t.z } });
      castPos = t;
      // bots should react to the strike marker
      g.notifyTeam(actor.team === 'attack' ? 'defense' : 'attack', { type: 'ability', x: t.x, z: t.z, name: 'Orbital Strike' });
    } else if (d.id === 'shockwave' || d.id === 'nullcmd') {
      const r = 12;
      g.effects.addWave({ x: actor.x, z: actor.z, r, duration: 0.9, color: d.id === 'shockwave' ? 0x9a7bff : 0xff6ad5 });
      g.effects.burst(actor.x, 1.2, actor.z, 0x9a7bff, 3.5, 0.4);
      g.audio.abilityCast('AOE Stun Wave', { own: actor.isPlayer, pos: { x: actor.x, y: 1, z: actor.z } });
      g.audio.abilityImpact('AOE Stun Wave', { pos: { x: actor.x, y: 1, z: actor.z } });
      for (const t of g.actors) {
        if (!t.alive || t === actor || t.spawnProtectUntil > now) continue;
        if (!actor.ffa && t.team === actor.team) continue;
        const dist = Math.hypot(t.x - actor.x, t.z - actor.z); if (dist > r) continue;
        if (!g.world.losClear(actor.x, actor.eyeY, actor.z, t.x, t.eyeY, t.z)) continue;
        if (d.id === 'shockwave') { t.status.stunUntil = Math.max(t.status.stunUntil, now + 2.0); t.status.slowUntil = Math.max(t.status.slowUntil, now + 3.2); t.blindAmount = 0; damageActor(g, t, 35, { attacker: actor, zone: 'body', abilityId: 'shockwave', abilityName: 'Resonance Wave', headshot: false }); }
        else { t.status.suppressUntil = Math.max(t.status.suppressUntil, now + 4.0); t.status.slowUntil = Math.max(t.status.slowUntil, now + 4.0); t.revealedUntil = Math.max(t.revealedUntil || 0, now + 4.0); }
        if (!t.recentUtility) t.recentUtility = new Map(); t.recentUtility.set(actor.id, { t: now, name: d.name });
      }
      castPos = { x: actor.x, z: actor.z };
    } else if (d.id === 'trapwire') {
      const t = opts.target || { x: actor.x - Math.sin(actor.yaw) * 1.6, z: actor.z - Math.cos(actor.yaw) * 1.6 };
      let tx = t.x, tz = t.z; const B = g.world.map.bounds; tx = clamp(tx, B.x1 + 2, B.x2 - 2); tz = clamp(tz, B.z1 + 2, B.z2 - 2);
      g.effects.addTrapwire({ x: tx, z: tz, radius: 2.2, team: actor.team, owner: actor });
      this.zones.push({ kind: 'trapwire', x: tx, z: tz, r: 2.2, team: actor.team, ownerId: actor.id, triggered: false, t: 0, duration: 90 });
      g.audio.abilityCast('Trapwire', { own: actor.isPlayer, pos: { x: tx, y: 0.5, z: tz } });
      castPos = { x: tx, z: tz };
    } else if (d.id === 'cybercage') {
      const t = opts.target || { x: actor.x - Math.sin(actor.yaw) * 4.5, z: actor.z - Math.cos(actor.yaw) * 4.5 };
      g.effects.addSmoke({ x: t.x, z: t.z, r: 3.2, duration: 8, color: '#9b8cff', kind: 'cybercage', visionFactor: 0.94 });
      this.zones.push({ kind: 'cybercage', x: t.x, z: t.z, r: 3.2, t: 0, duration: 8, team: actor.team, ownerId: actor.id });
      g.audio.abilityCast('Smoke Zone', { own: actor.isPlayer, pos: { x: t.x, y: 1, z: t.z } });
      castPos = t;
    } else if (d.id === 'bladestorm') {
      actor.gun.bladeStorm = { count: 5, until: now + (d.duration || 12) };
      g.audio.abilityCast('Throwing Knives', { own: actor.isPlayer, pos: { x: actor.x, y: 1.4, z: actor.z } });
      castPos = { x: actor.x, z: actor.z };
    } else {
      g.audio.abilityCast(d.type, { own: actor.isPlayer, pos: foot });
      castPos = { x: actor.x, z: actor.z };
    }
    this.afterCast(actor, slot, d, castPos || { x: actor.x, z: actor.z });
    return { ok: true };
  }

  consume(actor, slot, d) {
    const ab = actor.abilities[slot];
    if (slot === 'X') { actor.ultPoints = 0; }
    else ab.charges = Math.max(0, ab.charges - 1);
    ab.cooldownUntil = this.game.time + (slot === 'X' ? 0.4 : 0.25);
  }

  afterCast(actor, slot, d, pos) {
    const g = this.game;
    g.stats.abilityCasts[actor.agentId + ':' + slot] = (g.stats.abilityCasts[actor.agentId + ':' + slot] || 0) + 1;
    g.audio.abilityCast(d.type === 'Map Smoke' ? 'Map Smoke' : d.type, { own: actor.isPlayer, pos: { x: pos.x, y: 1.4, z: pos.z } });
    if (actor.isPlayer) { g.emitUi('abilityState', { slot }); g.addSoundRing(pos.x, pos.z, 32, 'ability'); g.emitUi('caption', { speaker: actor.name, text: d.name + ' deployed' }); }
    g.emitSound({ type: 'ability', pos: { x: pos.x, y: 1.2, z: pos.z }, radius: 30, team: actor.team, actorId: actor.id });
  }

  defaultGroundTarget(actor, range = 45) {
    const g = this.game, dir = yawPitchToForward(actor.yaw, Math.min(0, actor.pitch), { x: 0, y: 0, z: 0 });
    const hit = g.world.raycast(actor.x, actor.eyeY, actor.z, dir.x, dir.y, dir.z, range, {});
    if (hit.hit) return { x: actor.x + dir.x * hit.t, z: actor.z + dir.z * hit.t };
    return { x: actor.x + (-Math.sin(actor.yaw)) * Math.min(range, 12), z: actor.z + (-Math.cos(actor.yaw)) * Math.min(range, 12) };
  }

  // ---------------------------------------------------------------- projectiles & zones
  tick(dt) {
    const g = this.game, now = g.time;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      const steps = 2, sdt = dt / steps; let landed = null;
      for (let s = 0; s < steps && !landed; s++) {
        p.vy -= p.gravity * sdt;
        const nx = p.x + p.vx * sdt, ny = p.y + p.vy * sdt, nz = p.z + p.vz * sdt;
        const dx = nx - p.x, dy = ny - p.y, dz = nz - p.z, len = Math.hypot(dx, dy, dz);
        if (len > 1e-6) {
          const hit = g.world.raycast(p.x, p.y, p.z, dx / len, dy / len, dz / len, len, {});
          if (hit.hit) landed = { x: p.x + dx / len * hit.t, y: p.y + dy / len * hit.t, z: p.z + dz / len * hit.t };
        }
        if (!landed && ny <= 0.06) landed = { x: nx, y: 0.06, z: nz };
        if (!landed) { p.x = nx; p.y = ny; p.z = nz; }
        if (p.x < g.world.map.bounds.x1 - 4 || p.x > g.world.map.bounds.x2 + 4 || p.z < g.world.map.bounds.z1 - 4 || p.z > g.world.map.bounds.z2 + 4) { landed = { x: p.x, y: p.y, z: p.z }; }
      }
      g.effects.moveProjectile(p.id, p.x, p.y, p.z);
      if (landed || p.age >= p.life) {
        const at = landed || { x: p.x, y: p.y, z: p.z };
        this._detonate(p, at, now);
        g.effects.removeProjectile(p.id); this.projectiles.splice(i, 1);
      }
    }
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i]; z.t += dt;
      if (z.t >= z.duration) { this.zones.splice(i, 1); continue; }
      if (z.kind === 'stim') {
        for (const a of g.actors) { if (!a.alive) continue; if (!a.ffa && a.team !== z.team) continue; if (Math.hypot(a.x - z.x, a.z - z.z) <= z.r) a.status.stimUntil = now + 0.3; }
      } else if (z.kind === 'molotov') {
        z.tick = (z.tick || 0) + dt;
        if (z.tick >= 0.25) {
          z.tick -= 0.25;
          for (const a of g.actors) {
            if (!a.alive || a.spawnProtectUntil > now) continue; if (!a.ffa && a.team === z.team) continue;
            if (Math.hypot(a.x - z.x, a.z - z.z) <= z.r + 0.2) { a.status.slowUntil = Math.max(a.status.slowUntil, now + 0.35); const owner = g.actorById(z.ownerId); damageActor(g, a, 12, { attacker: owner, zone: 'body', abilityId: 'molotov', abilityName: 'Emberline', headshot: false }); }
          }
        }
      } else if (z.kind === 'orbital') {
        if (z.pulseIdx < z.pulses && z.t >= z.nextPulse) {
          z.nextPulse += z.interval; z.pulseIdx++;
          const owner = g.actorById(z.ownerId);
          g.audio.abilityImpact('Orbital Strike', { pos: { x: z.x, y: 1.5, z: z.z } }); g.effects.shake(0.2);
          for (const a of g.actors) {
            if (!a.alive || a.spawnProtectUntil > now) continue; if (!a.ffa && a.team === z.team) continue;
            if (Math.hypot(a.x - z.x, a.z - z.z) <= z.r) damageActor(g, a, 55, { attacker: owner, zone: 'body', abilityId: 'orbital', abilityName: 'Orbital Strike', headshot: false });
          }
        }
      } else if (z.kind === 'trapwire') {
        if (!z.triggered) {
          for (const a of g.actors) {
            if (!a.alive || (!a.ffa && a.team === z.team) || a.spawnProtectUntil > now) continue;
            if (Math.hypot(a.x - z.x, a.z - z.z) <= z.r) {
              z.triggered = true; z.t = z.duration; a.status.stunUntil = Math.max(a.status.stunUntil, now + 1.3); a.status.slowUntil = Math.max(a.status.slowUntil, now + 3.5); a.revealedUntil = Math.max(a.revealedUntil || 0, now + 2.5);
              g.effects.burst(z.x, 0.6, z.z, 0x63e6ff, 2.6, 0.4); g.audio.abilityImpact('Trapwire', { pos: { x: z.x, y: 0.5, z: z.z } });
              const owner = g.actorById(z.ownerId); if (owner) { g.notifyTeam(owner.team, { type: 'reveal', actorId: a.id, x: a.x, z: a.z }); if (a.recentUtility) a.recentUtility.set(owner.id, { t: now, name: 'Trapwire' }); else a.recentUtility = new Map([[owner.id, { t: now, name: 'Trapwire' }]]); }
              break;
            }
          }
        }
      } else if (z.kind === 'cybercage') {
        for (const a of g.actors) {
          if (!a.alive || (!a.ffa && a.team === z.team)) continue;
          if (Math.hypot(a.x - z.x, a.z - z.z) <= z.r) { a.status.slowUntil = Math.max(a.status.slowUntil, now + 0.25); a.revealedUntil = Math.max(a.revealedUntil || 0, now + 0.25); }
        }
      }
    }
  }

  _detonate(p, at, now) {
    const g = this.game, owner = g.actorById(p.ownerId);
    if (p.kind === 'cloudburst') {
      g.effects.addSmoke({ x: at.x, z: at.z, r: 2.7, duration: 7, color: '#d4e6f2', kind: 'cloudburst', visionFactor: 1 });
      g.effects.burst(at.x, at.y, at.z, 0xcfe9ff, 2.4, 0.3); g.audio.abilityImpact('Smoke Orb', { pos: at });
    } else if (p.kind === 'molotov') {
      g.effects.addMolotov({ x: at.x, z: at.z, r: 4.0, duration: 5, damage: 12, team: p.team, owner });
      this.zones.push({ kind: 'molotov', x: at.x, z: at.z, r: 4.0, t: 0, tick: 0, duration: 5, team: p.team, ownerId: p.ownerId });
      g.audio.abilityImpact('Molotov', { pos: at });
    } else if (p.kind === 'paranoia') {
      g.effects.burst(at.x, at.y, at.z, 0x7b5cff, 4.5, 0.4); g.audio.abilityImpact('Nearsight', { pos: at });
      for (const a of g.actors) {
        if (!a.alive || a === owner) continue;
        if (!a.ffa && a.team === p.team) continue;
        if (Math.hypot(a.x - at.x, a.z - at.z) > 14) continue;
        if (!g.world.losClear(at.x, at.y, at.z, a.x, a.eyeY, a.z)) continue;
        a.status.nearSightUntil = Math.max(a.status.nearSightUntil, now + 2.2); a.nearSightPeak = 2.2;
        if (owner) { if (!a.recentUtility) a.recentUtility = new Map(); a.recentUtility.set(owner.id, { t: now, name: 'Paranoia' }); }
        if (a.isPlayer) { g.emitUi('statusHit', { kind: 'nearsight', duration: 2.2 }); }
      }
    } else if (p.kind === 'flashbang') {
      g.effects.addFlash(at, 20); g.audio.abilityImpact('Flashblind', { pos: at });
      for (const a of g.actors) {
        if (!a.alive) continue;
        const dist = Math.hypot(a.x - at.x, a.z - at.z); if (dist > 22) continue;
        if (!g.world.losClear(at.x, at.y, at.z, a.x, a.eyeY, a.z)) continue; // LOS-gated, smoke + walls block
        const f = yawPitchToForward(a.yaw, a.pitch, { x: 0, y: 0, z: 0 });
        let vx = at.x - a.x, vy = at.y - a.eyeY, vz = at.z - a.z; const vl = Math.hypot(vx, vy, vz) || 1; vx /= vl; vy /= vl; vz /= vl;
        const dot = f.x * vx + f.y * vy + f.z * vz; const ang = Math.acos(clamp(dot, -1, 1)) / DEG;
        let dur = 0;
        if (ang <= 50) dur = 2.3; else if (ang <= 85) dur = 1.25; else if (dist < 5) dur = 0.7;
        if (dur > 0) {
          if (owner && (a !== owner || true)) { a.blindUntil = Math.max(a.blindUntil || 0, now + dur); a.status.blindUntil = Math.max(a.status.blindUntil, now + dur); a.blindPeak = dur; }
          if (owner) { if (!a.recentUtility) a.recentUtility = new Map(); a.recentUtility.set(owner.id, { t: now, name: 'Flashpoint' }); }
          if (a.isPlayer) g.emitUi('statusHit', { kind: 'flash', duration: dur });
        }
      }
    } else if (p.kind === 'recondart' || p.kind === 'spycam') {
      const radius = p.kind === 'spycam' ? 10 : 14, duration = p.kind === 'spycam' ? 2.2 : 2.5;
      g.effects.addRecon({ x: at.x, z: at.z, r: radius, duration });
      g.effects.burst(at.x, at.y, at.z, 0xffd166, 2.4, 0.3); g.audio.abilityImpact('Recon', { pos: at });
      const revealed = [];
      for (const a of g.actors) {
        if (!a.alive) continue; if (!a.ffa && a.team === p.team) continue;
        if (Math.hypot(a.x - at.x, a.z - at.z) > radius) continue;
        a.revealedUntil = Math.max(a.revealedUntil || 0, now + duration); a.revealedFor = p.team; revealed.push(a.id);
        if (owner) { if (!a.recentUtility) a.recentUtility = new Map(); a.recentUtility.set(owner.id, { t: now, name: p.kind === 'spycam' ? 'Spy Cam' : 'Recon Dart' }); }
      }
      g.notifyTeam(p.team, { type: 'reveal', ids: revealed, x: at.x, z: at.z });
      if (owner?.isPlayer) g.emitUi('caption', { speaker: owner.name, text: revealed.length ? 'Recon: ' + revealed.length + ' enemies located' : 'Recon: no enemies in range' });
    }
  }
}
