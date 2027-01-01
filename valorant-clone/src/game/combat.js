import { WEAPONS, activeWeapon, currentAmmo, BLADE_WEAPON } from './actors.js';
import { rayActor } from './physics.js';
import { weaponDamageAt, applyArmor, ECON } from './economy.js';
import { yawPitchToForward, wrapAngle, inAccuracyDeadZone } from './movement.js';
import { PEN_LIMIT } from '../engine/world.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const moveToward = (v, t, step) => Math.abs(t - v) <= step ? t : v + Math.sign(t - v) * step;
const PATTERN = [0.65, -0.4, 0.9, -0.55, 0.75, -0.3, 0.5, -0.85, 0.35, 0.7, -0.6, 0.45];

export function switchSlot(game, a, slot, silent = false) {
  if (!a.alive || !a.inv[slot] || a.slot === slot) return false;
  const w = WEAPONS[a.inv[slot]]; if (!w) return false;
  a.gun.reloading = false; a.gun.bladeStorm = null; a.gun.adsT = 0;
  a.slot = slot; a.weaponId = a.inv[slot];
  a.gun.equipRemaining = w.equipTime || 0.3; a.gun.fireTimer = Math.max(0, a.gun.fireTimer);
  a.gun.resetSpray();
  if (!silent) {
    if (a.isPlayer) { game.audio.weaponEquip(a.weaponId, { own: true }); game.viewmodel.setWeapon(a.weaponId, { equip: true, equipDur: w.equipTime || 0.3 }); }
    game.emitSound({ type: 'equip', pos: { x: a.x, y: a.eyeY, z: a.z }, radius: 8, team: a.team, actorId: a.id });
  }
  return true;
}

export function startReload(game, a) {
  const w = activeWeapon(a), gun = a.gun, am = currentAmmo(a);
  if (!a.alive || gun.reloading || gun.equipRemaining > 0 || w.isBlade || w.melee || !w.mag) return false;
  if (!am || am.mag >= w.mag || am.reserve <= 0) return false;
  gun.reloading = true; gun.reloadRemaining = w.reloadTime; gun.reloadDur = w.reloadTime; gun.adsT = 0;
  if (a.isPlayer) { game.audio.weaponReload(a.weaponId, { own: true }); game.viewmodel.reload(w.reloadTime); game.addSoundRing(a.x, a.z, 32, 'reload'); }
  game.emitSound({ type: 'reload', pos: { x: a.x, y: a.eyeY, z: a.z }, radius: 18, team: a.team, actorId: a.id });
  return true;
}

function finishReload(a) {
  const w = activeWeapon(a), am = a.ammo[a.slot];
  if (!am) return;
  const take = Math.min(w.mag - am.mag, am.reserve); am.mag += take; am.reserve -= take;
  a.gun.reloading = false; a.gun.reloadRemaining = 0;
}

export function muzzlePoint(a) {
  // world-space muzzle position, used for tracers and bot muzzle flashes
  const f = yawPitchToForward(a.yaw + a.gun.recoilYaw, a.pitch + a.gun.recoilPitch);
  const rx = Math.cos(a.yaw), rz = -Math.sin(a.yaw);
  return { x: a.x + f.x * 0.85 + rx * 0.16, y: a.eyeY + f.y * 0.85 - 0.14, z: a.z + f.z * 0.85 + rz * 0.16 };
}

