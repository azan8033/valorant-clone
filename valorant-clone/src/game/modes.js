import MODES_JSON from '../data/modes.json' with { type: 'json' };
import { WEAPONS, giveLoadout, makeAbilities } from './actors.js';

export const MODES_LIST = MODES_JSON.modes;
export const MODES_BY_ID = Object.fromEntries(MODES_LIST.map(m => [m.id, m]));

const REQUIRED = ['win_condition', 'round_timer', 'buy_phase', 'economy_enabled', 'spike_enabled', 'respawn_enabled', 'ability_rules', 'bot_team_size', 'max_rounds'];
const LEGACY_KEY = { win_condition: ['winCondition', 'roundsToWin', 'killLimit'], round_timer: ['roundTimer'], buy_phase: ['buyPhase'], economy_enabled: ['economyEnabled'], spike_enabled: ['spikeEnabled'], respawn_enabled: ['respawnEnabled'], ability_rules: ['abilityRules'], bot_team_size: ['enemyTeamSize', 'teamSize'], max_rounds: ['maxRounds'] };

/** Build a mode definition. Throws a descriptive error when a required field is missing. */
export function makeMode(id, custom = null) {
  const src = MODES_BY_ID[id];
  if (!src) throw new Error(`Unknown mode "${id}". Available modes: ${MODES_LIST.map(m => m.id).join(', ')}`);
  const mode = JSON.parse(JSON.stringify(src));
  for (const f of REQUIRED) {
    const ok = LEGACY_KEY[f].some(k => mode[k] !== undefined && mode[k] !== null);
    if (!ok) throw new Error(`Mode "${id}" is missing required field "${f}" (looked for ${LEGACY_KEY[f].join(', ')}).`);
  }
  mode.win_condition = mode.winCondition || mode.win_condition || (mode.killLimit ? `first to ${mode.killLimit} kills` : mode.timeLimit ? `timer ${mode.timeLimit}s` : `first to ${mode.roundsToWin} rounds`);
  mode.bot_team_size = mode.enemyTeamSize;
  mode.economyMultiplier = mode.economyMultiplier || 1;
  mode.abilityChargeMul = mode.abilityChargeMul || 1;

  if (id === 'custom') {
    const c = custom || {};
    const num = (v, name, lo, hi, def) => { const n = v === undefined || v === null || v === '' ? def : Number(v); if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`Custom Match: "${name}" must be a number between ${lo} and ${hi} (got ${v}).`); return n; };
    const bots = Math.round(num(c.botsPerTeam, 'botsPerTeam', 1, 5, 5));
    let rounds = Math.round(num(c.rounds, 'rounds', 1, 31, 25)); if (rounds % 2 === 0 && rounds !== 24) rounds = Math.min(31, rounds + 1);
    const econMul = num(c.economyMultiplier, 'economyMultiplier', 0.25, 3, 1);
    const abMul = num(c.abilityChargeMul, 'abilityChargeMul', 1, 3, 1);
    const spikeTimer = Math.round(num(c.spikeTimer, 'spikeTimer', 20, 90, 45));
    const buyPhase = Math.round(num(c.buyPhase, 'buyPhase', 0, 30, 15));
    const roundTimer = Math.round(num(c.roundTimer, 'roundTimer', 30, 180, 100));
    const timeLimit = Math.round(num(c.timeLimit, 'timeLimit', 0, 3600, 0));
    mode.customParams = { botsPerTeam: bots, rounds, economyMultiplier: econMul, abilityChargeMul: abMul, spikeTimer, buyPhase, roundTimer, timeLimit, difficulty: c.difficulty, side: c.side || 'attack' };
    mode.maxRounds = rounds; mode.roundsToWin = Math.ceil(rounds / 2); mode.sideSwapAfter = Math.floor(rounds / 2);
    mode.overtime = false; mode.enemyTeamSize = bots; mode.playerTeamSize = bots; mode.teamSize = bots;
    mode.economyMultiplier = econMul; mode.abilityChargeMul = abMul; mode.spikeTimer = spikeTimer; mode.buyPhase = buyPhase; mode.roundTimer = roundTimer; mode.timeLimit = timeLimit;
    mode.economyEnabled = c.economyEnabled !== false; mode.spikeEnabled = c.spikeEnabled !== false; mode.noShields = !!c.noShields;
    mode.win_condition = `first to ${mode.roundsToWin} of ${rounds}`;
  }
  return mode;
}

