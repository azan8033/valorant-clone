// URL deep-link state: ?mode=&map=&difficulty=&agent=&preset=&autostart=1&benchmark=low
const ALLOWED_MODES = ['unrated', 'competitive', 'swiftplay', 'spikerush', 'deathmatch', 'teamdeathmatch', 'escalation', 'custom', 'range'];
const ALLOWED_MAPS = ['ascent', 'bind', 'haven'];
const ALLOWED_AGENTS = ['duelist', 'controller', 'initiator', 'sentinel'];
const ALLOWED_PRESETS = ['potato', 'low', 'medium', 'high', 'ultra'];
const ALLOWED_BENCH = ['low', 'medium', 'high'];

function clampInt(v, def, min, max) {
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
}

export function parseUrlState(search = (typeof window !== 'undefined' ? window.location.search : '')) {
  const p = new URLSearchParams(search || '');
  const mode = (p.get('mode') || '').toLowerCase();
  const map = (p.get('map') || '').toLowerCase();
  const difficulty = p.get('difficulty');
  const agent = (p.get('agent') || '').toLowerCase();
  const preset = (p.get('preset') || '').toLowerCase();
  const benchmark = (p.get('benchmark') || '').toLowerCase();
  const autostart = p.get('autostart') === '1' || p.get('autostart') === 'true';
  return {
    mode: ALLOWED_MODES.includes(mode) ? mode : null,
    map: ALLOWED_MAPS.includes(map) ? map : null,
    difficulty: difficulty != null && difficulty !== '' ? clampInt(difficulty, null, 1, 6) : null,
    agent: ALLOWED_AGENTS.includes(agent) ? agent : null,
    preset: ALLOWED_PRESETS.includes(preset) ? preset : null,
    benchmark: ALLOWED_BENCH.includes(benchmark) ? benchmark : null,
    autostart,
  };
}

export function buildUrlState(state = {}) {
  const p = new URLSearchParams();
  if (state.mode) p.set('mode', state.mode);
  if (state.map) p.set('map', state.map);
  if (state.difficulty != null) p.set('difficulty', String(state.difficulty));
  if (state.agent) p.set('agent', state.agent);
  if (state.preset) p.set('preset', state.preset);
  if (state.benchmark) p.set('benchmark', state.benchmark);
  if (state.autostart) p.set('autostart', '1');
  const q = p.toString();
  return q ? `?${q}` : '';
}

export function isEmbedded() {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top || new URLSearchParams(window.location.search).get('embed') === '1';
  } catch {
    return true;
  }
}

export function hasDeepLink(state) {
  return Boolean(state && (state.mode || state.preset || state.benchmark || state.autostart));
}
