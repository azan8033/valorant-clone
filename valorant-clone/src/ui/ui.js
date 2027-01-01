import { MODES_LIST, MODES_BY_ID, makeMode } from '../game/modes.js';
import { AGENT_LIST, AGENT_BY_ID } from '../game/actors.js';
import { MAPS, MAP_ORDER } from '../data/maps.js';
import DIFFICULTY from '../data/bot_difficulty.json' with { type: 'json' };
import { MenuBackdrop } from './backdrop.js';
import { Hud, $, esc } from './hud.js';
import { drawSchematic, drawPlacement, placementMapHit } from './minimap.js';
import * as Profile from './profile.js';
import { renderPost } from './post.js';
import { renderSettings } from './settings.js';
import { queueMatchSync, queueProfileSync } from '../platform/sync.js';

const CORE_MODES = ['unrated', 'competitive', 'deathmatch', 'tdm', 'spikerush', 'escalation', 'replication'];
const PRACTICE_MODES = ['range', 'custom'];
const AGENT_ROLE_ORDER = ['duelist', 'controller', 'initiator', 'sentinel'];

export class UI {
  constructor(api) {
    this.api = api; this.profile = api.getProfile(); this.hud = new Hud(api); this.currentFlow = null; this.settingsReturn = 'menu'; this.backTarget = 'menu'; this.capturing = null; this.settingsTab = 'controls';
    this.backdrop = null; this.menuState = 'loading'; this.inGame = false; this.inPost = false;
    this.flow = { modeId: 'unrated', mapId: 'ascent', difficultyTier: 2, agentId: 'duelist', side: 'attack', custom: null, ...(this.profile.lastFlow || {}) };
    this.screens = {}; for (const s of document.querySelectorAll('.screen')) this.screens[s.id.replace('screen-', '')] = s;
    this.bindGlobal(); this.bindMenu(); this.bindFlow(); this.bindPause(); this.bindPlacement();
    this.applyAccessibility(); this.showMenu();
    window.addEventListener('keydown', (e) => { if (this.capturing) this.onCaptureKey(e); });
  }

  // ------------------------------------------------------------ screens
  showScreen(name) {
    for (const k in this.screens) this.screens[k].classList.toggle('active', k === name);
    this.screen = name;
  }
  hideScreens() { for (const k in this.screens) this.screens[k].classList.remove('active'); this.screen = null; }
  setMenuBackdrop(on) {
    if (on) {
      this.screens.menu.classList.remove('no-bg');
      if (!this.backdrop) { this.menuState = 'loading'; this.backdrop = new MenuBackdrop($('menu-bg'), (s) => { this.menuState = s; window.__menuState = s; if (s === 'failed') this.screens.menu.classList.add('no-bg'); }); this.backdrop.start(); window.__menuState = 'loading'; }
    } else if (this.backdrop) { this.backdrop.dispose(); this.backdrop = null; }
  }
  showMenu() {
    this.inGame = false; this.inPost = false; this.setMenuBackdrop(true);
    $('hud').classList.add('hidden'); this.showScreen('menu'); this.refreshMenu();
  }
  refreshMenu() {
    const p = this.profile, rk = Profile.rankFromMmr(p.mmr), lvl = Profile.levelFromXp(p.xp);
    $('chip-rank').textContent = rk.short; $('chip-name').textContent = p.name; $('chip-level').textContent = 'LV ' + lvl.level;
    const wr = p.matches ? Math.round((p.wins / p.matches) * 100) : 0;
    $('menu-profile-card').innerHTML = `<div class="rank-badge" title="${rk.label}"><b>${rk.tier}</b><span>${['I', 'II', 'III'][rk.div - 1]}</span></div><div style="flex:1"><div class="pc-name">${esc(p.name)}</div><div class="pc-sub">${rk.label} · Level ${lvl.level} · ${p.matches} matches · ${wr}% win rate</div><div class="xp-line"><i style="width:${(lvl.into / lvl.need * 100).toFixed(0)}%"></i></div><div class="pc-sub" style="margin-top:4px">${lvl.into} / ${lvl.need} XP to level ${lvl.level + 1}</div></div>`;
    $('hero-meta').textContent = '3 handcrafted maps · 11 modes · 17 weapons · 4 agents · 6 bot tiers · 128 Hz simulation';
  }

