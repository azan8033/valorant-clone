import { MOVE, decelSpeed } from './movement.js';

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

/** Slide an actor circle out of every blocking AABB. Zeroes inward velocity. */
export function collideActor(world, a, includeBarriers = true) {
  const solids = world.solidsNow(includeBarriers), r = MOVE.radius, minY = a.y + MOVE.stepHeight, maxY = a.y + a.height - 0.04;
  let hit = false;
  for (let iter = 0; iter < 2; iter++) {
    for (let i = 0; i < solids.length; i++) {
      const s = solids[i];
      if (s.y2 <= minY || s.y1 >= maxY) continue;
      const cx = clamp(a.x, s.x1, s.x2), cz = clamp(a.z, s.z1, s.z2);
      let dx = a.x - cx, dz = a.z - cz; let d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      hit = true;
      let nx, nz, push;
      if (d2 < 1e-9) {
        // Centre is inside the box: push out along the nearest face.
        const px1 = a.x - s.x1, px2 = s.x2 - a.x, pz1 = a.z - s.z1, pz2 = s.z2 - a.z;
        const m = Math.min(px1, px2, pz1, pz2);
        if (m === px1) { nx = -1; nz = 0; push = px1 + r; } else if (m === px2) { nx = 1; nz = 0; push = px2 + r; } else if (m === pz1) { nx = 0; nz = -1; push = pz1 + r; } else { nx = 0; nz = 1; push = pz2 + r; }
      } else {
        const d = Math.sqrt(d2); nx = dx / d; nz = dz / d; push = r - d;
      }
      a.x += nx * push; a.z += nz * push;
      const vn = a.vx * nx + a.vz * nz;
      if (vn < 0) { a.vx -= vn * nx; a.vz -= vn * nz; }
      const inN = (a.inputVel.x * nx + a.inputVel.z * nz);
      if (inN < 0) { a.inputVel.x -= inN * nx; a.inputVel.z -= inN * nz; }
    }
  }
  return hit;
}

/**
 * Fixed-step movement. Reads actor.input and status, writes pos/vel.
 * Horizontal speed follows: active input accelerates at 70 m/s^2; after release,
 * velocity follows v(t) = A e^(-3.3 t) - 28.6 t along the original direction.
 */
