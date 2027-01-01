// MatchStateMachine: one place owns every round timer, barrier state and side flow.
// States: BUY_PHASE -> BARRIER_DROP -> LIVE -> SPIKE_PLANTED -> ROUND_END -> ECONOMY_UPDATE -> NEXT_ROUND.
import { makeAbilities } from './actors.js';

export class MatchStateMachine {
  constructor(game) {
    this.game = game; this.phase = 'INIT'; this.timeLeft = 0; this.roundTimeLeft = 0; this.spikeTimeLeft = 0;
    this.matchOver = false; this.overtime = false; this.roundLiveAt = 0; this.phaseSeq = 0;
  }

  snapshot() {
    return { phase: this.phase, timeLeft: Math.max(0, this.timeLeft), roundTimeLeft: Math.max(0, this.roundTimeLeft), spikeTimeLeft: Math.max(0, this.spikeTimeLeft), roundNumber: this.game.roundNumber, roundLiveAt: this.roundLiveAt };
  }

  setPhase(p, duration = 0) {
    this.phase = p; this.timeLeft = duration; this.phaseSeq++;
    if (p === 'BUY_PHASE') this.game.world.setBarriers(true);
    if (p === 'BARRIER_DROP') this.game.world.setBarriers(false);
    if (p === 'LIVE' || p === 'SPIKE_PLANTED') this.game.world.setBarriers(false);
    this.game.emitUi('phase', this.snapshot());
  }

  start() {
    const g = this.game, m = g.mode;
    if (g.rules.practice) { this.setPhase('LIVE', 1e9); g.startPractice(); return; }
    if (g.rules.respawn) {
      // Respawn modes start directly in LIVE with no buy phase: initialise actors fully first.
      this.roundTimeLeft = m.timeLimit || m.roundTimer || 600;
      let homeIdx = 0, awayIdx = 0, ffaIdx = 0;
      for (const a of g.actors) {
        if (a.isRangeDummy) continue;
        a.resetRoundLoadout({ lost: false, mode: m });
        a.status = { blindUntil: 0, nearSightUntil: 0, stimUntil: 0, stunUntil: 0, slowUntil: 0, suppressUntil: 0 };
        if (g.rules.ffa) { const sp = g._randomSpawn(a, ffaIdx++); a.x = sp.x; a.z = sp.z; a.yaw = sp.yaw; a.y = 0; a.pitch = 0; }
        else { const idx = a.team === g.homeSide ? homeIdx++ : awayIdx++; const sp = g._teamSpawn(a.team, idx); a.x = sp.x; a.z = sp.z; a.yaw = sp.yaw; a.y = 0; a.pitch = 0; }
        makeAbilities(a, { free: true, mode: m }); a.credits = 0;
        if (a.bot) { a.bot.bought = false; a.bot.resetForRound(); }
      }
      g.rules.prepareRound();
      for (const a of g.actors) {
        if (a.isRangeDummy) continue;
        const ab = a.abilities;
        for (const slot of ['Q', 'E', 'C']) { const d = ab[slot]?.def; if (d) ab[slot].charges = d.maxCharges; }
      }
      this.setPhase('LIVE', this.roundTimeLeft); this.roundLiveAt = g.time;
      g.onLiveStart(true); return;
    }
    g.roundNumber = 1;
    g.beginRound();
  }

  /** Called at the end of Game.beginRound once actors are spawned. */
  beginRound() {
    const g = this.game, m = g.mode;
    this.matchOver = false;
    this.spikeTimeLeft = 0;
    if (m.buyPhase > 0) this.setPhase('BUY_PHASE', m.buyPhase);
    else this.setPhase('BARRIER_DROP', 0.35);
  }

  plantSpike(timeLeft) {
    if (this.phase !== 'LIVE') { this.game.emitUi('caption', { speaker: 'System', text: 'Spike can only be planted in a live round' }); return false; }
    this.spikeTimeLeft = timeLeft; this.setPhase('SPIKE_PLANTED', timeLeft);
    return true;
  }

  tick(dt) {
    const g = this.game, m = g.mode;
    switch (this.phase) {
      case 'BUY_PHASE':
        this.timeLeft -= dt;
        if (this.timeLeft <= 0) { this.timeLeft = 0; this.setPhase('BARRIER_DROP', 0.7); g.onBuyPhaseEnd(); }
        break;
      case 'BARRIER_DROP':
        this.timeLeft -= dt;
        if (this.timeLeft <= 0) {
          this.roundTimeLeft = m.roundTimer || 100; this.timeLeft = this.roundTimeLeft; this.roundLiveAt = g.time;
          this.setPhase('LIVE', this.roundTimeLeft); g.onLiveStart(false);
        }
        break;
      case 'LIVE':
        this.timeLeft -= dt; this.roundTimeLeft = Math.max(0, this.timeLeft); g.roundTimeLeft = this.roundTimeLeft;
        if (g.rules.respawn) {
          if (g.rules.practice) { /* The Range never ends. */ }
          else if (this.timeLeft <= 0 || g.rules.checkMatchOver()) { this.timeLeft = 0; this.finalize(); }
        } else if (this.timeLeft <= 0) {
          this.timeLeft = 0;
          const res = g.rules.onRoundTimeUp();
          if (res) g.endRound(res.side, res.reason);
        }
        break;
      case 'SPIKE_PLANTED':
        this.timeLeft -= dt; this.spikeTimeLeft = Math.max(0, this.timeLeft); g.spikeTimeLeft = this.spikeTimeLeft;
        if (this.timeLeft <= 0) { this.timeLeft = 0; g.detonateSpike(); }
        break;
      case 'ROUND_END':
        this.timeLeft -= dt;
        if (this.timeLeft <= 0) {
          if (this.matchOver) { this.finalize(); }
          else { this.setPhase('ECONOMY_UPDATE', 0.35); g.applyEconomyUpdate(); }
        }
        break;
      case 'ECONOMY_UPDATE':
        this.timeLeft -= dt;
        if (this.timeLeft <= 0) {
          g.advanceRound();
          this.setPhase('NEXT_ROUND', 0.35);
        }
        break;
      case 'NEXT_ROUND':
        this.timeLeft -= dt;
        if (this.timeLeft <= 0) { this.timeLeft = 0; g.beginRound(); }
        break;
      case 'MATCH_END':
      case 'INIT':
      default: break;
    }
  }

  /** Game calls this after scoring a finished round. */
  roundEnded(matchOver) {
    this.matchOver = !!matchOver;
    this.setPhase('ROUND_END', 4.0);
  }

  finalize() {
    if (this.phase === 'MATCH_END') return;
    this.phase = 'MATCH_END'; this.timeLeft = 0; this.game.emitUi('phase', this.snapshot());
    this.game.endMatch();
  }
}