  // ------------------------------------------------------------ flow (mode -> map -> difficulty/custom -> agent)
  openModes() {
    this.flow.modeId = this.flow.modeId || 'unrated';
    const grid = $('mode-grid'); grid.innerHTML = '';
    for (const m of MODES_LIST) {
      const kind = CORE_MODES.includes(m.id) ? 'core' : PRACTICE_MODES.includes(m.id) ? 'practice' : 'bonus';
      const tag = kind === 'core' ? 'CORE' : kind === 'practice' ? 'PRACTICE' : 'EXTRA';
      const win = m.killLimit ? 'first to ' + m.killLimit + ' kills' : (!m.roundsToWin ? 'infinite practice' : 'first to ' + m.roundsToWin);
      const meta = `${win} · ${m.playerTeamSize}v${m.enemyTeamSize}${m.botsOnly ? ' bots' : ''} · ${m.buyPhase ? m.buyPhase + 's buy' : 'no buy'} · ${m.spikeEnabled ? m.spikeTimer + 's spike' : 'no spike'}${m.economyEnabled ? '' : ' · no economy'}${m.respawnEnabled ? ' · respawn' : ''}`;
      const b = document.createElement('button'); b.className = 'mode-card' + (m.id === this.flow.modeId ? ' selected' : ''); b.dataset.mode = m.id;
      b.innerHTML = `<div class="mc-top"><span class="mc-tag ${kind}">${tag}</span><span class="mc-tag">${esc(m.icon || '')}</span></div><h3>${esc(m.name)}</h3><p>${esc(m.description)}</p><div class="mc-meta">${esc(meta)}</div>`;
      b.addEventListener('click', () => this.pickMode(m.id));
      grid.appendChild(b);
    }
    this.showScreen('mode');
  }
  pickMode(id) {
    const m = MODES_BY_ID[id]; if (!m) return;
    this.flow.modeId = id; this.flow.custom = null;
    if (id === 'range') { this.flow.mapId = 'ascent'; this.flow.difficultyTier = 2; this.startMatch(); return; }
    this.openMaps();
  }

  openMaps() {
    const m = MODES_BY_ID[this.flow.modeId];
    $('map-mode-label').textContent = (m?.name || this.flow.modeId).toUpperCase() + ' · SELECT MAP';
    const grid = $('map-grid'); grid.innerHTML = '';
    for (const id of MAP_ORDER) {
      const mp = MAPS[id];
      const b = document.createElement('button'); b.className = 'map-card' + (id === this.flow.mapId ? ' selected' : ''); b.dataset.map = id;
      b.innerHTML = `<div class="map-preview"><canvas width="520" height="322"></canvas><span class="map-pin">${esc(mp.subtitle)}</span></div><div class="map-info"><h3>${esc(mp.name)}</h3><p>${esc(mp.blurb)}</p><div class="map-tags"><span>${mp.sites.length} sites</span><span>${mp.lanes.length} lanes</span><span>${mp.callouts.length} callouts</span><span>${mp.bounds.x2 - mp.bounds.x1}×${mp.bounds.z2 - mp.bounds.z1} m</span></div></div>`;
      b.addEventListener('click', () => { this.flow.mapId = id; if (this.flow.modeId === 'custom') this.openCustom(); else this.openDifficulty(); });
      grid.appendChild(b);
    }
    for (const card of grid.querySelectorAll('.map-card')) { const cv = card.querySelector('canvas'); if (cv) drawSchematic(cv, MAPS[card.dataset.map]); }
    this.showScreen('map');
  }