export function stepActorMovement(game, a, dt) {
  if (!a.alive) return;
  const now = game.time;
  const stunned = now < a.status.stunUntil;
  const rooted = stunned || a.planting || a.defusing;
  a.rooted = rooted;
  const inp = a.input;
  const wasGround = a.onGround;

  // crouch interpolation
  const wantCrouch = !!(inp.crouch && !stunned) && a.onGround;
  a.crouching = wantCrouch;
  a.crouchT = clamp(a.crouchT + clamp((wantCrouch ? 1 : 0) - a.crouchT, -dt * 8, dt * 8), 0, 1);

  // weapon-gated speed caps
  const w = a.weapon;
  let maxSpeed = w.speed || 5.4;
  if (inp.walk) maxSpeed *= MOVE.walkFrac;
  maxSpeed *= 1 - (1 - MOVE.crouchFrac) * a.crouchT;
  if (a.gun.adsT > 0.01) maxSpeed *= 1 - (1 - 0.76) * a.gun.adsT;
  if (now < a.status.stimUntil) maxSpeed *= 1.15;
  if (now < a.status.slowUntil) maxSpeed *= 0.55;
  if (stunned) maxSpeed = 0;

  let wx = inp.wishX, wz = inp.wishZ; const wl = Math.hypot(wx, wz);
  if (wl > 1) { wx /= wl; wz /= wl; }
  const hasWish = wl > 0.02 && !rooted;
  const iv = a.inputVel, dc = a.decel;

  if (rooted) { iv.x = 0; iv.z = 0; dc.active = false; }

  if (hasWish) {
    const tx = wx * maxSpeed, tz = wz * maxSpeed;
    const accel = (a.onGround ? MOVE.accel : MOVE.accel * MOVE.airControl) * dt;
    const dx = tx - iv.x, dz = tz - iv.z, dl = Math.hypot(dx, dz);
    if (dl <= accel) { iv.x = tx; iv.z = tz; }
    else { iv.x += dx / dl * accel; iv.z += dz / dl * accel; }
  } else if (!rooted) {
    const curSpeed = Math.hypot(iv.x + (dc.active ? decelSpeed(dc.A, dc.t) * dc.dx : 0), iv.z + (dc.active ? decelSpeed(dc.A, dc.t) * dc.dz : 0));
    if (!dc.active && curSpeed > 0.02) {
      dc.active = true; dc.t = 0; dc.A = curSpeed; dc.dx = (iv.x + (dc.active ? 0 : 0)) / Math.max(curSpeed, 1e-6); dc.dz = iv.z / Math.max(curSpeed, 1e-6);
      // direction from total velocity (iv is the only moving part when decel was inactive)
      iv.x = 0; iv.z = 0;
    } else if (!dc.active) { iv.x = 0; iv.z = 0; }
  }

  // advance release deceleration
  let dvx = 0, dvz = 0;
  if (dc.active) {
    dc.t += dt;
    let mag;
    if (a.onGround) mag = decelSpeed(dc.A, dc.t);
    else mag = Math.min(decelSpeed(dc.A, dc.t), dc.A);
    if (mag <= 0.0001) { dc.active = false; mag = 0; }
    dvx = mag * dc.dx; dvz = mag * dc.dz;
  }
  let vx = iv.x + dvx, vz = iv.z + dvz;
  // hard envelope at the current allowed speed (walk/crouch/ADS caps also limit residual decel velocity)
  const sp = Math.hypot(vx, vz);
  if (sp > maxSpeed && sp > 0.0001) { const k = maxSpeed / sp; vx *= k; vz *= k; if (iv.x * vx + iv.z * vz > 0 && Math.abs(iv.x) + Math.abs(iv.z) > 0) { const ik = Math.min(1, maxSpeed / Math.max(1e-6, Math.hypot(iv.x, iv.z))); iv.x *= ik; iv.z *= ik; } }

  // jump: edge -> buffer, coyote time, air control
  if (inp.jump && !a.jumpHeld) a.jumpBuffer = MOVE.jumpBuffer;
  a.jumpHeld = !!inp.jump;
  if (a.onGround) a.coyote = MOVE.coyoteTime; else a.coyote = Math.max(0, a.coyote - dt);
  a.jumpBuffer = Math.max(0, a.jumpBuffer - dt);
  if (a.jumpBuffer > 0 && a.coyote > 0 && !rooted) {
    a.vy = MOVE.jumpVel; a.onGround = false; a.coyote = 0; a.jumpBuffer = 0;
    game.emitSound({ type: 'jump', pos: { x: a.x, y: a.y + 1, z: a.z }, radius: 12, team: a.team, actorId: a.id });
    if (a.isPlayer) game.audio.jump({ own: true });
  }

  // vertical integration (flat playable floor at y = 0)
  if (!a.onGround) {
    a.vy -= MOVE.gravity * dt; a.y += a.vy * dt;
    if (a.y <= 0) {
      const impact = -a.vy; a.y = 0; a.vy = 0; a.onGround = true;
      if (!wasGround) {
        const strength = clamp(impact / 8, 0.4, 1.4);
        if (a.isPlayer) game.audio.land({ own: true, strength });
        game.emitSound({ type: 'land', pos: { x: a.x, y: 0.4, z: a.z }, radius: 16, team: a.team, actorId: a.id });
        if (a.isPlayer) game.addSoundRing(a.x, a.z, 32, 'land');
      }
    }
  } else { a.y = 0; a.vy = 0; }

  if (!rooted) {
    a.vx = vx; a.vz = vz;
    a.x += vx * dt; a.z += vz * dt;
    collideActor(game.world, a, true);
    // do not allow leaving the map rectangle by more than a hair
    const B = game.world.map.bounds;
    a.x = clamp(a.x, B.x1 + MOVE.radius, B.x2 - MOVE.radius); a.z = clamp(a.z, B.z1 + MOVE.radius, B.z2 - MOVE.radius);
  } else { a.vx = 0; a.vz = 0; }

  // footsteps: one step per 1.8 m; walking and crouch-walking are silent
  const spd = Math.hypot(a.vx, a.vz);
  if (a.onGround && spd > 0.25 && hasWish) {
    a.stepDist += spd * dt;
    if (a.stepDist >= 1.8) {
      a.stepDist -= 1.8;
      const kind = (inp.walk || a.crouchT > 0.55) ? 'walk' : 'run';
      const audible = kind === 'run';
      if (audible) {
        if (a.isPlayer) game.audio.footstep({ kind, own: true, speed: spd, weapon: a.weaponId });
        game.emitSound({ type: 'footstep', pos: { x: a.x, y: 0.2, z: a.z }, radius: 20, team: a.team, actorId: a.id });
        if (a.isPlayer) game.addSoundRing(a.x, a.z, 32, 'run');
      } else if (a.isPlayer) game.audio.footstep({ kind, own: true, speed: spd });
    }
  }
}

