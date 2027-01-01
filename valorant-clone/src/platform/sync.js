// Offline-first sync outbox manager: queues matches, settings, and achievements in IndexedDB
// and flushes cleanly to Supabase Edge Functions when online.
import { enqueueOutbox, listOutbox, removeOutbox, bumpOutboxAttempt, saveLocalMatch } from './db.js';
import { isSupabaseConfigured, invokeFunction, ensureAnonymousSession } from './supabase.js';

const MAX_ATTEMPTS = 8;
let flushing = false;
let status = {
  state: 'offline', // 'offline' | 'local-only' | 'syncing' | 'synced' | 'error'
  pending: 0,
  lastSyncAt: null,
  lastError: null,
};
const listeners = new Set();

function emit() {
  for (const fn of listeners) {
    try { fn({ ...status }); } catch { /* ignore */ }
  }
}

export function onSyncStatus(fn) {
  listeners.add(fn);
  fn({ ...status });
  return () => listeners.delete(fn);
}

export function getSyncStatus() {
  return { ...status };
}

async function refreshPendingCount() {
  const items = await listOutbox();
  status.pending = items.length;
  emit();
  return items;
}

export async function queueMatchSync(summary, profile) {
  const record = {
    id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
    mode: summary.mode || summary.modeId || 'unrated',
    map: summary.map || summary.mapId || 'ascent',
    agent: summary.agent || summary.agentId || 'duelist',
    difficulty: Number(summary.difficultyTier ?? 2),
    scoreHome: Number(summary.scoreHome ?? summary.allyScore ?? 0),
    scoreAway: Number(summary.scoreAway ?? summary.enemyScore ?? 0),
    won: Boolean(summary.won),
    kills: Number(summary.kills ?? 0),
    deaths: Number(summary.deaths ?? 0),
    assists: Number(summary.assists ?? 0),
    headshots: Number(summary.headshots ?? 0),
    damage: Number(summary.damage ?? 0),
    plants: Number(summary.plants ?? 0),
    defuses: Number(summary.defuses ?? 0),
    durationSec: Number(summary.durationSec ?? 0),
    clientMatchId: summary.matchId || `cm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    displayName: String(profile?.name || 'Player').slice(0, 24),
  };
  await saveLocalMatch(record);
  await enqueueOutbox({ kind: 'match', payload: record });
  await refreshPendingCount();
  flushOutbox();
  return record;
}

export async function queueProfileSync(profile) {
  const payload = {
    displayName: String(profile?.name || 'Player').slice(0, 24),
    rankLabel: String(profile?.rank || 'GOLD I'),
    xp: Number(profile?.xp || 0),
    level: Number(profile?.level || 1),
    settings: profile?.settings || {},
    cosmetics: {
      gunBuddy: profile?.gunBuddy || null,
      skinTier: Number(profile?.skinTier || 1),
      meleeVariant: profile?.meleeVariant || 'knife',
    },
  };
  await enqueueOutbox({ kind: 'profile', id: 'profile-latest', payload });
  await refreshPendingCount();
  flushOutbox();
}

export async function queueAchievementClaim(achievementId) {
  await enqueueOutbox({ kind: 'achievement', id: `ach-${achievementId}`, payload: { achievementId } });
  await refreshPendingCount();
  flushOutbox();
}

export async function flushOutbox() {
  if (flushing) return;
  if (!isSupabaseConfigured()) {
    status.state = 'local-only';
    await refreshPendingCount();
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    status.state = 'offline';
    await refreshPendingCount();
    return;
  }
  const items = await listOutbox();
  status.pending = items.length;
  if (items.length === 0) {
    status.state = 'synced';
    emit();
    return;
  }
  flushing = true;
  status.state = 'syncing';
  emit();
  try {
    const session = await ensureAnonymousSession();
    if (!session) {
      status.state = 'offline';
      status.lastError = 'Anonymous cloud sign-in unavailable';
      return;
    }
    for (const item of items) {
      if ((item.attempts || 0) >= MAX_ATTEMPTS) {
        await removeOutbox(item.id);
        continue;
      }
      let res;
      if (item.kind === 'match') {
        res = await invokeFunction('submit-match', { method: 'POST', body: item.payload, requireAuth: true });
      } else if (item.kind === 'profile') {
        res = await invokeFunction('profile-sync', { method: 'POST', body: item.payload, requireAuth: true });
      } else if (item.kind === 'achievement') {
        res = await invokeFunction('claim-achievement', { method: 'POST', body: item.payload, requireAuth: true });
      } else {
        await removeOutbox(item.id);
        continue;
      }
      if (res.ok || (res.status && res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 401)) {
        await removeOutbox(item.id);
        if (!res.ok) status.lastError = res.error || null;
      } else {
        await bumpOutboxAttempt(item);
        status.lastError = res.error || 'Sync deferred';
        if (res.offline) break;
      }
    }
    const left = await listOutbox();
    status.pending = left.length;
    if (left.length === 0) {
      status.state = 'synced';
      status.lastSyncAt = Date.now();
      status.lastError = null;
    } else {
      status.state = navigator.onLine ? 'error' : 'offline';
    }
  } finally {
    flushing = false;
    emit();
  }
}

export function initSyncListeners() {
  if (typeof window === 'undefined') return;
  window.addEventListener('online', () => { flushOutbox(); });
  window.addEventListener('offline', () => { status.state = 'offline'; emit(); });
  refreshPendingCount().then(() => {
    if (isSupabaseConfigured() && navigator.onLine) flushOutbox();
    else if (!isSupabaseConfigured()) { status.state = 'local-only'; emit(); }
  });
}