  openDifficulty() {
    const m = MODES_BY_ID[this.flow.modeId];
    $('diff-mode-label').textContent = (m?.name || '') + ' · ' + (MAPS[this.flow.mapId]?.name || '');
    const grid = $('diff-grid'); grid.innerHTML = '';
    for (const t of DIFFICULTY.tiers) {
      const b = document.createElement('button'); b.className = 'diff-card' + (t.id === this.flow.difficultyTier ? ' selected' : ''); b.dataset.tier = t.id; b.style.borderLeft = '3px solid ' + t.color;
      b.innerHTML = `<div class="df-top"><span class="df-tier">TIER ${t.id}</span><span class="df-tier" style="color:${t.color}">${esc(t.label.toUpperCase())}</span></div><h3>${esc(t.name)}</h3><div class="df-sub">Reaction ${t.reactionMs[0]}–${t.reactionMs[1]} ms · ${t.crosshair.toUpperCase()} crosshair · decision ${t.decisionMs} ms</div><ul><li><span>Aim error</span><b>${t.aimErrorDeg[0]}°–${t.aimErrorDeg[1]}°</b></li><li><span>Headshot prob</span><b>${Math.round(t.headshotProb[0] * 100)}–${Math.round(t.headshotProb[1] * 100)}%</b></li><li><span>Jiggle peek</span><b>${Math.round(t.jigglePeekProb * 100)}%</b></li><li><span>Shoulder peek</span><b>${Math.round(t.shoulderPeekProb * 100)}%</b></li><li><span>Utility cast</span><b>${Math.round(t.utilityCastRate * 100)}%</b></li><li><span>Buy style</span><b>${esc(t.buyStyle)}</b></li><li><span>Plant rule</span><b>${esc(t.plantRule)}</b></li><li><span>Defuse rule</span><b>${esc(t.defuseRule)}</b></li><li><span>Comms</span><b>${esc(t.comms)}</b></li><li><span>Strafe / silent</span><b>${Math.round(t.strafeProb * 100)}% / ${Math.round(t.silentWalkProb * 100)}%</b></li></ul>`;
      b.addEventListener('click', () => { this.flow.difficultyTier = t.id; this.openAgents(); });
      grid.appendChild(b);
    }
    this.showScreen('difficulty');
  }

  openCustom() {
    $('custom-map-label').textContent = 'CUSTOM · ' + (MAPS[this.flow.mapId]?.name?.toUpperCase() || 'MAP');
    const sel = $('cu-diff'); if (!sel.options.length) sel.innerHTML = DIFFICULTY.tiers.map(t => `<option value="${t.id}">Tier ${t.id} — ${esc(t.name)} (${esc(t.label)})</option>`).join('');
    sel.value = String(this.flow.difficultyTier);
    const c = this.flow.custom || {};
    $('cu-side').value = c.side || this.flow.side || 'attack';
    if (c.botsPerTeam) $('cu-bots').value = c.botsPerTeam; if (c.rounds) $('cu-rounds').value = c.rounds; if (c.economyMultiplier) $('cu-econ').value = c.economyMultiplier; if (c.abilityChargeMul) $('cu-abil').value = c.abilityChargeMul;
    if (c.spikeTimer) $('cu-spike').value = c.spikeTimer; if (c.buyPhase !== undefined) $('cu-buy').value = c.buyPhase; if (c.roundTimer) $('cu-roundtimer').value = c.roundTimer; if (c.timeLimit !== undefined) $('cu-timelimit').value = c.timeLimit;
    $('cu-econ-on').checked = c.economyEnabled !== false; $('cu-spike-on').checked = c.spikeEnabled !== false; $('cu-shields').checked = !!c.noShields; $('cu-error').textContent = '';
    this.showScreen('custom');
  }
  customContinue() {
    const c = {
      side: $('cu-side').value, difficulty: Number($('cu-diff').value), botsPerTeam: Number($('cu-bots').value), rounds: Number($('cu-rounds').value), economyMultiplier: Number($('cu-econ').value), abilityChargeMul: Number($('cu-abil').value),
      spikeTimer: Number($('cu-spike').value), buyPhase: Number($('cu-buy').value), roundTimer: Number($('cu-roundtimer').value), timeLimit: Number($('cu-timelimit').value),
      economyEnabled: $('cu-econ-on').checked, spikeEnabled: $('cu-spike-on').checked, noShields: $('cu-shields').checked,
    };
    try {
      if (c.spikeEnabled && c.spikeTimer < 20) throw new Error('Spike timer must be at least 20 s.');
      makeMode('custom', c);
      this.flow.custom = c; this.flow.difficultyTier = c.difficulty; this.flow.side = c.side; $('cu-error').textContent = '';
      this.openAgents();
    } catch (err) { $('cu-error').textContent = err.message; }
  }