/** Smallest positive t where a ray from origin along dir enters an actor's hitbox.
 *  Returns { t, zone } or null. Actor hitboxes: head sphere, torso box, legs box. */
export function rayActor(ox, oy, oz, dx, dy, dz, a, maxDist = 300) {
  if (!a.alive) return null;
  const crouch = a.crouchT;
  const yBase = a.y;
  const headY = yBase + (MOVE.standEye - 0.06) - crouch * (MOVE.standEye - MOVE.crouchEye);
  const rHead = 0.19 + 0.02 * (1 - crouch);
  // head sphere
  const hx = a.x - ox, hy = headY - oy, hz = a.z - oz;
  const tca = hx * dx + hy * dy + hz * dz;
  let headT = Infinity;
  if (tca > 0) {
    const d2 = hx * hx + hy * hy + hz * hz - tca * tca;
    if (d2 <= rHead * rHead) { const thc = Math.sqrt(rHead * rHead - d2); headT = Math.max(0, tca - thc); }
  }
  // torso + legs AABBs (slightly narrower than the model)
  const half = 0.27 - 0.03 * crouch;
  const top = yBase + 1.47 - crouch * 0.45, split = yBase + 0.82 - crouch * 0.25;
  const boxes = [
    { x1: a.x - half, x2: a.x + half, z1: a.z - 0.24, z2: a.z + 0.24, y1: split, y2: top, zone: 'body' },
    { x1: a.x - half + 0.02, x2: a.x + half - 0.02, z1: a.z - 0.22, z2: a.z + 0.22, y1: yBase + 0.02, y2: split, zone: 'legs' }
  ];
  let best = null;
  if (headT <= maxDist) best = { t: headT, zone: 'head' };
  for (const b of boxes) {
    let tmin = 0, tmax = maxDist, ok = true;
    for (let k = 0; k < 3 && ok; k++) {
      const o = k === 0 ? ox : k === 1 ? oy : oz, d = k === 0 ? dx : k === 1 ? dy : dz;
      const lo = k === 0 ? b.x1 : k === 1 ? b.y1 : b.z1, hi = k === 0 ? b.x2 : k === 1 ? b.y2 : b.z2;
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) ok = false; continue; }
      let t1 = (lo - o) / d, t2 = (hi - o) / d; if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
      if (t1 > tmin) tmin = t1; if (t2 < tmax) tmax = t2; if (tmin > tmax) ok = false;
    }
    if (ok && tmin >= 0 && (!best || tmin < best.t)) best = { t: tmin, zone: b.zone };
  }
  return best;
}