// ---------------------------------------------------------------- mode rules (one subclass per mode family)
export class ModeRules {
  constructor(game, mode) { this.game = game; this.mode = mode; }
  get respawn() { return false; }
  get practice() { return false; }
  get ffa() { return false; }
  get scoreMode() { return 'rounds'; } // 'rounds' | 'kills' | 'ffa' | 'practice'
  setup() {}
  prepareRound() {}
  onLive() {}
  onKill(killer, target) {}
  onRoundTimeUp() { return { side: 'defense', reason: 'time' }; }
  checkMatchOver() {
    const g = this.game, m = this.mode, s = g.teamScore;
    const need = m.roundsToWin, opp = (id) => id === 'home' ? s.away : s.home;
    const ot = m.overtime && s.home >= need - 1 && s.away >= need - 1;
    for (const id of ['home', 'away']) {
      if (ot) { if (s[id] >= need && s[id] - opp(id) >= 2) return true; }
      else if (s[id] >= need) return true;
    }
    return false;
  }
  winner() {
    const s = this.game.teamScore;
    if (s.home === s.away) return null;
    return s.home > s.away ? 'home' : 'away';
  }
  scoreLabel() { return `${this.game.teamScore.home} — ${this.game.teamScore.away}`; }
}

export class StandardRules extends ModeRules {}

export class SpectateRules extends StandardRules {}

export class ReplicationRules extends StandardRules {}

export class CustomRules extends StandardRules {}

export class SwiftplayRules extends StandardRules {}

export class SpikeRushRules extends ModeRules {
  setup() { this.mode.roundsToWin = 4; }
  prepareRound() {
    const g = this.game, m = this.mode, round = g.roundNumber;
    g.spikeTimerThisRound = round <= (m.shortSpikeTimerRounds || 2) ? (m.shortSpikeTimer || 30) : (m.spikeTimer || 45);
    // Full buy every round: free rifle, Classic sidearm, no shields, no economy.
    const guns = ['vandal', 'phantom', 'spectre', 'guardian', 'bulldog'];
    for (const a of g.actors) {
      if (a.isRangeDummy) continue;
      const id = guns[(g.roundNumber + a.id) % guns.length];
      giveLoadout(a, id, null, m); a.armor = 0; a.shieldType = null; a.credits = 0;
    }
  }
}

export class EscalationRules extends ModeRules {
  setup() { this.mode.buyPhase = this.mode.buyPhase ?? 4; }
  prepareRound() {
    const g = this.game, ladder = this.mode.weaponLadder || ['classic', 'spectre', 'phantom', 'vandal', 'operator'], m = this.mode;
    for (const a of g.actors) {
      a.ladderIdx = 0;
      giveLoadout(a, ladder[0], null, m); a.armor = 0; a.shieldType = null;
    }
  }
  onKill(killer, target) {
    if (!killer) return;
    const g = this.game, ladder = this.mode.weaponLadder || ['classic', 'spectre', 'phantom', 'vandal', 'operator'];
    killer.ladderIdx = Math.min(ladder.length - 1, (killer.ladderIdx || 0) + 1);
    giveLoadout(killer, ladder[killer.ladderIdx], null, this.mode); killer.armor = 0; killer.shieldType = null;
    if (killer.isPlayer) { g.emitUi('weaponState', {}); g.emitUi('caption', { speaker: 'Range', text: 'Weapon upgraded: ' + WEAPONS[ladder[killer.ladderIdx]].name }); g.viewmodel.setWeapon(killer.weaponId, { equip: true, equipDur: 0.3 }); }
  }
}