export function updateGun(game, a, dt) {
  if (!a.alive) return;
  const now = game.time, gun = a.gun, inp = a.input;
  const w = activeWeapon(a);
  gun.fireTimer -= dt;
  if (gun.fireTimer < -0.5) gun.fireTimer = -0.5;
  if (gun.equipRemaining > 0) gun.equipRemaining = Math.max(0, gun.equipRemaining - dt);
  if (gun.bladeStorm && now >= gun.bladeStorm.until) { gun.bladeStorm = null; if (a.isPlayer) game.emitUi('abilityState', {}); }

  // reload timer
  if (gun.reloading) {
    gun.reloadRemaining -= dt;
    if (gun.reloadRemaining <= 0) finishReload(a);
  }

  // ADS interpolation (blocked while reloading, equipping or stunned)
  const stunned = now < a.status.stunUntil;
  const blade = !!(gun.bladeStorm && gun.bladeStorm.count > 0);
  const canAds = !!inp.ads && !gun.reloading && gun.equipRemaining <= 0 && !stunned && !blade;
  const adsRate = 1 / Math.max(0.05, w.adsTime || 0.2);
  gun.adsT = clamp(gun.adsT + (canAds ? adsRate : -1 / 0.12) * dt, 0, 1);

  // recoil recovery after the delay
  if ((Math.abs(gun.recoilPitch) > 1e-5 || Math.abs(gun.recoilYaw) > 1e-5) && now - gun.lastShotAt >= (w.recoil?.recoveryDelay ?? 0.2)) {
    const step = (w.recoil?.recoveryRate ?? 8) * DEG * dt;
    gun.recoilPitch = moveToward(gun.recoilPitch, 0, step);
    gun.recoilYaw = moveToward(gun.recoilYaw, 0, step * 0.7);
  }
  // bloom / spray reset after the recovery delay
  if (!w.isBlade && gun.shotsInSpray > 0 && now - gun.lastShotAt > (w.recoveryDelay ?? 0.2)) {
    gun.bloom = Math.max(0, gun.bloom - (w.spreadRecovery ?? 4) * dt);
    if (gun.bloom <= 0.001) { gun.bloom = 0; gun.shotsInSpray = 0; gun.protectedIndex = 0; gun.patternStep = 0; }
  }

  // heavy melee on right-click edge
  if (w.melee) {
    if (inp.ads && !gun.prevAds && gun.fireTimer <= 0 && gun.equipRemaining <= 0 && !stunned) knifeAttack(game, a, true);
    gun.prevAds = !!inp.ads;
  } else gun.prevAds = false;

  const trigger = !!inp.fire && !stunned && gun.equipRemaining <= 0 && !gun.reloading && now >= a.status.suppressUntil;
  if (!w.auto) {
    const pressed = trigger && !gun.prevTrigger;
    gun.prevTrigger = trigger;
    if (pressed && gun.fireTimer <= 0) fireGun(game, a);
  } else {
    if (trigger && gun.fireTimer <= 0) fireGun(game, a);
    gun.prevTrigger = trigger;
  }
}

