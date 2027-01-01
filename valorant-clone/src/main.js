import { Game } from './game/game.js';
import { loadProfile, saveProfile, resetProfile } from './ui/profile.js';
import { UI } from './ui/ui.js';
import { mountErrorBoundary, checkBrowserCapabilities } from './platform/errors.js';
import { parseUrlState, hasDeepLink, buildUrlState } from './platform/urlState.js';
import { detectHardware } from './platform/hardware.js';
import { LowBenchmark, createDebugOverlay } from './platform/benchmark.js';
import { initSyncListeners, onSyncStatus, flushOutbox, queueMatchSync } from './platform/sync.js';
import { consumeAuthHashFromUrl, isSupabaseConfigured } from './platform/supabase.js';
import { isCoarsePointer, bindVisibilityAutoPause, bindBeforeUnloadConfirm } from './platform/inputExtras.js';

mountErrorBoundary();
const caps = checkBrowserCapabilities();
window.__vcCaps = caps;

// Optional OAuth/OTP hash token handoff (trailing-slash redirect target).
consumeAuthHashFromUrl().catch(() => {});

// URL deep-link state: ?mode=&map=&difficulty=&agent=&preset=&autostart=1&benchmark=low
const urlState = parseUrlState();
window.__vcUrl = urlState;

let profile = loadProfile();

// Apply URL preset / benchmark preset before the first frame so low-end hardware starts cheap.
const benchmarkPreset = urlState.benchmark ? { low: 'low', medium: 'medium', high: 'high' }[urlState.benchmark] : null;
if (urlState.preset) profile.settings.preset = urlState.preset;
if (benchmarkPreset) profile.settings.preset = benchmarkPreset;
if (urlState.preset || benchmarkPreset) saveProfile(profile);

const hardware = detectHardware(urlState.preset || benchmarkPreset || null);
window.__vcHardware = hardware;
const canvas = document.getElementById('game-canvas');
const debugOverlay = createDebugOverlay();
let benchmark = null;
let perfNoticeTimer = 0;

function showPerfNotice(notice) {
  const el = document.getElementById('perf-notice');
  if (!el) return;
  clearTimeout(perfNoticeTimer);
  if (!notice?.fallbackActive) { el.classList.add('hidden'); return; }
  el.textContent = `LOW PERFORMANCE (${Math.round(notice.fps || 0)} FPS) — 64 Hz FALLBACK ACTIVE · ENABLE ?preset=low OR CLOSE OTHER TABS`;
  el.classList.remove('hidden');
  perfNoticeTimer = setTimeout(() => el.classList.add('hidden'), 9000);
}

function disposeGame() {
  if (!game) return;
  try { game.dispose(); } catch (e) { /* ignore */ }
  game = null; window.__game = null;
  if (debugOverlay.visible) debugOverlay.setVisible(false);
}

const api = {
  getGame: () => game,
  getProfile: () => profile,
  getUrlState: () => urlState,
  getHardwareInfo: () => hardware,
  saveProfile: () => saveProfile(profile),
  resetProfile: () => { profile = resetProfile(); window.__profile = profile; return profile; },
  applyGraphics: (gr) => { if (game) game.applyGraphics(gr); },
  releasePointer: () => { try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* ignore */ } },
  exitGame: () => { disposeGame(); window.__ui?.hud?.detach(); },
  startGame: (flow) => {
    disposeGame();
    try {
      if (!flow || !flow.modeId) throw new Error('Cannot start a match without a mode.');
      if (!flow.mapId) throw new Error('Cannot start a match without a map.');
      const opts = {
        modeId: flow.modeId, custom: flow.custom || null, mapId: flow.mapId, difficultyTier: flow.difficultyTier ?? 2,
        agentId: flow.agentId || 'duelist', side: flow.side || 'attack',
        settings: JSON.parse(JSON.stringify(profile.settings)),
        profile: { name: profile.name, gunBuddy: profile.gunBuddy || null, skinTier: profile.skinTier || 1, meleeVariant: profile.meleeVariant || 'knife' },
        hardwareProfile: hardware.profile,
        tickRateHz: benchmarkPreset === 'low' ? 64 : hardware.tickRateHz,
        startRenderScale: hardware.profile.renderScale,
        seed: (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0,
        onUiEvent: (type, data) => { ui.hud.onEvent(type, data); },
        onFrame: (dt) => { ui.hud.frame(dt); ui.onFrame(dt); },
        onBuyKey: () => { ui.hud.toggleBuy(); },
        onEscape: () => { ui.onEscape(); },
        onPerfNotice: showPerfNotice,
        onMatchEnd: (summary) => { ui.showPost(summary); },
      };
      game = new Game(canvas, opts);
      window.__game = game;
      ui.enterGame(flow, game);
      setTimeout(() => flushOutbox(), 1200);
    } catch (err) {
      console.error('Failed to start match:', err);
      document.getElementById('loading').classList.add('hidden');
      document.getElementById('loading-text').textContent = 'FAILED TO START: ' + (err?.message || err);
      document.getElementById('loading').classList.remove('hidden');
      throw err;
    }
  },
};