  openAgents() {
    const m = MODES_BY_ID[this.flow.modeId];
    $('agent-flow-label').textContent = `${(m?.name || '').toUpperCase()} · ${(MAPS[this.flow.mapId]?.name || '').toUpperCase()} · TIER ${this.flow.difficultyTier} ${DIFFICULTY.tiers[this.flow.difficultyTier]?.name?.toUpperCase() || ''}`;
    const grid = $('agent-grid'); grid.innerHTML = '';
    for (const id of AGENT_ROLE_ORDER) {
      const a = AGENT_BY_ID[id]; if (!a) continue;
      const b = document.createElement('button'); b.className = 'agent-card' + (id === this.flow.agentId ? ' selected' : ''); b.dataset.agent = id; b.style.setProperty('--agent-color', a.color);
      b.innerHTML = `<div class="ag-glyph">${a.name[0]}</div><div class="ag-role">${esc(a.role)}</div><h3>${esc(a.name)}</h3><div class="ag-title">${esc(a.tagline)}</div><p>${esc(a.bio)}</p><div class="ag-kit">${['Q', 'E', 'C', 'X'].map(s => `<span>${s} · ${esc(a.abilities[s].name)}</span>`).join('')}</div>`;
      b.addEventListener('click', () => { this.flow.agentId = id; this.openAgents(); });
      grid.appendChild(b);
    }
    this.renderAgentKit();
    $('agent-back').style.display = this.flow.modeId === 'range' ? 'none' : '';
    this.showScreen('agent');
  }
  renderAgentKit() {
    const a = AGENT_BY_ID[this.flow.agentId] || AGENT_LIST[0]; const kit = $('agent-kit'); kit.style.setProperty('--agent-color', a.color);
    kit.innerHTML = ['Q', 'E', 'C', 'X'].map(s => {
      const d = a.abilities[s], meta = s === 'X' ? 'ULT · 7 PTS' : d.kind === 'signature' ? 'SIGNATURE · FREE' : '$' + d.cost + ' · MAX ' + d.maxCharges;
      return `<div class="kit"><b>${s} · ${esc(d.name)} <em>${meta}</em></b><span>${esc(d.type)}${d.carryOver ? ' · carries over (never stacks)' : ''}${d.killRecharge ? ' · recharges on ' + d.killRecharge + ' kills' : ''}${d.maxCharges > 1 ? ' · ' + d.maxCharges + ' charges' : ''}</span></div>`;
    }).join('');
    if (this.flow.modeId === 'replication') kit.innerHTML += '<div class="kit" style="grid-column:1/-1;border-left-color:var(--gold)"><b>REPLICATION RULE <em>MIRROR SQUAD</em></b><span>All five players on each team play ' + esc(a.name) + '.</span></div>';
  }
  agentBack() { if (this.flow.modeId === 'range') this.showMenu(); else if (this.flow.modeId === 'custom') this.openCustom(); else this.openDifficulty(); }

  startMatch() {
    const f = { modeId: this.flow.modeId, mapId: this.flow.mapId, difficultyTier: this.flow.difficultyTier, agentId: this.flow.agentId, side: this.flow.side || 'attack', custom: this.flow.custom ? { ...this.flow.custom } : null };
    this.profile.lastFlow = { modeId: f.modeId, mapId: f.mapId, difficultyTier: f.difficultyTier, agentId: f.agentId };
    Profile.saveProfile(this.profile);
    this.startWithFlow(f);
  }
  startWithFlow(f) {
    this.currentFlow = f; this.inPost = false; this.hideScreens();
    $('loading').classList.remove('hidden'); $('loading-text').textContent = `DEPLOYING · ${(MODES_BY_ID[f.modeId]?.name || f.modeId).toUpperCase()} · ${(MAPS[f.mapId]?.name || f.mapId).toUpperCase()}`;
    this.setMenuBackdrop(false);
    this.api.startGame(f);
  }
  enterGame(flow, game) {
    this.currentFlow = flow; this.inGame = true; this.inPost = false; this.hideScreens(); $('loading').classList.add('hidden');
    this.hud.attach(game); this.hud.frame(0.016);
    this.pushAccessibility();
  }