export function fireGun(game, a) {
  const now = game.time, gun = a.gun;
  const blade = gun.bladeStorm && gun.bladeStorm.count > 0;
  const w = blade ? BLADE_WEAPON : a.weapon;
  if (w.melee) { knifeAttack(game, a, false); return; }
  if (!blade) {
    const am = a.ammo[a.slot];
    if (!am || am.mag <= 0) {
      if (am && am.reserve > 0) startReload(game, a);
      else if (a.isPlayer && gun.fireTimer <= 0) { game.audio.deny(); gun.fireTimer = 0.25; }
      return;
    }
    am.mag--;
  } else {
    gun.bladeStorm.count--;
    if (gun.bladeStorm.count <= 0) gun.bladeStorm = null;
    if (a.isPlayer) game.emitUi('abilityState', {});
  }

  const rng = game.rng;
  const speed = Math.hypot(a.vx, a.vz), ratio = speed / (a.weapon.speed || 5.4);
  const first = gun.shotsInSpray === 0;
  let spread = 0;
  const dead = a.onGround && inAccuracyDeadZone(speed, a.weapon.speed || 5.4);
  if (first && dead) spread = 0; // yellow-bar dead-zone: perfect first-shot accuracy
  else {
    spread = (w.baseSpread || 0) + gun.bloom;
    if (ratio > 0.275) spread *= 1 + (ratio - 0.275) * (w.moveSpread || 0) * 2.2;
    spread *= 1 - 0.45 * a.crouchT;               // crouch spread multiplier 0.55
    if (!a.onGround) spread *= (w.airSpread ?? 2.5);
    if (gun.adsT > 0.5) spread *= 0.35;
    if (first && dead) spread = 0;
  }
  const baseYaw = a.yaw + gun.recoilYaw, basePitch = clamp(a.pitch + gun.recoilPitch, -1.5, 1.5);
  const muzzle = muzzlePoint(a);
  const pellets = w.pellets || 1;
  let finalEnd = null, firstActorHit = false, firstHead = false;
  for (let p = 0; p < pellets; p++) {
    let yaw = baseYaw, pitch = basePitch;
    if (spread > 0) {
      const r = spread * DEG * Math.sqrt(rng()), th = rng() * Math.PI * 2;
      yaw += Math.cos(th) * r / Math.max(0.25, Math.cos(basePitch)); pitch = clamp(basePitch + Math.sin(th) * r, -1.55, 1.55);
    }
    const dir = yawPitchToForward(yaw, pitch, { x: 0, y: 0, z: 0 });
    const res = resolveBullet(game, a, a.x, a.eyeY, a.z, dir.x, dir.y, dir.z, w, muzzle, { blade, pellet: p });
    if (p === 0) finalEnd = res.end;
    if (res.actorHit) { firstActorHit = true; firstHead = res.zone === 'head'; }
  }
  // FX + audio
  if (finalEnd) game.effects.tracer(muzzle.x, muzzle.y, muzzle.z, finalEnd.x, finalEnd.y, finalEnd.z, blade ? 0x7fe7ff : 0xffe6a8, blade ? 0.12 : 0.07);
  if (a.isPlayer) {
    game.audio.weaponFire(blade ? 'classic' : a.weaponId, { own: true });
    game.viewmodel.fire(blade ? 0.1 : (w.recoil.vKick * 0.045 + 0.07), ['operator', 'sheriff', 'marshal'].includes(a.weaponId));
    game.effects.shake(blade ? 0.03 : Math.min(0.35, w.recoil.vKick * 0.09));
    if (blade) game.emitSound({ type: 'ability', pos: { x: a.x, y: a.eyeY, z: a.z }, radius: 26, team: a.team, actorId: a.id });
    else game.addSoundRing(muzzle.x, muzzle.z, 32, 'fire');
  } else {
    game.audio.weaponFire(blade ? 'classic' : a.weaponId, { own: false, pos: { x: muzzle.x, y: muzzle.y, z: muzzle.z } });
    game.effects.muzzle(muzzle.x, muzzle.y, muzzle.z, 0xffe0a0, a.weaponId === 'operator' || a.weaponId === 'sheriff' ? 0.85 : 0.55);
  }
  game.emitSound({ type: 'gunshot', pos: { x: a.x, y: a.eyeY, z: a.z }, radius: blade ? 38 : 52, team: a.team, actorId: a.id, weaponId: a.weaponId });
  // recoil: protected bullets keep a deterministic horizontal direction; 10 % flip chance after the window
  if (!blade) {
    const r = w.recoil, adsMul = 1 - 0.2 * gun.adsT;
    if (first) gun.horizDir = rng() < 0.5 ? 1 : -1;
    gun.recoilPitch = clamp(gun.recoilPitch + r.vKick * adsMul * (0.92 + rng() * 0.16) * DEG, -0.2, 0.8);
    if (gun.protectedIndex < r.protectedBullets) {
      gun.recoilYaw += r.hKick * PATTERN[gun.patternStep % PATTERN.length] * gun.horizDir * adsMul * DEG;
    } else {
      if (rng() < r.flipChance) gun.horizDir *= -1;
      gun.recoilYaw += r.hKick * (0.55 + rng() * 0.9) * gun.horizDir * adsMul * DEG;
    }
    gun.protectedIndex++; gun.patternStep++;
    gun.bloom = Math.min(w.maxSpread || 2, gun.bloom + (w.bloom || 0));
    gun.shotsInSpray++; gun.lastShotAt = now;
  }
  if (game.rangeStats && a.isPlayer) game.rangeStats.shots++;
  const fireRate = w.fireRate * (a.isStimmed(now) ? 1.15 : 1);
  gun.fireTimer = (w.auto || blade ? Math.max(gun.fireTimer, 0) : 0) + 1 / fireRate;
  if (a.isPlayer) game.emitUi('weaponState', {});
}