export class DeathmatchRules extends ModeRules {
  get respawn() { return true; } get ffa() { return true; } get scoreMode() { return 'ffa'; }
  setup() {
    const g = this.game, m = this.mode;
    g.teamScore = { home: 0, away: 0 }; g.ffa = true;
  }
  prepareRound() {
    const g = this.game, m = this.mode, free = ['vandal', 'phantom', 'spectre', 'sheriff', 'guardian', 'bulldog', 'operator', 'warden'];
    for (const a of g.actors) {
      const id = free[Math.floor(g.rng() * free.length)];
      giveLoadout(a, id, 'heavy', m); a.armor = 0; a.shieldType = null; a.credits = 0;
    }
    g.roundTimeLeft = m.timeLimit || m.roundTimer || 600;
  }
  giveSpawnLoadout(a) {
    const g = this.game, free = ['vandal', 'phantom', 'spectre', 'sheriff', 'guardian', 'bulldog', 'operator', 'warden'];
    giveLoadout(a, free[Math.floor(g.rng() * free.length)], 'heavy', this.mode);
    a.armor = 0; a.shieldType = null;
  }
  checkMatchOver() { const m = this.mode, g = this.game; return g.actors.some(a => a.kills >= (m.killLimit || 30)) || g.roundTimeLeft <= 0; }
  winner() { const g = this.game, top = [...g.actors].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)[0]; if (top?.isPlayer) return 'home'; return 'away'; }
  mvp() { return [...this.game.actors].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)[0]; }
}

export class TeamDeathmatchRules extends ModeRules {
  get respawn() { return true; } get scoreMode() { return 'kills'; }
  setup() { this.game.teamKills = { home: 0, away: 0 }; }
  onKill(killer, target) {
    const g = this.game; if (!killer) return;
    const id = g.teamIdOf(killer); if (id) g.teamKills[id]++;
    g.teamScore[id] = g.teamKills[id];
  }
  prepareRound() {
    const g = this.game, m = this.mode;
    for (const a of g.actors) { if (!a.inv.primary) giveLoadout(a, 'phantom', null, m); a.armor = 0; a.shieldType = null; a.credits = 0; }
    g.roundTimeLeft = m.timeLimit || m.roundTimer || 600;
  }
  onKillScore(killer) {}
  checkMatchOver() { const g = this.game, m = this.mode; return Math.max(g.teamKills.home, g.teamKills.away) >= (m.killLimit || 50) || g.roundTimeLeft <= 0; }
  winner() { const g = this.game; return g.teamKills.home === g.teamKills.away ? null : (g.teamKills.home > g.teamKills.away ? 'home' : 'away'); }
  mvp() { return [...this.game.actors].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)[0]; }
}

export class RangeRules extends ModeRules {
  get respawn() { return true; } get practice() { return true; } get scoreMode() { return 'practice'; }
  setup() { this.game.rangeStats = { shots: 0, hits: 0, headshots: 0, kills: 0, headshotOnly: false, lastShotAt: 0, spray: 0 }; }
  prepareRound() {}
  checkMatchOver() { return false; }
  winner() { return null; }
}

const RULES = {
  Unrated: StandardRules, Competitive: StandardRules, Swiftplay: SwiftplayRules, Deathmatch: DeathmatchRules, TeamDeathmatch: TeamDeathmatchRules,
  SpikeRush: SpikeRushRules, Escalation: EscalationRules, Replication: ReplicationRules, BotsOnlySpectate: SpectateRules, TheRange: RangeRules, CustomMatch: CustomRules
};

export function makeRules(game, mode) {
  const C = RULES[mode.utility];
  if (!C) throw new Error(`Mode "${mode.id}" maps to unknown rules class "${mode.utility}".`);
  return new C(game, mode);
}

export { RULES };
