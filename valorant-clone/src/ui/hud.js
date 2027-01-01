import { WEAPONS, AGENT_LIST, activeWeapon, currentAmmo } from '../game/actors.js';
import { drawMinimap } from './minimap.js';
import { shieldCost } from '../game/economy.js';

export const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const fmtTime = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const SIDE_NAME = { attack: 'ATTACK', defense: 'DEFENSE' };
const CATEGORIES = ['Sidearm', 'SMG', 'Shotgun', 'Rifle', 'Sniper'];
const ABILITY_GLYPH = { Updraft: '↑', Dash: '»', 'Smoke Orb': '☁', 'Throwing Knives': '✦', Nearsight: '◐', 'Map Smoke': '◎', Stimulation: '✚', 'Orbital Strike': '✹', Flashblind: '✸', Recon: '◉', Molotov: '♨', 'AOE Stun Wave': '≈', Trapwire: '⌁', 'Smoke Zone': '▣' };
const REASON_TEXT = { elimination: 'Enemy team eliminated', defused: 'Spike defused', detonation: 'Spike detonated', time: 'Time expired' };

export function shieldLabel(t) { return t === 'heavy' ? 'HEAVY SHIELDS' : t === 'light' ? 'LIGHT SHIELDS' : t === 'regen' ? 'REGEN SHIELDS' : 'NO SHIELD'; }