/** Hitscan with armour-zone hitboxes, wall penetration and falloff. */
export function resolveBullet(game, a, ox, oy, oz, dx, dy, dz, w, muzzle, opts = {}) {
  const world = game.world;
  const now = game.time;
  let orgX = ox, orgY = oy, orgZ = oz, maxDist = 300, mul = 1, left = 1;
  let end = null, lastImpact = null;
  const penLimit = PEN_LIMIT[w.wallPen] ?? 0;
  for (let iter = 0; iter < 3; iter++) {
    const wh = world.raycast(orgX, orgY, orgZ, dx, dy, dz, maxDist, {});
    const wallT = wh.hit ? wh.t : maxDist;
    let bestA = null, bestT = wallT, zone = null;
    for (const t of game.actors) {
      if (!t.alive || t === a) continue;
      if (!a.ffa && t.team === a.team) continue;
      if (t.spawnProtectUntil > now) continue;
      const h = rayActor(orgX, orgY, orgZ, dx, dy, dz, t, bestT);
      if (h && h.t < bestT) { bestT = h.t; bestA = t; zone = h.zone; }
    }
    if (bestA) {
      const hx = orgX + dx * bestT, hy = orgY + dy * bestT, hz = orgZ + dz * bestT;
      const dist = Math.hypot(hx - a.x, hy - a.eyeY, hz - a.z);
      let raw = weaponDamageAt(w, dist, zone) * mul;
      if (opts.blade) raw = (w.damages[zone] ?? 150) * mul;
      game.effects.impact(hx, hy, hz, -dx, -dy, -dz, 0xff5a5a, 1);
      if (game.rangeStats) { game.rangeStats.hits++; if (zone === 'head') game.rangeStats.headshots++; }
      if (game.rangeStats && game.rangeStats.headshotOnly && bestA.isRangeDummy && zone !== 'head') { if (a.isPlayer) game.emitUi('hitmarker', { headshot: false, killed: false, blocked: true }); return { end: end || { x: hx, y: hy, z: hz }, actorHit: true, zone, target: bestA }; }
      damageActor(game, bestA, raw, { attacker: a, zone, weaponId: opts.blade ? null : a.weaponId, abilityId: opts.blade ? 'bladestorm' : null, headshot: zone === 'head', point: { x: hx, y: hy, z: hz }, abilityName: opts.blade ? 'Blade Storm' : null });
      end = { x: hx, y: hy, z: hz };
      return { end, actorHit: true, zone, target: bestA };
    }
    if (!wh.hit) { end = { x: orgX + dx * maxDist, y: orgY + dy * maxDist, z: orgZ + dz * maxDist }; break; }
    const hx = orgX + dx * wh.t, hy = orgY + dy * wh.t, hz = orgZ + dz * wh.t;
    lastImpact = { x: hx, y: hy, z: hz, nx: wh.nx, ny: wh.ny, nz: wh.nz };
    const canPen = left > 0 && wh.kind !== 'ground' && wh.kind !== 'barrier' && !wh.solid?.hidden && w.wallPen !== 'Low' && wh.thickness <= penLimit;
    if (canPen) {
      const adv = wh.t + wh.thickness + 0.06;
      orgX += dx * adv; orgY += dy * adv; orgZ += dz * adv; maxDist -= adv; mul *= (w.wallPen === 'High' ? 0.62 : 0.48); left--;
      end = { x: hx, y: hy, z: hz };
      continue;
    }
    end = { x: hx, y: hy, z: hz };
    game.effects.impact(hx, hy, hz, wh.nx, wh.ny, wh.nz, wh.kind === 'ground' ? 0xd9b78a : 0xffd28a, 1);
    break;
  }
  if (!end) end = lastImpact || { x: ox + dx * 40, y: oy + dy * 40, z: oz + dz * 40 };
  return { end, actorHit: false, zone: null };
}