  // ------------------------------------------------------------ pause / escape / post
  onEscape() {
    const g = this.api.getGame(); if (!g || !this.inGame || this.inPost) return;
    if (g.paused) { if (this.screen === 'settings') return; this.resume(); return; }
    this.pause();
  }
  pause() {
    const g = this.api.getGame(); if (!g || g.ended) return;
    g.paused = true; g.uiBlocked = true; g.mouse.left = false; g.mouse.right = false; g.keys.clear(); this.api.releasePointer();
    this.showScreen('pause');
  }
  resume() {
    const g = this.api.getGame(); if (!g) return; g.paused = false; g.uiBlocked = !!g.buyOpen; g.lastTs = performance.now(); g.accumulator = 0;
    if (this.screen !== 'buy') this.hideScreens(); else this.showScreen('buy');
  }
  showPost(summary) {
    this.inPost = true;
    const delta = Profile.applyMatch(this.profile, summary); this.profile.level = Profile.levelFromXp(this.profile.xp);
    Profile.saveProfile(this.profile);
    try { queueMatchSync(summary, this.profile); queueProfileSync(this.profile); } catch (e) { /* offline queue failure must not block post screen */ }
    this.hud.closeBuy(); this.hud.showScoreboard(false); this.hud.detach(); this.api.releasePointer();
    renderPost($('post-shell'), summary, delta, this.profile, {
      onRematch: () => { const f = { ...(this.currentFlow || this.flow) }; if (f.custom) f.custom = { ...f.custom }; this.startWithFlow(f); },
      onSetup: () => { this.api.exitGame(); this.openModes(); },
      onMenu: () => { this.api.exitGame(); this.showMenu(); },
    });
    this.showScreen('post'); this.refreshMenu();
  }
  onMatchEnd() { /* summary UI is driven by showPost; kept as a hook for tests */ }