export class Hud {
  constructor(api) {
    this.api = api; this.game = null; this.marks = []; this.killfeed = []; this.buyCat = 'Sidearm'; this.buyBuilt = false;
    this._cache = new Map(); this._hmTimer = 0; this._hurtTimer = 0; this._capTimer = 0; this._assistTimer = 0; this._bannerTimer = 0; this._dmgCount = 0; this._buySig = ''; this._fbTimer = 0; this._sbVisible = false;
    this.el = {};
    for (const id of ['hud', 'minimap', 'callout-label', 'minimap-mode', 'fps-panel', 'team-home-name', 'team-away-name', 'score-home', 'score-away', 'round-label', 'round-timer', 'round-phase', 'spike-banner', 'spike-site', 'spike-banner-time', 'killfeed', 'assist-banner', 'crosshair', 'hitmarker', 'damage-ring', 'damage-numbers', 'center-prompt', 'round-banner', 'round-banner-title', 'round-banner-sub', 'acc-wrap', 'acc-fill', 'acc-text', 'hp-num', 'hp-bar', 'armor-num', 'armor-bar', 'shield-name', 'status-tags', 'player-agent-dot', 'player-tag-name', 'player-agent-role', 'spike-carry', 'objective-bar', 'objective-label', 'objective-time', 'objective-fill', 'objective-note', 'ability-bar', 'captions', 'weapon-category', 'ammo-reserve', 'weapon-name', 'ammo-mag', 'slot-primary', 'slot-secondary', 'slot-melee', 'weapon-hint', 'buy-hint', 'spectate-banner', 'range-panel', 'dead-overlay', 'dead-sub', 'flash-overlay', 'nearsight-overlay', 'hurt-overlay', 'scope-overlay', 'buy-credits', 'buy-cats', 'buy-items', 'buy-shields', 'buy-abilities', 'buy-tip', 'screen-buy', 'screen-scoreboard', 'sb-title', 'sb-score', 'sb-body', 'screen-post', 'post-shell', 'placement-overlay', 'placement-canvas', 'placement-info', 'loading', 'loading-text']) this.el[id] = $(id);
    $('buy-close')?.addEventListener('click', () => this.api.toggleBuy(false));
    this.el['buy-cats'].addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (b) { this.buyCat = b.dataset.cat; this.renderBuy(); } });
    this.el['buy-items'].addEventListener('click', (e) => { const b = e.target.closest('[data-weapon]'); if (b && this.game) { this.game.buyWeapon(this.game.player, b.dataset.weapon); this.renderBuy(); } });
    this.el['buy-shields'].addEventListener('click', (e) => { const b = e.target.closest('[data-shield]'); if (b && this.game) { this.game.buyShield(this.game.player, b.dataset.shield); this.renderBuy(); } });
    this.el['buy-abilities'].addEventListener('click', (e) => { const b = e.target.closest('[data-ability]'); if (b && this.game) { this.game.buyAbility(this.game.player, b.dataset.ability); this.renderBuy(); } });
  }

  attach(game) {
    this.game = game; this.marks = []; this.killfeed = []; this._cache.clear(); this._buySig = ''; this._sbVisible = false;
    this.buildAbilityBar(); this.applyCrosshair();
    this.el['hud'].classList.remove('hidden');
    this.el['screen-buy'].classList.remove('active'); this.el['screen-scoreboard'].classList.remove('active'); this.el['screen-post'].classList.remove('active'); this.el['placement-overlay'].classList.remove('active');
    this.el['killfeed'].innerHTML = ''; this.el['round-banner'].classList.remove('show'); this.el['spike-banner'].classList.add('hidden'); this.el['dead-overlay'].classList.add('hidden'); this.el['range-panel'].classList.add('hidden');
    this.el['fps-panel'].style.display = game.settings.showFps ? 'block' : 'none';
    this.syncBuy(true); this.frame(0.016);
  }

  detach() { this.el['hud'].classList.add('hidden'); this.closeBuy(); this.showScoreboard(false); this.el['screen-post'].classList.remove('active'); this.el['placement-overlay'].classList.remove('active'); }

  setText(el, v) { if (!el) return; const s = String(v); if (el.textContent !== s) el.textContent = s; }
  setClass(el, cls, on) { if (el) el.classList.toggle(cls, !!on); }

  applyCrosshair() {
    const g = this.game; if (!g) return; const s = g.settings.crosshair || {}; const ch = this.el['crosshair'];
    ch.style.setProperty('--ch-color', s.color || '#7dffb2'); ch.style.setProperty('--ch-size', (s.size ?? 6) + 'px'); ch.style.setProperty('--ch-thick', (s.thickness ?? 2) + 'px'); ch.style.setProperty('--ch-gap', (s.gap ?? 4) + 'px');
    ch.style.setProperty('--ch-dot', s.dot ? 1 : 0); ch.classList.toggle('no-outline', !s.outline);
  }

  buildAbilityBar() {
    const g = this.game, p = g.player; if (!p) return; const bar = this.el['ability-bar']; bar.innerHTML = '';
    for (const slot of ['Q', 'E', 'C', 'X']) {
      const d = p.agent.abilities[slot]; if (!d) continue;
      const div = document.createElement('div'); div.className = 'ability' + (slot === 'X' ? ' ult' : ''); div.dataset.slot = slot;
      div.innerHTML = `<div class="ab-top"><span class="ab-key">${slot}</span><span class="ab-cost">${slot === 'X' ? 'ULT' : (d.kind === 'signature' ? 'SIG' : '$' + d.cost)}</span></div><div class="ab-glyph">${ABILITY_GLYPH[d.type] || '◆'}</div><div class="ab-name" title="${d.name} · ${d.type}">${d.name}</div><div class="ab-pips"></div>`;
      bar.appendChild(div);
    }
  }

  // ------------------------------------------------------------ events from Game
  onEvent(type, data) {
    const g = this.game; if (!g) return;
    switch (type) {
      case 'kill': this.onKill(data); break;
      case 'hitmarker': this.onHitmarker(data); break;
      case 'damage': this.onDamage(data); break;
      case 'playerHurt': this.onPlayerHurt(data); break;
      case 'caption': this.caption(data.speaker, data.text); break;
      case 'assist': this.setAssist(data); break;
      case 'roundStart': this.marks = []; this.el['dead-overlay'].classList.add('hidden'); this.hideBanner(); break;
      case 'live': this.showCenterPrompt(data.respawnMode ? '' : 'ROUND LIVE — FIGHT', 2.0); break;
      case 'roundEnd': this.onRoundEnd(data); break;
      case 'buyChanged': case 'abilityState': case 'weaponState': this._buySig = ''; break;
      case 'phase': if (data.phase !== 'BUY_PHASE' && g.buyOpen) this.closeBuy(); break;
      case 'placement': this.onPlacement(data); break;
      case 'scoreboard': this.showScoreboard(!!data); break;
      case 'statusHit': if (data.kind === 'flash') { this.el['flash-overlay'].style.opacity = 1; this._fbTimer = Math.max(this._fbTimer, 0.8); } break;
      case 'perfNotice': {
        const el = document.getElementById('perf-notice');
        if (el) { if (data.fallbackActive) { el.textContent = `LOW FPS (${Math.round(data.fps || 0)}) — 64 Hz FALLBACK ACTIVE`; el.classList.remove('hidden'); } else el.classList.add('hidden'); }
        break;
      }
      default: break;
    }
  }

  onKill(k) {
    const g = this.game, p = g.player;
    const v = g.actorById(k.victimId); const enemyKill = p ? !(k.killerId === p.id || (k.killerTeam === p.team && k.killerTeam !== k.victimTeam && !g.rules.ffa)) : false;
    let wname = k.weaponId && WEAPONS[k.weaponId] ? WEAPONS[k.weaponId].name : (k.abilityId ? 'Ability' : 'Melee');
    if (k.abilityId && !k.weaponId) wname = String(k.abilityId).replace(/([A-Z])/g, ' $1').trim();
    this.killfeed.push({ t: g.time, killerName: k.killerName, victimName: k.victimName, wname, headshot: k.headshot, abilityId: k.abilityId, enemyKill });
    if (this.killfeed.length > 6) this.killfeed.shift();
    if (v) this.marks.push({ x: v.x, z: v.z, team: v.team });
    if (this.marks.length > 20) this.marks.shift();
    this.renderKillfeed();
  }

  renderKillfeed() {
    const el = this.el['killfeed']; el.innerHTML = '';
    for (const k of this.killfeed.slice(-6)) {
      const row = document.createElement('div'); row.className = 'kf-row' + (k.enemyKill ? ' enemy-kill' : '');
      row.innerHTML = `<span class="kf-k">${esc(k.killerName)}</span>${k.abilityId ? `<span class="kf-ability">${esc(k.wname)}</span>` : `<span class="kf-w">${esc(k.wname)}</span>`}${k.headshot ? '<span class="kf-hs" title="Headshot">HS</span>' : ''}<span class="kf-v">${esc(k.victimName)}</span>`;
      el.appendChild(row);
    }
  }

  onHitmarker(d) {
    const hm = this.el['hitmarker']; hm.classList.add('show'); hm.classList.toggle('head', !!d.headshot); hm.classList.toggle('kill', !!d.killed);
    if (d.blocked) { for (const i of hm.children) i.style.background = '#9aa7b4'; } else { for (const i of hm.children) i.style.background = ''; }
    clearTimeout(this._hmTimer); this._hmTimer = setTimeout(() => hm.classList.remove('show'), 170);
  }

  onDamage(d) {
    const g = this.game, p = g.player; if (!p || d.attackerId !== p.id || d.targetId === p.id || !(d.amount > 0)) return;
    const box = this.el['damage-numbers']; const s = document.createElement('div');
    s.className = 'dmg-num' + (d.headshot ? ' head' : '') + (d.killed ? ' kill' : '');
    s.textContent = (d.killed ? '✕ ' : '') + d.amount; const seed = (this._dmgCount++ % 5);
    s.style.left = (24 + seed * 15 - 30) + 'px'; s.style.top = (-28 - seed * 9) + 'px'; s.style.marginLeft = '0';
    box.appendChild(s); setTimeout(() => s.remove(), 800);
  }

  onPlayerHurt(d) {
    const g = this.game; const ring = this.el['damage-ring'];
    const ang = (d.angle !== undefined) ? -d.angle : 0;
    ring.style.setProperty('--hit-angle', (ang * 180 / Math.PI) + 'deg');
    ring.classList.add('show'); this.el['hurt-overlay'].style.opacity = Math.min(0.95, 0.35 + (d.amount || 10) / 70);
    clearTimeout(this._hurtTimer); this._hurtTimer = setTimeout(() => { ring.classList.remove('show'); this.el['hurt-overlay'].style.opacity = 0; }, 550);
    this.addSoundRingFromHurt?.(d);
  }

  caption(speaker, text) {
    const el = this.el['captions']; if (!text) return;
    el.textContent = speaker ? speaker + ': ' + text : text; el.classList.add('show');
    clearTimeout(this._capTimer); this._capTimer = setTimeout(() => el.classList.remove('show'), 3200);
  }

  setAssist(data) {
    const el = this.el['assist-banner']; el.textContent = `ASSIST — ${data.victim} eliminated (${data.killer || 'teammate'})`; el.classList.add('show');
    clearTimeout(this._assistTimer); this._assistTimer = setTimeout(() => el.classList.remove('show'), 3000);
  }

  showCenterPrompt(text, secs = 2.5) {
    const el = this.el['center-prompt']; if (!text) { el.classList.remove('show'); return; }
    el.textContent = text; el.classList.add('show'); clearTimeout(this._promptTimer); this._promptTimer = setTimeout(() => el.classList.remove('show'), secs * 1000);
  }

  hideBanner() { this.el['round-banner'].classList.remove('show', 'win', 'lose'); }
  onRoundEnd(d) {
    const banner = this.el['round-banner']; const sub = REASON_TEXT[d.reason] || d.reason;
    this.el['round-banner-title'].textContent = d.homeWon ? 'ROUND WON' : 'ROUND LOST';
    this.el['round-banner-sub'].textContent = `${sub} · ${d.scores.home} — ${d.scores.away}`;
    banner.classList.remove('win', 'lose'); banner.classList.add(d.homeWon ? 'win' : 'lose', 'show');
    clearTimeout(this._bannerTimer); this._bannerTimer = setTimeout(() => banner.classList.remove('show'), 3400);
  }

  // ------------------------------------------------------------ per-frame HUD
  frame(dt) {
    const g = this.game; if (!g) return; const p = g.player; const now = g.time;
    const view = g._viewActor() || p;
    const fsm = g.fsm, mode = g.mode, el = this.el;

    // top bar
    const ph = fsm.phase;
    if (mode.id === 'range') {
      this.setText(el['team-home-name'], 'PRACTICE'); this.setText(el['team-away-name'], 'NO ENEMIES'); this.setText(el['score-home'], '∞'); this.setText(el['score-away'], '∞');
      this.setText(el['round-label'], 'THE RANGE'); this.setText(el['round-timer'], '∞'); this.setText(el['round-phase'], 'PRACTICE');
    } else if (g.rules.ffa) {
      const others = g.actors.filter(a => a !== p).sort((a, b) => b.kills - a.kills);
      this.setText(el['team-home-name'], 'YOU · KILLS'); this.setText(el['team-away-name'], 'LEADER · ' + (others[0]?.name || '—')); this.setText(el['score-home'], p ? p.kills : 0); this.setText(el['score-away'], others[0]?.kills || 0);
      this.setText(el['round-label'], 'DEATHMATCH · FIRST TO ' + (mode.killLimit || 30)); this.setText(el['round-timer'], fmtTime(fsm.timeLeft)); this.setText(el['round-phase'], 'LIVE');
    } else if (mode.id === 'tdm') {
      this.setText(el['team-home-name'], 'ALLIES · ' + SIDE_NAME[g.homeSide]); this.setText(el['team-away-name'], 'ENEMIES · ' + SIDE_NAME[g.awaySide]); this.setText(el['score-home'], g.teamKills.home); this.setText(el['score-away'], g.teamKills.away);
      this.setText(el['round-label'], 'TEAM DEATHMATCH · FIRST TO ' + (mode.killLimit || 50)); this.setText(el['round-timer'], fmtTime(fsm.timeLeft)); this.setText(el['round-phase'], 'LIVE');
    } else {
      this.setText(el['team-home-name'], 'YOUR TEAM · ' + SIDE_NAME[g.homeSide]); this.setText(el['team-away-name'], 'ENEMIES · ' + SIDE_NAME[g.awaySide]);
      this.setText(el['score-home'], g.teamScore.home); this.setText(el['score-away'], g.teamScore.away);
      this.setText(el['round-label'], (g.overtimeActive ? 'OVERTIME · ' : 'ROUND ') + g.roundNumber);
      this.setText(el['round-timer'], ph === 'SPIKE_PLANTED' ? fmtTime(Math.max(0, g.spikeTimeLeft)) : fmtTime(fsm.timeLeft));
      this.setText(el['round-phase'], ({ BUY_PHASE: 'BUY PHASE', BARRIER_DROP: 'BARRIERS DROPPING', LIVE: 'ROUND LIVE', SPIKE_PLANTED: 'SPIKE PLANTED', ROUND_END: 'ROUND OVER', ECONOMY_UPDATE: 'ECONOMY UPDATE', NEXT_ROUND: 'NEXT ROUND', MATCH_END: 'MATCH OVER' }[ph] || ph));
    }
    el['round-phase'].classList.toggle('live', ph === 'LIVE'); el['round-phase'].classList.toggle('spike', ph === 'SPIKE_PLANTED');

    const sp = g.spike, showSpike = mode.spikeEnabled && sp.planted && (ph === 'SPIKE_PLANTED' || ph === 'ROUND_END');
    el['spike-banner'].classList.toggle('hidden', !showSpike);
    if (showSpike) { this.setText(el['spike-site'], sp.siteId || '—'); this.setText(el['spike-banner-time'], Math.ceil(g.spikeTimeLeft || 0)); }

    // buy hint + dead overlay
    el['buy-hint'].classList.toggle('hidden', !(g.buyAllowed() && !g.buyOpen && p && p.alive && !g.rules.practice));
    const dead = p && !p.alive && !g.rules.practice && !g.ended;
    el['dead-overlay'].classList.toggle('hidden', !dead);
    if (dead) { const si = g._spectateInfo(); this.setText(el['dead-sub'], si ? `Spectating ${si.name}` : (g.rules.respawn ? 'Respawning...' : 'Round in progress')); }
    const si = g._spectateInfo();
    if (si) { el['spectate-banner'].classList.remove('hidden'); this.setText(el['spectate-banner'], `SPECTATING ${si.name}${si.botsOnly ? ' · BOTS-ONLY MODE' : ''}`); } else el['spectate-banner'].classList.add('hidden');

    // vitals (own player unless dead -> show spectated actor)
    const vital = (p && p.alive) || !view ? p : view;
    if (vital) {
      this.setText(el['hp-num'], Math.max(0, Math.ceil(vital.health))); const hp = clamp(vital.health / 100, 0, 1); el['hp-bar'].style.width = (hp * 100).toFixed(1) + '%'; el['hp-bar'].classList.toggle('low', vital.health <= 30);
      this.setText(el['armor-num'], Math.max(0, Math.round(vital.armor || 0))); el['armor-bar'].style.width = clamp((vital.armor || 0) / 50, 0, 1) * 100 + '%'; this.setText(el['shield-name'], shieldLabel(vital.shieldType));
    }

    // status tags
    if (p) {
      const tags = []; if (now < p.status.blindUntil) tags.push(['BLINDED', 'debuff']); if (now < p.status.nearSightUntil) tags.push(['NEARSIGHTED', 'debuff']); if (now < p.status.stunUntil) tags.push(['STUNNED', 'debuff']); if (now < p.status.slowUntil) tags.push(['SLOWED', 'debuff']); if (now < p.status.suppressUntil) tags.push(['SUPPRESSED', 'debuff']); if (now < p.status.stimUntil) tags.push(['STIMMED +RATE', 'buff']); if (p.hasSpike) tags.push(['SPIKE CARRIER', 'objective']); if (p.planting) tags.push(['PLANTING', 'objective']); if (p.defusing) tags.push(['DEFUSING', 'objective']);
      const key = tags.map(t => t[0]).join('|'); if (this._cache.get('tags') !== key) { this._cache.set('tags', key); el['status-tags'].innerHTML = tags.map(t => `<span class="status-tag ${t[1]}">${t[0]}</span>`).join(''); }
      this.setText(el['player-tag-name'], (p.name || 'PLAYER').toUpperCase()); this.setText(el['player-agent-role'], p.agent.role.toUpperCase() + ' · ' + p.agent.name.toUpperCase()); el['player-agent-dot'].style.background = p.agent.color;
      el['spike-carry'].classList.toggle('hidden', !p.hasSpike);
    }

    // weapon panel
    if (view) {
      const w = activeWeapon(view), am = currentAmmo(view);
      this.setText(el['weapon-name'], w.name.toUpperCase()); this.setText(el['weapon-category'], w.isBlade ? 'ULTIMATE' : (w.category || 'MELEE').toUpperCase());
      const noAmmo = w.category === 'Melee' || w.category === 'Ability';
      this.setText(el['ammo-mag'], noAmmo ? '—' : am.mag); this.setText(el['ammo-reserve'], noAmmo ? '' : '/ ' + am.reserve);
      const wp = el['weapon-name'].closest('.weapon-panel'); if (wp) { wp.classList.toggle('reloading', !!view.gun.reloading); wp.classList.toggle('low', !noAmmo && am.mag <= Math.max(1, Math.ceil(w.mag * 0.2))); }
      this.setText(el['slot-primary'], '1 · ' + (view.inv.primary ? WEAPONS[view.inv.primary].name.toUpperCase() : '—')); this.setText(el['slot-secondary'], '2 · ' + WEAPONS[view.inv.secondary || 'classic'].name.toUpperCase()); this.setText(el['slot-melee'], '3 · KNIFE');
      el['slot-primary'].classList.toggle('active', view.slot === 'primary' && !view.gun.bladeStorm); el['slot-secondary'].classList.toggle('active', view.slot === 'secondary' && !view.gun.bladeStorm); el['slot-melee'].classList.toggle('active', view.slot === 'melee' && !view.gun.bladeStorm);
    }

    // ability bar
    if (p) this.updateAbilityBar(p, now);

    // crosshair + accuracy meter
    if (p) {
      const s = g.settings.crosshair || {}; const w = activeWeapon(p);
      let bloom = 0; if (s.dynamic) bloom = clamp(p.gun.bloom / Math.max(0.01, (w.maxSpread || 0.04)) * 14, 0, 18) + clamp(p.speed2D / Math.max(0.1, p.vmax) * 7, 0, 7);
      el['crosshair'].style.setProperty('--ch-gap', ((s.gap ?? 4) + bloom).toFixed(1) + 'px');
      const accurate = p.inDeadZone && p.onGround && !p.gun.reloading;
      const dead = p.deadZone, spd = p.speed2D;
      // accuracy % from deviation: 100% at/below the 27.5 % dead-zone, falling off with speed
      const acc = clamp(1 - Math.max(0, spd - dead) / (p.vmax * 1.15 - dead), 0.05, 1) * 100;
      el['acc-wrap'].classList.toggle('accurate', accurate);
      el['acc-fill'].style.width = acc.toFixed(0) + '%'; this.setText(el['acc-text'], accurate ? 'MAX' : acc.toFixed(0) + '%');
      el['crosshair'].style.opacity = (g.placement || g.buyOpen || p.gun.adsT > 0.6 && w.scope) ? 0 : (p.alive ? 1 : 0.25);
    }
    el['hud'].classList.toggle('scoped', !!(view && view.weapon.scope && view.gun.adsT > 0.72 && view === p && p.alive && !g.buyOpen));

    // blind / nearsight overlays
    const fv = (view && view.isBlind(now)) ? clamp((view.status.blindUntil - now) / 0.6, 0, 1) : 0;
    el['flash-overlay'].style.opacity = (g.settings.reducedMotion ? fv * 0.45 : fv * 0.96).toFixed(2);
    const nv = (view && view.isNearSighted(now)) ? 1 : 0; el['nearsight-overlay'].style.opacity = nv;
    if (this._fbTimer > 0) { this._fbTimer -= dt; if (this._fbTimer <= 0) el['flash-overlay'].style.opacity = 0; }

    // objective bar (plant / defuse)
    const ob = el['objective-bar'];
    if (p && p.alive && p.planting) {
      ob.classList.remove('hidden'); ob.classList.remove('defuse'); this.setText(el['objective-label'], 'PLANTING SPIKE'); this.setText(el['objective-time'], (p.spikeProgress).toFixed(1) + ' / 4.0 s'); el['objective-fill'].style.width = (p.spikeProgress / 4 * 100) + '%'; this.setText(el['objective-note'], 'Hold ' + '4' + ' · release to cancel · you are rooted');
    } else if (p && p.alive && p.defusing) {
      ob.classList.remove('hidden'); ob.classList.add('defuse'); this.setText(el['objective-label'], 'DEFUSING SPIKE'); this.setText(el['objective-time'], p.defuseProgress.toFixed(1) + ' / 7.0 s'); el['objective-fill'].style.width = (p.defuseProgress / 7 * 100) + '%'; this.setText(el['objective-note'], p.defuseHalf ? 'Halfway checkpoint reached · cancel saves 3.5 s' : 'Halfway checkpoint at 3.5 s');
    } else if (p && p.alive && p.hasSpike && mode.spikeEnabled && ['LIVE'].includes(ph) && p.team === 'attack' && !g.world.siteAt(p.x, p.z)) {
      ob.classList.remove('hidden'); ob.classList.remove('defuse'); this.setText(el['objective-label'], 'SPIKE CARRIED'); this.setText(el['objective-time'], 'HOLD 4 IN A SITE'); el['objective-fill'].style.width = '0%'; this.setText(el['objective-note'], 'Sites are marked A / B on the minimap');
    } else ob.classList.add('hidden');

    // minimap + callout
    drawMinimap(el['minimap'], g, { marks: this.marks });
    const co = this.nearestCallout(g, view); this.setText(el['callout-label'], co.toUpperCase());
    this.setText(el['minimap-mode'], (mode.name || mode.id).toUpperCase());

    // fps / debug panel
    if (g.settings.showFps) {
      const m = g.metrics || {}; this.setText(el['fps-panel'], `${(m.fps || 0).toFixed(0)} FPS · ${(m.avgFrameMs || 0).toFixed(1)} ms (p99 ${(m.p99FrameMs || 0).toFixed(1)})\nCPU ${(m.avgCpuMs || 0).toFixed(1)} ms · SIM ${(m.simMs || 0).toFixed(2)} ms\nDRAW ${m.drawCalls || 0} · TRIS ${m.triangles || 0}\nMEM geo ${m.geometries || 0} · tex ${m.textures || 0} · ${m.width || 0}×${m.height || 0}`);
    }

    // range telemetry
    const rp = el['range-panel'];
    if (g.rules.practice && g.rangeStats) {
      const rs = g.rangeStats; rp.classList.remove('hidden');
      const acc = rs.shots ? (rs.hits / rs.shots * 100) : 0;
      this.setText(rp, `THE RANGE\nshots ${rs.shots} · hits ${rs.hits}\naccuracy ${acc.toFixed(0)}% · HS ${rs.headshots}\nspray ${rs.spray} · kills ${rs.kills}\nheadshot-only [H]: ${rs.headshotOnly ? 'ON' : 'OFF'}\nweapon: ${p ? p.weapon.name : '—'}\nspeed ${p ? p.speed2D.toFixed(2) : '0'} / ${p ? p.vmax.toFixed(2) : '0'} m/s\ndead-zone ${p && p.inDeadZone ? 'YELLOW (max accuracy)' : 'moving'}\nchange loadout with B (free)`);
    } else rp.classList.add('hidden');

    // killfeed pruning
    if (this.killfeed.length && now - this.killfeed[0].t > 7) { this.killfeed = this.killfeed.filter(k => now - k.t <= 7); this.renderKillfeed(); }

    // buy menu refresh (credits/affordability) while open
    if (g.buyOpen) { const sig = `${p?.credits}|${p?.owned.primary}|${p?.owned.secondary}|${p?.shieldType}|${p?.armor}|${p?.abilities ? ['Q', 'E', 'C'].map(s => p.abilities[s].charges).join(',') : ''}`; if (sig !== this._buySig) this.renderBuy(); }
  }

  nearestCallout(g, view) {
    if (!view) return '—';
    let best = '—', bd = 1e9; for (const [name, x, z] of g.map.callouts) { const d = (x - view.x) ** 2 + (z - view.z) ** 2; if (d < bd) { bd = d; best = name; } }
    return best;
  }

  updateAbilityBar(p, now) {
    const bar = this.el['ability-bar'];
    for (const div of bar.children) {
      const slot = div.dataset.slot, ab = p.abilities[slot], d = ab.def; if (!ab) continue;
      const isUlt = slot === 'X'; const ready = isUlt ? p.ultPoints >= p.ultMax : (ab.charges > 0 && now >= ab.cooldownUntil);
      div.classList.toggle('ready', ready); div.classList.toggle('empty', isUlt ? !ready : ab.charges <= 0);
      const pips = div.querySelector('.ab-pips'); let key = '';
      if (isUlt) { key = `x:${p.ultPoints}`; if (pips.dataset.k !== key) { pips.dataset.k = key; pips.innerHTML = `<i class="on" style="width:${(p.ultPoints / p.ultMax * 100).toFixed(0)}%"></i><em>${p.ultPoints}/${p.ultMax}</em>`; } }
      else {
        const show = Math.min(ab.charges, d.maxCharges); key = `c:${show}:${ab.charges}`;
        if (pips.dataset.k !== key) { pips.dataset.k = key; let h = ''; for (let i = 0; i < d.maxCharges; i++) h += `<i class="${i < ab.charges ? 'on' : ''}"></i>`; if (ab.charges > d.maxCharges) h += `<em>${ab.charges}</em>`; pips.innerHTML = h; }
      }
      const freeEl = div.querySelector('.ab-cost'); if (freeEl) { const t = isUlt ? (p.ultPoints >= p.ultMax ? 'READY' : 'ULT') : (d.kind === 'signature' ? 'SIG' : '$' + d.cost); this.setText(freeEl, t); }
    }
  }

  // ------------------------------------------------------------ buy menu
  toggleBuy(force) {
    const g = this.game; if (!g || !g.player) return;
    const want = force !== undefined ? force : !g.buyOpen;
    if (want) { if (!g.buyAllowed()) { this.caption('Buy Menu', 'Buy phase is over'); return; } this.openBuy(); } else this.closeBuy();
  }
  openBuy() {
    const g = this.game; if (!g || !g.player) return;
    g.buyOpen = true; g.uiBlocked = true; g.mouse.left = false; g.mouse.right = false; this.api.releasePointer();
    this.el['screen-buy'].classList.add('active'); this.syncBuy(true);
  }
  closeBuy() {
    const g = this.game; if (g) { g.buyOpen = false; if (!g.placement) g.uiBlocked = !!g.paused || !!g.ended; }
    this.el['screen-buy'].classList.remove('active');
  }
  syncBuy(force) { this.buyBuilt = false; if (this.game?.buyOpen) this.renderBuy(); }
  renderBuy() {
    const g = this.game, p = g?.player; if (!p) return; const m = g.mode, free = !m.economyEnabled || m.freeBuy || g.rules.practice;
    const credits = p.credits;
    this._buySig = `${credits}|${p.owned.primary}|${p.owned.secondary}|${p.shieldType}|${p.armor}|${['Q', 'E', 'C'].map(s => p.abilities[s].charges).join(',')}`;
    this.setText(this.el['buy-credits'], '$ ' + credits.toLocaleString('en-US'));
    // categories
    if (!this.buyBuilt) {
      this.el['buy-cats'].innerHTML = CATEGORIES.map(c => `<button data-cat="${c}" class="${c === this.buyCat ? 'active' : ''}">${c === 'SMG' ? 'SMG' : c.toUpperCase()}S</button>`).join('');
      this.buyBuilt = true;
    } else { for (const b of this.el['buy-cats'].children) b.classList.toggle('active', b.dataset.cat === this.buyCat); }
    // weapons in category
    const items = Object.entries(WEAPONS).filter(([id, w]) => w.category === this.buyCat && w.price > 0);
    this.el['buy-items'].innerHTML = items.map(([id, w]) => {
      const price = free ? 0 : w.price, owned = p.owned.primary === id || (w.category === 'Sidearm' && p.owned.secondary === id), cant = !owned && price > credits;
      const wr = w.wallPen || '—'; const hs = w.damages?.head ?? '—', bd = w.damages?.body ?? '—';
      return `<button class="buy-item${owned ? ' owned' : ''}${cant ? ' cant' : ''}" data-weapon="${id}"><div class="bi-top"><span class="bi-name">${w.name}</span><span class="bi-price">${price ? '$' + price.toLocaleString('en-US') : 'FREE'}</span></div><div class="bi-stats"><span>HS <b>${hs}</b></span><span>BODY <b>${bd}</b></span><span>RATE <b>${w.fireRate}</b></span><span>MAG <b>${w.mag}</b></span></div><div class="bi-stats"><span>PEN <b>${wr}</b></span><span>REL <b>${w.reloadTime}s</b></span>${w.pellets > 1 ? `<span><b>${w.pellets}</b> pellets</span>` : ''}</div><div class="bi-tier">${w.category}${w.auto ? ' · AUTOMATIC' : ' · SEMI'}</div>${owned ? '<span class="bi-own">OWNED</span>' : ''}</button>`;
    }).join('');
    // shields
    const shields = [['light', 'Light Shields', 400, '+25 armor'], ['regen', 'Regen Shields', 650, '+25 armor · regenerates'], ['heavy', 'Heavy Shields', 1000, '+50 armor · 66% absorption']];
    this.el['buy-shields'].innerHTML = shields.map(([id, name, cost, desc]) => {
      const price = free ? 0 : cost, owned = p.shieldType === id, cant = m.noShields || (!owned && price > credits);
      return `<button class="buy-item${owned ? ' owned' : ''}${cant ? ' cant' : ''}" data-shield="${id}" ${m.noShields ? 'disabled' : ''}><div class="bi-top"><span class="bi-name">${name}</span><span class="bi-price">${price ? '$' + price : 'FREE'}</span></div><div class="bi-stats">${desc}</div>${owned ? '<span class="bi-own">EQUIPPED</span>' : ''}</button>`;
    }).join('') + (m.noShields ? '<div class="buy-tip">Shields are disabled in this mode.</div>' : '');
    // abilities (basics Q, C; signature E info only)
    let abHtml = '';
    for (const slot of ['Q', 'C', 'E']) {
      const ab = p.abilities[slot], d = ab.def; if (!ab) continue;
      if (d.kind === 'signature') { abHtml += `<div class="buy-item owned"><div class="bi-top"><span class="bi-name">${slot} · ${d.name}</span><span class="bi-price">SIGNATURE</span></div><div class="bi-stats">${ab.charges}/${d.maxCharges} charges · free charge each round, carries over${d.smokesPerRound ? ' · up to 3 smokes' : ''}</div></div>`; continue; }
      const price = free ? 0 : d.cost, full = ab.charges >= d.maxCharges, cant = full || price > credits;
      abHtml += `<button class="buy-item${full ? ' owned' : ''}${cant && !full ? ' cant' : ''}" data-ability="${slot}"><div class="bi-top"><span class="bi-name">${slot} · ${d.name}</span><span class="bi-price">${full ? 'FULL' : (price ? '$' + price : 'FREE')}</span></div><div class="bi-stats">${d.type} · ${ab.charges}/${d.maxCharges} charges</div></button>`;
    }
    abHtml += `<div class="buy-tip">Ultimate X: ${p.ultPoints}/${p.ultMax} points. Earn points from kills, plants, defuses and gold orbs.</div>`;
    this.el['buy-abilities'].innerHTML = abHtml;
    this.setText(this.el['buy-tip'], free ? 'Free loadout in this mode — every item costs $0.' : 'Heavy Shields absorb 66 % of each hit until their 50 armor is spent. Full buy = rifle + Heavy Shields ($3,900). Credit cap $9,000.');
  }

  // ------------------------------------------------------------ scoreboard
  showScoreboard(show) {
    const g = this.game; const scr = this.el['screen-scoreboard'];
    if (show && g && !g.ended) { this.renderScoreboard(); scr.classList.add('active'); this._sbVisible = true; }
    else { scr.classList.remove('active'); this._sbVisible = false; }
  }
  renderScoreboard() {
    const g = this.game, p = g.player, m = g.mode, now = g.time;
    this.setText(this.el['sb-title'], (m.name || m.id).toUpperCase() + ' · ' + g.map.name.toUpperCase());
    this.setText(this.el['sb-score'], g.rules.ffa ? `YOUR KILLS ${p ? p.kills : 0}` : (m.id === 'tdm' ? `${g.teamKills.home} — ${g.teamKills.away}` : `${g.teamScore.home} — ${g.teamScore.away}`));
    const rowHtml = (a) => {
      const load = a.inv.primary ? (WEAPONS[a.inv.primary].name + (a.inv.secondary && a.inv.secondary !== 'classic' ? ' / ' + WEAPONS[a.inv.secondary].name : '')) : (WEAPONS[a.inv.secondary || 'classic'].name);
      const deadCls = !a.alive && !g.rules.respawn ? ' dead' : ''; const rt = a.team === 'defense' ? 'rt' : 'rt';
      return `<tr class="${a === p ? 'me' : ''}${deadCls}"><td><span class="${rt}"></span>${esc(a.name)}${a === p ? ' (YOU)' : ''}</td><td>${a.agent.name} <span style="color:var(--dim)">${a.agent.role}</span></td><td class="num">${a.kills}</td><td class="num">${a.deaths}</td><td class="num">${a.assists}</td><td class="num">${g.mode.economyEnabled ? '$' + a.credits : '—'}</td><td class="num">${a.ultPoints}/${a.ultMax}</td><td class="load">${esc(load)}</td><td class="load">${esc(a.bot ? 'BOT' : 'HUMAN')}</td></tr>`;
    };
    const head = `<tr><th>PLAYER</th><th>AGENT</th><th class="num">K</th><th class="num">D</th><th class="num">A</th><th class="num">CREDITS</th><th class="num">ULT</th><th>LOADOUT</th><th>TYPE</th></tr>`;
    let html = '';
    if (g.rules.ffa) {
      const rows = g.actors.filter(a => !a.isRangeDummy).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
      html = `<div class="sb-team"><h4>DEATHMATCH LADDER <span>FIRST TO ${m.killLimit || 30} KILLS</span></h4><table class="sb-table">${head}${rows.map(rowHtml).join('')}</table></div>`;
    } else {
      for (const teamId of ['home', 'away']) {
        const side = teamId === 'home' ? g.homeSide : g.awaySide;
        const rows = g.actors.filter(a => !a.isRangeDummy && (a.team === side)).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
        html += `<div class="sb-team"><h4>${teamId === 'home' ? 'YOUR TEAM' : 'ENEMY TEAM'} · ${SIDE_NAME[side]} <span>${g.respawn ? '' : (g.mode.id === 'tdm' ? g.teamKills[teamId] + ' KILLS' : g.teamScore[teamId] + ' ROUNDS')}</span></h4><table class="sb-table">${head}${rows.map(rowHtml).join('')}</table></div>`;
      }
    }
    this.el['sb-body'].innerHTML = html;
  }

  // ------------------------------------------------------------ placement preview (top-down)
  onPlacement(data) {
    const pl = this.el['placement-overlay'];
    if (data.active) { pl.classList.add('active'); this.api.releasePointer?.(); this.el['captions'].classList.remove('show'); } else { pl.classList.remove('active'); const g = this.game; if (g) g.uiBlocked = !!(g.buyOpen || g.paused); }
  }
}

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
export { esc, fmtTime, CATEGORIES };