export function knifeAttack(game, a, heavy = false) {
  const now = game.time, gun = a.gun, w = a.weapon;
  if (gun.fireTimer > 0 || gun.equipRemaining > 0 || now < a.status.stunUntil) return;
  const melee = w.melee || { light: 50, heavy: 75, rate: 1.5, range: 1.8 };
  gun.fireTimer = (heavy ? 1.35 : 1) / melee.rate;
  const dir = yawPitchToForward(a.yaw, a.pitch, { x: 0, y: 0, z: 0 });
  let best = null, bestD = 99;
  for (const t of game.actors) {
    if (!t.alive || t === a || (!a.ffa && t.team === a.team)) continue;
    const dx = t.x - a.x, dz = t.z - a.z; const d = Math.hypot(dx, dz);
    if (d > melee.range + 0.5) continue;
    const dot = (dx * dir.x + dz * dir.z) / Math.max(0.001, d);
    if (dot < 0.45 && d > 0.9) continue;
    if (d < bestD) { bestD = d; best = t; }
  }
  if (a.isPlayer) { game.viewmodel.melee(heavy); game.audio.knifeSwing({ own: true, heavy }); game.addSoundRing(a.x, a.z, 20, 'melee'); }
  game.audio.knifeSwing({ own: false, heavy, pos: { x: a.x, y: a.eyeY, z: a.z } });
  game.emitSound({ type: 'melee', pos: { x: a.x, y: a.eyeY, z: a.z }, radius: 14, team: a.team, actorId: a.id });
  if (best) {
    const dmg = heavy ? melee.heavy : melee.light;
    damageActor(game, best, dmg, { attacker: a, zone: 'body', abilityId: null, weaponId: null, weaponName: 'Tactical Knife', point: { x: best.x, y: best.eyeY - 0.2, z: best.z } });
    game.effects.impact(best.x, best.eyeY - 0.3, best.z, -dir.x, 0.2, -dir.z, 0xff6b6b, 2);
  } else {
    // slash on a wall within reach
    const wh = game.world.raycast(a.x, a.eyeY, a.z, dir.x, dir.y, dir.z, melee.range, {});
    if (wh.hit) game.effects.impact(a.x + dir.x * wh.t, a.eyeY + dir.y * wh.t, a.z + dir.z * wh.t, wh.nx, wh.ny, wh.nz, 0xffe6a8, 2);
  }
  if (a.isPlayer) game.emitUi('weaponState', {});
}

export function damageActor(game, target, raw, opts = {}) {
  if (!target.alive) return 0;
  const now = game.time;
  if (target.spawnProtectUntil > now) return 0;
  const attacker = opts.attacker || null;
  if (attacker && attacker !== target) {
    if (!attacker.ffa && !target.ffa && attacker.team === target.team) return 0;
    if (game.mode?.friendlyFire === false && attacker.team === target.team) return 0;
  }
  raw = Math.max(0, raw);
  if (raw <= 0) return 0;
  const before = target.health;
  const r = applyArmor(raw, target.armor, target.shieldType, target.health);
  target.armor = r.remainingArmor; target.health = r.remainingHealth;
  if (target.armor <= 0) { target.armor = 0; if (r.remainingHealth <= 0) target.shieldType = target.shieldType; }
  const dealt = before - target.health + (r.armorDamage || 0);
  target.lastHurtAt = now; target.lastHurtFrom = attacker ? { x: attacker.x, z: attacker.z } : null; target.lastHurtAmount = raw;
  target.blindAmount = 0;
  if (attacker) {
    attacker.damageDealt += dealt; attacker.roundDamage += dealt;
    target.recentDamagers.set(attacker.id, now);
    if (opts.abilityId) { if (!target.recentUtility) target.recentUtility = new Map(); target.recentUtility.set(attacker.id, { t: now, name: opts.abilityName || 'Utility' }); }
  }
  const headshot = !!opts.headshot;
  const killed = target.health <= 0;
  game.emitUi('damage', { targetId: target.id, attackerId: attacker?.id, amount: Math.round(before - target.health), armor: Math.round(r.armorDamage), headshot, killed, ability: opts.abilityId || null });
  if (attacker?.isPlayer && attacker !== target) {
    game.audio.hitMarker({ headshot, kill: false });
    game.emitUi('hitmarker', { headshot, killed, targetId: target.id });
  }
  if (target.isPlayer) {
    game.audio.hurt({ own: true });
    let angle = 0;
    if (attacker) angle = Math.atan2(attacker.x - target.x, attacker.z - target.z) - (target.yaw + Math.PI);
    game.emitUi('playerHurt', { angle, amount: raw, attackerId: attacker?.id, ability: opts.abilityId || null });
    game.lastPlayerHurtAt = now;
  }
  if (killed) killActor(game, target, attacker, opts);
  else if (attacker?.isPlayer) game.emitUi('hitmarker', { headshot, killed: false, refresh: true, targetId: target.id });
  return r.healthDamage;
}

