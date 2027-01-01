// Browser input enhancements: gamepad polling, coarse-pointer touch fallback, visibility auto-pause, beforeunload guard.
let touchState = { active: false, moveX: 0, moveY: 0, firing: false, aiming: false };
const gamepadState = { connected: false, moveX: 0, moveY: 0, lookX: 0, lookY: 0, fire: false, aim: false, jump: false, crouch: false, reload: false, buy: false, interact: false };

export function isCoarsePointer() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(pointer: coarse)').matches;
}

export function isTouchDevice() {
  return typeof navigator !== 'undefined' && (('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0);
}

export function getTouchState() {
  return touchState;
}

export function setTouchState(patch) {
  Object.assign(touchState, patch);
}

export function pollGamepad() {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return gamepadState;
  let pads = [];
  try { pads = navigator.getGamepads() || []; } catch { pads = []; }
  const pad = Array.from(pads).find((p) => p && p.connected);
  if (!pad) {
    gamepadState.connected = false;
    gamepadState.moveX = 0; gamepadState.moveY = 0; gamepadState.lookX = 0; gamepadState.lookY = 0;
    gamepadState.fire = false; gamepadState.aim = false; gamepadState.jump = false; gamepadState.crouch = false; gamepadState.reload = false; gamepadState.buy = false; gamepadState.interact = false;
    return gamepadState;
  }
  const dz = (v) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84);
  const b = (i) => Boolean(pad.buttons?.[i]?.pressed);
  const ax0 = dz(pad.axes?.[0] || 0);
  const ax1 = dz(pad.axes?.[1] || 0);
  const ax2 = dz(pad.axes?.[2] || 0);
  const ax3 = dz(pad.axes?.[3] || 0);
  gamepadState.connected = true;
  gamepadState.moveX = ax0;
  gamepadState.moveY = -ax1;
  gamepadState.lookX = ax2;
  gamepadState.lookY = ax3;
  gamepadState.fire = b(7);
  gamepadState.aim = b(6);
  gamepadState.jump = b(0);
  gamepadState.crouch = b(1);
  gamepadState.reload = b(2);
  gamepadState.buy = b(3);
  gamepadState.interact = b(4);
  return gamepadState;
}

export function bindVisibilityAutoPause(onHidden, onVisible) {
  if (typeof document === 'undefined') return () => {};
  const handler = () => {
    if (document.hidden) { try { onHidden?.(); } catch { /* ignore */ } }
    else { try { onVisible?.(); } catch { /* ignore */ } }
  };
  document.addEventListener('visibilitychange', handler);
  return () => document.removeEventListener('visibilitychange', handler);
}

export function bindBeforeUnloadConfirm(shouldConfirm) {
  if (typeof window === 'undefined') return () => {};
  const handler = (e) => {
    if (!shouldConfirm()) return;
    e.preventDefault();
    e.returnValue = '';
    return '';
  };
  window.addEventListener('beforeunload', handler);
  return () => window.removeEventListener('beforeunload', handler);
}

export function triggerHaptic(pattern = 30) {
  try { navigator.vibrate?.(pattern); } catch { /* ignore */ }
}