  // ------------------------------------------------------------ global bindings
  bindGlobal() {
    document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { const t = b.dataset.go; if (t === 'profile') this.openProfile(); else if (t === 'settings') this.openSettings('menu'); }));
    document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => { const t = b.dataset.back; if (t === 'menu') this.showMenu(); else if (t === 'mode') this.openModes(); else if (t === 'map') this.openMaps(); }));
    $('btn-play').addEventListener('click', () => this.openModes());
    $('btn-range').addEventListener('click', () => { this.flow.modeId = 'range'; this.flow.mapId = 'ascent'; this.flow.difficultyTier = 2; this.startMatch(); });
    $('btn-howto').addEventListener('click', () => { this.backTarget = 'menu'; $('screen-howto').querySelector('[data-back]').dataset.back = 'menu'; this.showScreen('howto'); });
    window.addEventListener('resize', () => { if (this.screen === 'map') { const c = $('map-grid').querySelector('canvas'); if (c) drawSchematic(c, MAPS[this.flow.mapId] || MAPS.ascent); } });
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape' || this.capturing) return;
      const g = this.api.getGame(); if (!g || g.ended) return;
      if (this.screen === 'settings') { e.preventDefault(); this.closeSettings(); }
      else if (this.screen === 'pause') { e.preventDefault(); this.resume(); }
      else if (this.screen === 'howto' && this.backTarget === 'pause') { e.preventDefault(); this.showScreen('pause'); }
      else if (this.screen === 'post' && g.ended) { /* post-match keeps its buttons */ }
    });
  }
  bindMenu() { /* menu buttons bound in bindGlobal */ }
  bindFlow() {
    $('cu-continue').addEventListener('click', () => this.customContinue());
    $('btn-lockin').addEventListener('click', () => this.startMatch());
    $('agent-back').addEventListener('click', () => this.agentBack());
  }
  bindPause() {
    $('pause-resume').addEventListener('click', () => this.resume());
    $('pause-settings').addEventListener('click', () => this.openSettings('pause'));
    $('pause-manual').addEventListener('click', () => { this.backTarget = this.api.getGame()?.paused ? 'pause' : 'menu'; $('screen-howto').querySelector('[data-back]').dataset.back = this.backTarget; this.showScreen('howto'); });
    $('pause-abandon').addEventListener('click', () => { this.api.exitGame(); this.showMenu(); });
    // manual back button returns to the right place (menu or pause)
    $('screen-howto').querySelector('[data-back]').addEventListener('click', () => { if (this.backTarget === 'pause' && this.api.getGame()) this.showScreen('pause'); else { this.showMenu(); } });
  }

  // ------------------------------------------------------------ settings / profile
  openSettings(returnTo) {
    this.settingsReturn = returnTo || 'menu'; this.settingsTab = this.settingsTab || 'controls';
    this.hideScreens(); $('screen-settings').classList.add('active'); this.screen = 'settings';
    renderSettings(this, this.settingsTab);
  }
  closeSettings() {
    if (this.settingsReturn === 'pause' && this.api.getGame() && this.api.getGame().paused) { this.showScreen('pause'); }
    else if (this.inGame && !this.inPost) { this.resume(); }
    else { this.showMenu(); }
  }
  openProfile() {
    const p = this.profile; const rk = Profile.rankFromMmr(p.mmr), lvl = Profile.levelFromXp(p.xp); const kd = p.deaths ? (p.kills / p.deaths).toFixed(2) : p.kills.toFixed(2); const wr = p.matches ? Math.round(p.wins / p.matches * 100) : 0;
    const unlocks = Profile.unlocksForLevel(lvl.level);
    const has = (lvlMin) => lvl.level >= lvlMin;
    const agentRows = AGENT_LIST.map(a => { const s = p.agentStats[a.id] || { matches: 0, wins: 0, kills: 0, deaths: 0, assists: 0 }; return `<tr><td><b>${esc(a.name)}</b> <span style="color:var(--dim)">${esc(a.role)}</span></td><td class="num">${s.matches}</td><td class="num">${s.wins}</td><td class="num">${s.matches ? Math.round(s.wins / s.matches * 100) + '%' : '—'}</td><td class="num">${s.kills}/${s.deaths}/${s.assists}</td></tr>`; }).join('');
    const mapRows = MAP_ORDER.map(id => { const s = p.mapStats[id] || { matches: 0, wins: 0 }; return `<tr><td><b>${esc(MAPS[id].name)}</b></td><td class="num">${s.matches}</td><td class="num">${s.wins}</td><td class="num">${s.matches ? Math.round(s.wins / s.matches * 100) + '%' : '—'}</td></tr>`; }).join('');
    $('profile-body').innerHTML = `
      <div class="profile-top">
        <div class="profile-panel">
          <div class="pp-head"><div class="rank-badge"><b>${rk.tier}</b><span>${['I', 'II', 'III'][rk.div - 1]}</span></div><div><div class="pp-name">${esc(p.name)}</div><div class="pp-sub">${rk.label} · ${p.mmr} MMR</div><div class="pp-sub">Level ${lvl.level} · ${lvl.into}/${lvl.need} XP</div><div class="xp-line" style="width:190px"><i style="width:${(lvl.into / lvl.need * 100).toFixed(0)}%"></i></div></div></div>
          <div class="stat-grid"><div class="stat-cell"><b>${p.matches}</b><span>MATCHES</span></div><div class="stat-cell"><b>${p.wins}</b><span>WINS</span></div><div class="stat-cell"><b>${wr}%</b><span>WIN RATE</span></div><div class="stat-cell"><b>${kd}</b><span>K / D</span></div><div class="stat-cell"><b>${p.kills}</b><span>TOTAL KILLS</span></div><div class="stat-cell"><b>${p.assists}</b><span>ASSISTS</span></div></div>
        </div>
        <div class="profile-panel">
          <h3>OPERATOR NAME</h3>
          <div class="cos-row"><input id="prof-name" type="text" maxlength="16" value="${esc(p.name)}" style="flex:1" /><button class="btn btn-small btn-primary" id="prof-name-save">SAVE NAME</button></div>
          <h3 style="margin-top:16px">COSMETICS <small style="letter-spacing:0.06em">unlocked by account level</small></h3>
          <div class="cos-row">
            <label style="font-size:10px;letter-spacing:0.12em;color:var(--muted)">GUN BUDDY <select id="prof-buddy"><option value="">None</option><option value="gem" ${has(2) ? '' : 'disabled'} ${p.gunBuddy === 'gem' ? 'selected' : ''}>Gem ${has(2) ? '' : '(Lv 2)'}</option><option value="ember" ${has(5) ? '' : 'disabled'} ${p.gunBuddy === 'ember' ? 'selected' : ''}>Ember ${has(5) ? '' : '(Lv 5)'}</option></select></label>
            <label style="font-size:10px;letter-spacing:0.12em;color:var(--muted)">SKIN TIER <select id="prof-tier"><option value="1" ${p.skinTier === 1 ? 'selected' : ''}>Tier 1 — Factory</option><option value="2" ${has(3) ? '' : 'disabled'} ${p.skinTier === 2 ? 'selected' : ''}>Tier 2 — Alloy ${has(3) ? '' : '(Lv 3)'}</option><option value="3" ${has(7) ? '' : 'disabled'} ${p.skinTier === 3 ? 'selected' : ''}>Tier 3 — Rails ${has(7) ? '' : '(Lv 7)'}</option></select></label>
            <label style="font-size:10px;letter-spacing:0.12em;color:var(--muted)">MELEE STANCE <select id="prof-melee"><option value="knife" ${p.meleeVariant === 'knife' ? 'selected' : ''}>Tactical Knife</option><option value="katana" ${has(4) ? '' : 'disabled'} ${p.meleeVariant === 'katana' ? 'selected' : ''}>Kurogane Katana ${has(4) ? '' : '(Lv 4)'}</option></select></label>
          </div>
          <div style="margin-top:12px;font-size:11px;color:var(--muted);line-height:1.6">${unlocks.map(u => `<span style="display:inline-block;margin-right:12px;color:${u.unlocked ? 'var(--teal)' : 'var(--dim)'}">${u.unlocked ? '✔' : '○'} Lv ${u.level}: ${esc(u.label)}</span>`).join('')}</div>
          <div style="margin-top:14px"><button class="btn btn-small btn-danger" id="prof-reset">RESET PROFILE</button></div>
        </div>
      </div>
      <div class="prof-tables">
        <div class="profile-panel"><h3>AGENT STATS</h3><table class="simple-table"><tr><th>AGENT</th><th class="num">MATCHES</th><th class="num">WINS</th><th class="num">WIN%</th><th class="num">K / D / A</th></tr>${agentRows}</table></div>
        <div class="profile-panel"><h3>MAP WIN RATE</h3><table class="simple-table"><tr><th>MAP</th><th class="num">MATCHES</th><th class="num">WINS</th><th class="num">WIN%</th></tr>${mapRows}</table></div>
      </div>`;
    $('prof-name-save').addEventListener('click', () => { const n = $('prof-name').value.trim().slice(0, 16) || 'Player'; this.profile.name = n; Profile.saveProfile(this.profile); try { queueProfileSync(this.profile); } catch (e) { /* ignore */ } this.refreshMenu(); this.openProfile(); });
    $('prof-buddy').addEventListener('change', (e) => { this.profile.gunBuddy = e.target.value || null; Profile.saveProfile(this.profile); });
    $('prof-tier').addEventListener('change', (e) => { this.profile.skinTier = Number(e.target.value); Profile.saveProfile(this.profile); });
    $('prof-melee').addEventListener('change', (e) => { this.profile.meleeVariant = e.target.value; Profile.saveProfile(this.profile); });
    $('prof-reset').addEventListener('click', () => { this.profile = this.api.resetProfile(); this.refreshMenu(); this.openProfile(); });
    this.showScreen('profile');
  }

  // ------------------------------------------------------------ settings push
  applyAccessibility() {
    const s = this.profile.settings, root = document.documentElement, body = document.body;
    root.style.setProperty('--ui-scale', String(s.uiScale ?? 1)); root.style.setProperty('--hud-opacity', String(s.hudOpacity ?? 1));
    body.classList.toggle('reduced-motion', !!s.reducedMotion);
    for (const c of ['cb-protanopia', 'cb-deuteranopia', 'cb-tritanopia']) body.classList.toggle(c, s.colorblind === c.slice(3));
  }
  pushAccessibility() { this.applyAccessibility(); }
  pushSettings(opts = {}) {
    this.applyAccessibility(); const g = this.api.getGame(), s = this.profile.settings;
    Profile.saveProfile(this.profile);
    try { queueProfileSync(this.profile); } catch (e) { /* ignore */ }
    if (g) {
      Object.assign(g.settings, s); g.settings.crosshair = { ...s.crosshair }; g.binds = { ...s.binds };
      const gr = {}; for (const k of ['renderScale', 'shadows', 'shadowSize', 'bloom', 'bloomStrength', 'ssao', 'fxaa', 'fog', 'grain', 'chroma', 'vignette', 'lut', 'envIntensity', 'dynamicRes', 'aaMode']) gr[k] = s[k];
      if (opts.graphics !== false && this.api.applyGraphics) this.api.applyGraphics(gr);
      else { g.fpsCap = s.fpsCap || 0; if (g.renderer) { g.dynScale = s.dynamicRes ? g.dynScale : 1; g.resize(); } }
      if (g.audio && g.audio.vol) { g.audio.vol.master = s.master; g.audio.vol.sfx = s.sfx; g.audio.vol.ambience = s.ambience; g.audio.vol.voice = s.voice; g.audio.vol.music = s.music; if (g.audio.setMaster) g.audio.setMaster(s.master); }
      if (g.settings.showFps !== undefined && $('fps-panel')) $('fps-panel').style.display = s.showFps ? 'block' : 'none';
      this.hud.applyCrosshair();
    }
  }
  onCaptureKey(e) {
    e.preventDefault(); e.stopPropagation(); const action = this.capturing; this.capturing = null;
    if (e.code === 'Escape') { renderSettings(this, 'keys'); return; }
    const binds = this.profile.settings.binds; const prev = binds[action];
    for (const k in binds) if (k !== action && binds[k] === e.code) binds[k] = prev; // swap on conflict
    binds[action] = e.code; this.pushSettings({ graphics: false }); renderSettings(this, 'keys');
  }

  // ------------------------------------------------------------ top-down placement (Controller E)
  bindPlacement() {
    const cv = $('placement-canvas');
    cv.addEventListener('mousemove', (e) => {
      const g = this.api.getGame(); if (!g || !g.placement) return; const p = placementMapHit(cv, g.map, e.clientX, e.clientY); g.movePlacement(p.x, p.z);
    });
    cv.addEventListener('mousedown', (e) => {
      e.preventDefault(); const g = this.api.getGame(); if (!g || !g.placement) return;
      if (e.button === 2) { g.cancelPlacement(); return; }
      if (e.button !== 0) return;
      const p = placementMapHit(cv, g.map, e.clientX, e.clientY);
      const ok = g.completePlacement(p.x, p.z); if (ok) { $('placement-overlay').classList.remove('active'); g.uiBlocked = false; this.hud.caption('Buy Menu', ''); }
    });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      const g = this.api.getGame(); if (!g || !g.placement) return; const pl = g.placement; if (pl.tx === undefined) return;
      const info = $('placement-info'); const d = Math.hypot(pl.tx - g.player.x, pl.tz - g.player.z);
      info.textContent = `TARGET ${Math.round(d)} m / ${pl.range} m · CLICK TO DEPLOY · RIGHT-CLICK OR ESC TO CANCEL`;
    });
  }
  onFrame(dt) {
    const g = this.api.getGame();
    if (g && g.placement) {
      const pl = $('placement-overlay'); if (!pl.classList.contains('active')) pl.classList.add('active');
      drawPlacement($('placement-canvas'), g);
    } else if ($('placement-overlay').classList.contains('active')) $('placement-overlay').classList.remove('active');
  }
}