export function killActor(game, target, killer, opts = {}) {
  if (!target.alive) return;
  const now = game.time;
  target.alive = false; target.health = 0; target.armor = 0; target.shieldType = null; target.deaths++;
  target.deathX = target.x; target.deathZ = target.z; target.vx = 0; target.vz = 0; target.vy = 0;
  target.planting = false; target.defusing = false; target.spikeProgress = 0; target.defuseProgress = 0; target.defuseHalf = false;
  target.input.fire = false; target.input.spikeHold = false;
  if (target.gun.bladeStorm) target.gun.bladeStorm = null;
  const mode = game.mode;
  if (mode.respawnEnabled) target.respawnAt = now + (mode.respawnTime || 3);
  if (target.hasSpike) { target.hasSpike = false; game.dropSpike(target, true); }
  // drop primary weapon on death (except in free-loadout modes)
  if (!mode.freeLoadout && target.inv.primary) {
    const am = target.ammo.primary; spawnPickup(game, target.inv.primary, am.mag, am.reserve, target.x + 0.5, target.z + 0.3);
    target.inv.primary = null; target.owned.primary = null; target.ammo.primary = { mag: 0, reserve: 0 };
  }
  let hs = false;
  if (killer && killer !== target) {
    hs = !!opts.headshot || opts.zone === 'head';
    killer.kills++; killer.roundKills++;
    killer.stats.headshots = (killer.stats.headshots || 0) + (hs ? 1 : 0);
    if (killer.isPlayer && opts.abilityId === 'bladestorm') killer.stats.headshots += 0; // no separate stat
    if (killer.ultPoints < killer.ultMax) killer.ultPoints++;
    // signature kill recharge
    const e = killer.abilities.E, ed = e.def;
    if (ed.killRecharge) { killer.eKills++; if (killer.eKills >= ed.killRecharge) { killer.eKills = 0; if (e.charges < ed.maxCharges) { e.charges++; if (killer.isPlayer) game.emitUi('abilityRecharge', { slot: 'E' }); } } }
    if (killer.isPlayer) game.audio.hitMarker({ kill: true, headshot: hs });
    if (mode.id === 'escalation') game.onEscalationKill?.(killer, target);
  }
  // assists: damage or utility contribution in the last 8 s
  const assistIds = new Set();
  for (const [id, t] of target.recentDamagers) if (now - t <= 8) assistIds.add(id);
  if (target.recentUtility) for (const [id, v] of target.recentUtility) if (now - v.t <= 6) assistIds.add(id);
  if (killer) assistIds.delete(killer.id); assistIds.delete(target.id);
  for (const id of assistIds) {
    const ass = game.actorById(id); if (!ass) continue;
    ass.assists++;
    if (ass.isPlayer) game.emitUi('assist', { victim: target.name, killer: killer?.name || '' });
  }
  target.recentDamagers.clear(); if (target.recentUtility) target.recentUtility.clear();
  game.rules?.onKill?.(killer, target, opts);
  game.emitUi('kill', { killerId: killer?.id || null, killerName: killer?.name || 'World', killerAgent: killer?.agentId || null, victimId: target.id, victimName: target.name, victimAgent: target.agentId, victimTeam: target.team, killerTeam: killer?.team || null, weaponId: opts.weaponId || null, abilityId: opts.abilityId || null, headshot: hs });
  if (mode.respawnEnabled) game.onActorDeathRespawn?.(target);
  else game.onRoundKill?.(target, killer);
}

