// Zero-dependency Supabase Auth + REST + Edge Functions client.
// Uses ONLY the public publishable key (never service_role or secret keys).
import { kvGet, kvSet } from './db.js';

const SUPABASE_URL = (import.meta.env?.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY = import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env?.VITE_SUPABASE_ANON_KEY || '';
const SESSION_KEY = 'vc.supabase.session.v1';

let cachedSession = null;
let sessionLoaded = false;

export function isSupabaseConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_KEY && /^https:\/\//.test(SUPABASE_URL) && !/service_role|sb_secret/i.test(SUPABASE_KEY));
}

export function getSupabaseConfig() {
  return {
    configured: isSupabaseConfigured(),
    url: SUPABASE_URL || null,
    keyPrefix: SUPABASE_KEY ? SUPABASE_KEY.slice(0, 14) + '…' : null,
  };
}

function getRedirectUrl() {
  if (typeof window === 'undefined') return '';
  const u = new URL(window.location.href);
  u.search = '';
  u.hash = '';
  // Trailing-slash rule for Supabase Auth redirect allow-lists
  if (!u.pathname.endsWith('/')) u.pathname += '/';
  return u.toString();
}

async function loadSession() {
  if (sessionLoaded) return cachedSession;
  sessionLoaded = true;
  cachedSession = await kvGet(SESSION_KEY);
  return cachedSession;
}

async function saveSession(session) {
  cachedSession = session;
  sessionLoaded = true;
  await kvSet(SESSION_KEY, session);
}

function baseHeaders(token = null) {
  const h = {
    apikey: SUPABASE_KEY,
    'Content-Type': 'application/json',
  };
  if (token) h.Authorization = `Bearer ${token}`;
  else if (SUPABASE_KEY && !SUPABASE_KEY.startsWith('sb_publishable_')) h.Authorization = `Bearer ${SUPABASE_KEY}`;
  return h;
}

export async function getSession() {
  if (!isSupabaseConfigured()) return null;
  const s = await loadSession();
  if (!s || !s.access_token) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (s.expires_at && s.expires_at - 60 < nowSec && s.refresh_token) {
    return await refreshSession(s.refresh_token);
  }
  return s;
}

export async function refreshSession(refreshToken) {
  if (!isSupabaseConfigured() || !refreshToken) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: baseHeaders(),
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
      user: data.user || null,
    };
    await saveSession(session);
    return session;
  } catch {
    return null;
  }
}

export async function ensureAnonymousSession() {
  if (!isSupabaseConfigured()) return null;
  const existing = await getSession();
  if (existing) return existing;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
      method: 'POST',
      headers: baseHeaders(),
      body: JSON.stringify({ data: { source: 'valorant-clone-web' } }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data.access_token) return null;
    const session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
      user: data.user || null,
    };
    await saveSession(session);
    return session;
  } catch {
    return null;
  }
}

export async function signInWithEmailOtp(email) {
  if (!isSupabaseConfigured()) return { ok: false, error: 'Cloud sync not configured.' };
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/otp`, {
      method: 'POST',
      headers: baseHeaders(),
      body: JSON.stringify({
        email: String(email || '').trim(),
        create_user: true,
        options: { emailRedirectTo: getRedirectUrl() },
      }),
    });
    if (!res.ok) {
      const txt = await res.text();
      return { ok: false, error: txt || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message || 'Network error' };
  }
}

export async function signOut() {
  const s = await loadSession();
  if (isSupabaseConfigured() && s?.access_token) {
    try {
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: 'POST',
        headers: baseHeaders(s.access_token),
      });
    } catch { /* ignore */ }
  }
  await saveSession(null);
}

export async function consumeAuthHashFromUrl() {
  if (typeof window === 'undefined' || !window.location.hash) return null;
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash.includes('access_token=')) return null;
  const params = new URLSearchParams(hash);
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  const expires_in = Number(params.get('expires_in') || 3600);
  if (!access_token) return null;
  let user = null;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: baseHeaders(access_token) });
    if (res.ok) user = await res.json();
  } catch { /* ignore */ }
  const session = {
    access_token,
    refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + expires_in,
    user,
  };
  await saveSession(session);
  try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch { /* ignore */ }
  return session;
}

export async function invokeFunction(slug, { method = 'POST', body = null, requireAuth = false } = {}) {
  if (!isSupabaseConfigured()) return { ok: false, offline: true, error: 'Supabase not configured' };
  let session = await getSession();
  if (!session && requireAuth) session = await ensureAnonymousSession();
  if (!session && requireAuth) return { ok: false, offline: true, error: 'No auth session' };
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/${encodeURIComponent(slug)}`, {
      method,
      headers: baseHeaders(session?.access_token || null),
      body: body != null && method !== 'GET' ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) return { ok: false, status: res.status, error: data?.error || text || `HTTP ${res.status}`, data };
    return { ok: true, status: res.status, data };
  } catch (e) {
    return { ok: false, offline: true, error: e.message || 'Network unavailable' };
  }
}

export async function fetchLeaderboard({ mode = 'unrated', limit = 25, offset = 0 } = {}) {
  return invokeFunction(`leaderboard-page?mode=${encodeURIComponent(mode)}&limit=${limit}&offset=${offset}`, {
    method: 'GET',
    requireAuth: false,
  });
}