const ui = new UI(api);
window.__ui = ui; window.__profile = profile;
window.__vc = { version: '1.1', get game() { return game; }, get profile() { return profile; } };

// Sync status badge
const syncBadge = document.getElementById('sync-badge');
onSyncStatus((s) => {
  if (!syncBadge) return;
  const label = { 'local-only': 'LOCAL ONLY', offline: `OFFLINE${s.pending ? ' · ' + s.pending : ''}`, syncing: 'SYNCING…', synced: 'SYNCED', error: `PENDING ${s.pending}` }[s.state] || 'LOCAL ONLY';
  syncBadge.textContent = label;
  syncBadge.dataset.state = s.state;
});
initSyncListeners();

// Low-end benchmark mode (?benchmark=low)
if (urlState.benchmark) {
  benchmark = new LowBenchmark(urlState.benchmark);
  benchmark.start();
  window.__vcBenchmark = benchmark;
}

// Visibility auto-pause during a live match
bindVisibilityAutoPause(() => {
  const g = api.getGame();
  if (g && !g.paused && !g.ended && ui.inGame) ui.pause();
});

// Before-unload confirmation during an active match
bindBeforeUnloadConfirm(() => {
  const g = api.getGame();
  return Boolean(g && !g.ended && ui.inGame);
});

// Coarse-pointer touch fallback: show touch controls in-game
if (isCoarsePointer()) {
  const tc = document.getElementById('touch-controls');
  if (tc) tc.classList.remove('hidden');
}

// Per-frame debug overlay (toggled by F3 via game.settings.showFps)
const origFrame = ui.onFrame.bind(ui);
ui.onFrame = (dt) => {
  origFrame(dt);
  const g = api.getGame();
  if (!g) return;
  const showDebug = Boolean(g.settings?.showFps);
  if (showDebug !== debugOverlay.visible) debugOverlay.setVisible(showDebug);
  if (showDebug) {
    const p = g.player;
    debugOverlay.update({
      fps: g.metrics?.fps, p95Ms: g.governor?.p95Ms, tickRateHz: g.tickRateHz,
      renderScale: g.dynScale, profileId: hardware.profile.id,
      gpu: hardware.gpu.renderer, syncState: syncBadge?.dataset.state,
      pending: 0, pos: p ? `${p.x.toFixed(1)}, ${p.z.toFixed(1)}` : '-',
      entities: g.actors?.length || 0,
    });
  }
};

// Deep-link autostart / direct flow jump
if (hasDeepLink(urlState) && !urlState.benchmark) {
  const flow = ui.flow;
  if (urlState.mode && flow.modeId !== undefined) {
    flow.modeId = urlState.mode === 'tdm' ? 'tdm' : urlState.mode;
  }
  if (urlState.map) flow.mapId = urlState.map;
  if (urlState.difficulty != null) flow.difficultyTier = urlState.difficulty;
  if (urlState.agent) flow.agentId = urlState.agent;
  if (urlState.autostart && urlState.mode) {
    if (urlState.mode === 'range') { flow.modeId = 'range'; flow.mapId = 'ascent'; flow.difficultyTier = 2; ui.startMatch(); }
    else ui.startWithFlow({
      modeId: flow.modeId, mapId: flow.mapId || 'ascent', difficultyTier: flow.difficultyTier ?? 2,
      agentId: flow.agentId || 'duelist', side: flow.side || 'attack', custom: null,
    });
  } else if (urlState.mode) {
    ui.openMaps ? (flow.modeId === 'range' ? ui.startMatch() : ui.openMaps()) : ui.openModes();
  }
}
window.__vcBuildUrlState = buildUrlState;
window.__vcSupabase = { configured: isSupabaseConfigured() };

// PWA service worker registration (production build or preview, same-origin only)
if ('serviceWorker' in navigator && (import.meta.env.PROD || window.location.protocol === 'https:')) {
  window.addEventListener('load', () => {
    const swUrl = `${import.meta.env.BASE_URL || '/'}sw.js`.replace(/\/+/g, '/');
    navigator.serviceWorker.register(swUrl, { scope: import.meta.env.BASE_URL || '/' }).catch(() => { /* SW optional */ });
  });
}

// Expose queue helper for post-match UI/tests
window.__vcQueueMatch = (summary) => queueMatchSync(summary, profile);