export function spawnPickup(game, weaponId, mag, reserve, x, z, isSpike = false) {
  const obj = game.effects.addPickup(x, z, isSpike ? 0x35d7ff : (WEAPONS[weaponId]?.category === 'Sidearm' ? 0x9fd3ff : 0xffc36b), isSpike ? 'spike' : weaponId);
  const p = { weaponId, mag, reserve, x, z, obj };
  game.pickups.push(p);
  return p;
}

export function dropOrPickup(game, a) {
  if (!a.alive) return;
  // pickup nearest ground item first
  let near = null, nd = 2.4;
  for (const p of game.pickups) { const d = Math.hypot(p.x - a.x, p.z - a.z); if (d < nd) { nd = d; near = p; } }
  if (near) {
    if (near.weaponId === 'spike' && !a.hasSpike) { game.pickUpSpike(a, near); return; }
    if (near.weaponId && near.weaponId !== 'spike') {
      const w = WEAPONS[near.weaponId];
      if (w.category === 'Sidearm') {
        const old = a.inv.secondary; game.removePickup(near);
        if (old) spawnPickup(game, old, a.ammo.secondary.mag, a.ammo.secondary.reserve, a.x, a.z);
        a.inv.secondary = near.weaponId; a.owned.secondary = near.weaponId; a.ammo.secondary = { mag: near.mag, reserve: near.reserve };
        a.slot = 'secondary'; a.weaponId = near.weaponId; a.gun.equipRemaining = w.equipTime;
        if (a.isPlayer) { game.viewmodel.setWeapon(a.weaponId, { equip: true, equipDur: w.equipTime }); game.audio.weaponEquip(a.weaponId, { own: true }); }
      } else {
        const old = a.inv.primary, oldAm = a.ammo.primary; game.removePickup(near);
        if (old) spawnPickup(game, old, oldAm.mag, oldAm.reserve, a.x, a.z);
        a.inv.primary = near.weaponId; a.owned.primary = near.weaponId; a.ammo.primary = { mag: near.mag, reserve: near.reserve };
        a.slot = 'primary'; a.weaponId = near.weaponId; a.gun = a.gun; a.gun.equipRemaining = w.equipTime; a.gun.reloading = false; a.gun.adsT = 0; a.gun.resetSpray();
        if (a.isPlayer) { game.viewmodel.setWeapon(a.weaponId, { equip: true, equipDur: w.equipTime }); game.audio.weaponEquip(a.weaponId, { own: true }); }
      }
      if (a.isPlayer) game.audio.buy();
      return;
    }
  }
  if (a.inv.primary) {
    const id = a.inv.primary, am = a.ammo.primary;
    spawnPickup(game, id, am.mag, am.reserve, a.x + Math.sin(a.yaw) * -0.6, a.z + Math.cos(a.yaw) * -0.6);
    a.inv.primary = null; a.owned.primary = null; a.ammo.primary = { mag: 0, reserve: 0 };
    a.slot = 'secondary'; a.weaponId = a.inv.secondary; a.gun.resetSpray(); a.gun.reloading = false; a.gun.equipRemaining = WEAPONS[a.weaponId].equipTime;
    if (a.isPlayer) { game.viewmodel.setWeapon(a.weaponId, { equip: true, equipDur: 0.3 }); game.audio.weaponEquip(a.weaponId, { own: true }); game.addSoundRing(a.x, a.z, 32, 'drop'); }
  }
}

/** Deterministic first-shot debug probe used by verification (no game loop needed). */
export function previewSpread(a, weapon) {
  const speed = Math.hypot(a.vx, a.vz);
  const dead = a.onGround && inAccuracyDeadZone(speed, weapon.speed);
  const first = a.gun.shotsInSpray === 0;
  return { spreadDeg: first && dead ? 0 : (weapon.baseSpread + a.gun.bloom) * (speed > 0.275 * weapon.speed ? 1 + (speed / weapon.speed - 0.275) * weapon.moveSpread * 2.2 : 1), dead, accurate: dead || !first };
}
