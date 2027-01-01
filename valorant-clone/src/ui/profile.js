// Local profile, rank ladder, progression and cosmetics unlocks.
const KEY = 'valorant-clone-profile-v1';
export const RANKS = ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ascendant', 'Immortal', 'Radiant'];
const ROMAN = ['I', 'II', 'III'];
export const DEFAULT_BINDS = { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', crouch: 'ControlLeft', walk: 'ShiftLeft', reload: 'KeyR', use: 'Digit4', drop: 'KeyG', buy: 'KeyB', scoreboard: 'Tab', inspect: 'KeyI', abilityQ: 'KeyQ', abilityE: 'KeyE', abilityC: 'KeyC', abilityX: 'KeyX' };
export const BIND_LABELS = { forward: 'Move Forward', back: 'Move Back', left: 'Move Left', right: 'Move Right', jump: 'Jump', crouch: 'Crouch', walk: 'Walk (silent)', reload: 'Reload', use: 'Plant / Defuse (hold)', drop: 'Drop / Pickup', buy: 'Buy Menu', scoreboard: 'Scoreboard', inspect: 'Inspect / Stance', abilityQ: 'Ability Q', abilityE: 'Ability E (signature)', abilityC: 'Ability C', abilityX: 'Ability X (ultimate)' };

export const DEFAULT_SETTINGS = {
  sensitivity: 0.35, dpi: 800, adsSens: 0.85, fovLocked: 103, invertY: false,
  master: 0.8, sfx: 0.9, ambience: 0.35, voice: 0.85, music: 0.25,
  preset: 'high', renderScale: 1, shadows: 2, shadowSize: 1536, bloom: true, bloomStrength: 0.32, ssao: false, fxaa: true, fog: true,
  grain: false, chroma: false, vignette: true, lut: true, envIntensity: 0.5, dynamicRes: true, aaMode: 'fxaa',
  motionBlur: false, dof: false, fpsCap: 0, vsync: true, showFps: false,
  crosshair: { color: '#7dffb2', size: 6, thickness: 2, gap: 4, outline: true, dot: true, dynamic: true },
  uiScale: 1, hudOpacity: 1, colorblind: 'none', reducedMotion: false, captions: false,
  binds: { ...DEFAULT_BINDS },
};

export function defaultProfile() {
  return {
    name: 'Player', mmr: 600, xp: 0, matches: 0, wins: 0, kills: 0, deaths: 0, assists: 0,
    agentStats: {}, mapStats: {}, gunBuddy: null, skinTier: 1, meleeVariant: 'knife', lastFlow: { modeId: 'unrated', mapId: 'ascent', difficultyTier: 2, agentId: 'duelist' },
    settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
  };
}

export function loadProfile() {
  const base = defaultProfile();
  try {
    const raw = localStorage.getItem(KEY); if (!raw) return base;
    const p = JSON.parse(raw);
    const merged = { ...base, ...p, settings: { ...DEFAULT_SETTINGS, ...(p.settings || {}), crosshair: { ...DEFAULT_SETTINGS.crosshair, ...(p.settings?.crosshair || {}) }, binds: { ...DEFAULT_BINDS, ...(p.settings?.binds || {}) } } };
    if (p.lastFlow) merged.lastFlow = { ...base.lastFlow, ...p.lastFlow };
    return merged;
  } catch (e) { return base; }
}
export function saveProfile(profile) { try { localStorage.setItem(KEY, JSON.stringify(profile)); } catch (e) { /* storage disabled */ } }
export function resetProfile() { const p = defaultProfile(); saveProfile(p); return p; }

export function rankFromMmr(mmr) {
  const m = Math.max(0, Math.min(2699, Math.round(mmr || 0)));
  const idx = Math.floor(m / 100); const tier = RANKS[Math.floor(idx / 3)]; const div = (idx % 3) + 1;
  return { idx, tier, div, label: tier + ' ' + ROMAN[div - 1], short: tier.slice(0, 3).toUpperCase() + ' ' + ROMAN[div - 1], color: ['#8d9aa8', '#b98a63', '#b8c4d0', '#ffd166', '#5fe0d0', '#7fb8ff', '#63d68a', '#ff7d7d', '#ffe9a8'][Math.floor(idx / 3)] };
}
export function levelFromXp(xp) { const lvl = 1 + Math.floor((xp || 0) / 1000); return { level: lvl, into: (xp || 0) % 1000, need: 1000 }; }
export function unlocksForLevel(level) {
  return [
    { level: 2, id: 'buddy:gem', label: 'Gem gun buddy', type: 'buddy' },
    { level: 3, id: 'tier:2', label: 'Skin Tier 2 — dark alloy + glow', type: 'tier' },
    { level: 4, id: 'melee:katana', label: 'Kurogane Katana stance (inspect toggles)', type: 'melee' },
    { level: 5, id: 'buddy:ember', label: 'Ember gun buddy', type: 'buddy' },
    { level: 7, id: 'tier:3', label: 'Skin Tier 3 — full VFX rails', type: 'tier' },
  ].map(u => ({ ...u, unlocked: level >= u.level }));
}

export function computeRankDelta(summary, profile) {
  if (!summary.isRanked) return 0;
  const me = summary.playerRow; let d;
  if (summary.homeWon) { d = 20 + (summary.mvp?.isPlayer ? 6 : 0) + (me && me.kills >= 15 ? 4 : 0); if (me && me.deaths >= 15) d -= 3; }
  else { d = -(16 + (me && me.kills <= 5 ? 4 : 0)); if (summary.mvp?.isPlayer) d += 5; }
  // MMR-scaled: higher MMR gains less per win and loses more per loss
  const scale = 1 - Math.min(0.35, (profile.mmr / 2700) * 0.35);
  d = Math.round(d * (d > 0 ? scale : (2 - scale)));
  return Math.max(-40, Math.min(40, d));
}

/** Update the stored profile after a match. Returns delta info for the post-match screen. */
export function applyMatch(profile, summary) {
  const beforeRank = rankFromMmr(profile.mmr), beforeXp = profile.xp, beforeLvl = levelFromXp(profile.xp);
  const me = summary.playerRow;
  profile.matches++; if (summary.homeWon) profile.wins++;
  if (me) {
    profile.kills += me.kills; profile.deaths += me.deaths; profile.assists += me.assists;
    const a = profile.agentStats[me.agentId] || (profile.agentStats[me.agentId] = { matches: 0, wins: 0, kills: 0, deaths: 0, assists: 0, name: me.agentName });
    a.matches++; if (summary.homeWon) a.wins++; a.kills += me.kills; a.deaths += me.deaths; a.assists += me.assists; a.name = me.agentName;
  }
  const ms = profile.mapStats[summary.mapId] || (profile.mapStats[summary.mapId] = { matches: 0, wins: 0, name: summary.mapName });
  ms.matches++; if (summary.homeWon) ms.wins++; ms.name = summary.mapName;
  const delta = computeRankDelta(summary, profile);
  const beforeMmr = profile.mmr; profile.mmr = Math.max(0, Math.min(2699, profile.mmr + delta));
  const gained = (summary.modeId === 'range' ? 0 : (summary.homeWon ? 300 : 150)) + (me ? me.kills * 8 : 0) + (summary.mvp?.isPlayer ? 100 : 0);
  profile.xp = (profile.xp || 0) + gained;
  const afterRank = rankFromMmr(profile.mmr), afterLvl = levelFromXp(profile.xp);
  const newlyUnlocked = unlocksForLevel(afterLvl.level).filter(u => u.unlocked && u.level > beforeLvl.level);
  saveProfile(profile);
  return { rankBefore: beforeRank, rankAfter: afterRank, delta, mmrBefore: beforeMmr, mmrAfter: profile.mmr, xpGained: gained, levelBefore: beforeLvl.level, levelAfter: afterLvl.level, newlyUnlocked };
}

export function validKeyName(code) {
  return (code || '').replace('Key', '').replace('Digit', '').replace('Arrow', '').replace('ControlLeft', 'L-CTRL').replace('ControlRight', 'R-CTRL').replace('ShiftLeft', 'L-SHIFT').replace('ShiftRight', 'R-SHIFT').replace('Space', 'SPACE').toUpperCase();
}
