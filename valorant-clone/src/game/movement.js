// Movement constants and the exact deceleration / accuracy dead-zone model.

export const TICK_RATE = 128;
export const TICK_DT = 1 / TICK_RATE;            // 7.8125 ms per simulation tick
export const NET = Object.freeze({ TICK_DT, INFO_DELAY: 0.101, GRACE_MIN: 0.015, GRACE_MAX: 0.0379 });

export const MOVE = Object.freeze({
  radius: 0.36,
  standHeight: 1.8,
  crouchHeight: 1.22,
  standEye: 1.65,
  crouchEye: 1.12,
  jumpVel: 4.6,
  gravity: 14.0,
  coyoteTime: 0.1,
  jumpBuffer: 0.12,
  stepHeight: 0.45,
  deadZoneFrac: 0.275,
  walkFrac: 0.61,
  crouchFrac: 0.52,
  airControl: 0.35,
  accel: 70.0,
  decelK: 3.3,
  decelC: 28.6
});

export const WEAPON_SPEED = Object.freeze({
  rifle: 5.4, smg: 5.4, sniper: 5.4, shotgun: 5.4,
  sidearm: 5.73, melee: 6.73, objective: 6.73
});

/** Exponential deceleration curve: v(t) = A * e^(-3.3 t) - 28.6 t. */
export function decelSpeed(A, t) {
  if (t <= 0) return Math.max(0, A);
  return Math.max(0, A * Math.exp(-MOVE.decelK * t) - MOVE.decelC * t);
}

/** Time at which velocity crosses a target while releasing keys. */
export function decelTimeTo(A, target) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (decelSpeed(A, mid) > target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** 27.5 % dead-zone threshold for a given weapon-gated run speed. */
export function deadZoneSpeed(vmax) { return vmax * MOVE.deadZoneFrac; }

export function inAccuracyDeadZone(speed, vmax) { return speed < deadZoneSpeed(vmax) - 1e-9; }

/**
 * Client grace period for a clean direction swap without key overlap:
 * (4 * R_tick) + (2 * T_frame), clamped to [15 ms, 37.9 ms].
 */
export function inputGracePeriod(frameTime) {
  const R = TICK_DT;
  return Math.max(NET.GRACE_MIN, Math.min(NET.GRACE_MAX, 4 * R + 2 * frameTime));
}

export function yawPitchToForward(yaw, pitch, out = { x: 0, y: 0, z: 0 }) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw);
  out.x = -sy * cp; out.y = sp; out.z = -cy * cp;
  return out;
}

export function yawForward(yaw) { return { x: -Math.sin(yaw), z: -Math.cos(yaw) }; }
export function yawRight(yaw) { return { x: Math.cos(yaw), z: -Math.sin(yaw) }; }

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function approachAngle(cur, target, maxStep) {
  const d = wrapAngle(target - cur);
  if (Math.abs(d) <= maxStep) return target;
  return cur + Math.sign(d) * maxStep;
}
