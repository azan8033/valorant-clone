import { rankFromMmr } from './profile.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDur = (s) => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const REASON = { elimination: 'Elimination', defused: 'Defused', detonation: 'Detonated', time: 'Time expired' };

function badgeHtml(rank, big) {
  if (!rank) return '';
  return `<div class="rank-badge" style="${big ? '' : ''}"><b>${esc(rank.tier)}</b><span>${['I', 'II', 'III'][rank.div - 1]}</span></div>`;
}

export function renderPost(shell, summary, delta, profile, handlers) {
  const m = summary.mode, me = summary.playerRow;
  const title = summary.homeWon === true ? 'VICTORY' : summary.homeWon === false ? 'DEFEAT' : 'DRAW';
  const cls = summary.homeWon === true ? 'win' : 'lose';
  const rounds = summary.roundHistory || [];
  const shownDelta = delta || { delta: 0, xpGained: 0 };
  const rankBefore = shownDelta.rankBefore, rankAfter = shownDelta.rankAfter;
  const dcls = shownDelta.delta > 0 ? 'up' : shownDelta.delta < 0 ? 'down' : 'flat';
  const dtxt = summary.isRanked ? (shownDelta.delta > 0 ? '+' + shownDelta.delta + ' RR' : shownDelta.delta < 0 ? shownDelta.delta + ' RR' : '±0 RR') : (summary.modeId === 'range' ? 'PRACTICE' : 'UNRATED');
  const mvp = summary.mvp || null;
  const dur = summary.duration || 0;

  const roundBars = rounds.length
    ? rounds.map(r => `<div class="post-round ${r.winnerTeam === 'home' ? 'win' : 'lose'}${r.reason === 'time' && r.winnerTeam !== 'home' ? ' losspl' : ''}" title="Round ${r.round}: ${r.winnerTeam === 'home' ? 'Won' : 'Lost'} by ${REASON[r.reason] || r.reason} (${r.scoreAfter[0]}–${r.scoreAfter[1]})"><span>${r.round}</span></div>`).join('')
    : `<span style="color:var(--dim);font-size:12px">No completed rounds in this session.</span>`;

  const rows = summary.rows || [];
  const tableRows = rows.map((r, i) => `<tr class="${r.isPlayer ? 'me' : ''}"><td class="num">${i + 1}</td><td>${esc(r.name)}${r.isPlayer ? ' (YOU)' : ''}</td><td>${esc(r.agentName)} <span style="color:var(--dim)">${esc(r.role)}</span></td><td class="num">${r.kills}</td><td class="num">${r.deaths}</td><td class="num">${r.assists}</td><td class="num">${r.headshots}</td><td class="num">${r.damage}</td><td>${esc(r.loadout)}</td></tr>`).join('');

  const diffText = summary.difficulty || `Tier ${summary.tier}`;
  const econNote = summary.mode.economyEnabled ? 'Team credits after each round' : 'Economy disabled in this mode';

  shell.innerHTML = `
    <div class="post-banner">
      <div class="pb-tag">${esc(summary.modeName)} · ${esc(summary.mapName)} · BOT DIFFICULTY: ${esc(diffText)}</div>
      <h1 class="${cls}">${title}</h1>
      <div class="pb-sub">${esc(m.win_condition || '')} · ${fmtDur(dur)} played${summary.modeId === 'deathmatch' ? ' · ' + esc(m.win_condition || '') : ''}</div>
      <div class="post-score"><span>YOUR TEAM</span>${summary.score.home}<span style="font-size:22px;color:var(--dim)">:</span>${summary.score.away}<span>ENEMY TEAM</span></div>
      ${summary.modeId === 'deathmatch' ? `<div class="pb-sub" style="margin-top:6px">YOUR KILLS ${me ? me.kills : 0} · LEADER ${summary.score.away}</div>` : ''}
    </div>
    <div class="post-grid">
      <div class="post-card">
        <h3>ROUND HISTORY <span style="float:right;color:var(--teal)">${rounds.filter(r => r.winnerTeam === 'home').length}W — ${rounds.filter(r => r.winnerTeam === 'away').length}L</span></h3>
        <div class="post-rounds-wrap"><div class="post-rounds">${roundBars}</div></div>
        <h3 style="margin-top:10px">ECONOMY <span style="float:right;color:var(--dim);letter-spacing:0.04em;text-transform:none">${econNote}</span></h3>
        <canvas id="post-eco-canvas" width="700" height="150"></canvas>
      </div>
      <div class="post-card">
        <h3>RANK & PROGRESSION</h3>
        <div class="post-rank">
          ${badgeHtml(rankBefore)}
          ${summary.isRanked ? `<div style="color:var(--dim);font-size:18px">→</div>${badgeHtml(rankAfter)}` : ''}
          <div class="pr-txt"><b>${esc(rankAfter ? rankAfter.label : 'Unranked')}</b><span>${summary.isRanked ? `${shownDelta.mmrBefore ?? profile.mmr} → ${shownDelta.mmrAfter ?? profile.mmr} MMR · Level ${profile.level?.level ?? shownDelta.levelAfter ?? 1}` : `Level ${shownDelta.levelAfter ?? 1} · +${shownDelta.xpGained ?? 0} XP`}</span></div>
          <div class="delta ${dcls}">${dtxt}</div>
        </div>
        ${(shownDelta.newlyUnlocked || []).length ? `<div style="margin-top:10px;font-size:11px;color:var(--gold);letter-spacing:0.06em">UNLOCKED: ${shownDelta.newlyUnlocked.map(u => esc(u.label)).join(' · ')}</div>` : ''}
        <h3 style="margin-top:16px">MATCH MVP</h3>
        <div class="post-mvp"><div class="mvp-glyph">★</div><div><b>${mvp ? esc(mvp.name) + (mvp.isPlayer ? ' (YOU)' : '') : '—'}</b><span>${mvp ? `${esc(mvp.agentName)} · ${mvp.kills} / ${mvp.deaths} / ${mvp.assists} · ${mvp.damage} dmg · ${esc(mvp.loadout)}` : ''}</span></div></div>
        <h3 style="margin-top:16px">YOUR MATCH</h3>
        <div class="stat-grid">
          <div class="stat-cell"><b>${me ? me.kills : 0}</b><span>KILLS</span></div>
          <div class="stat-cell"><b>${me ? me.deaths : 0}</b><span>DEATHS</span></div>
          <div class="stat-cell"><b>${me ? me.assists : 0}</b><span>ASSISTS</span></div>
          <div class="stat-cell"><b>${me ? Math.round(me.damage) : 0}</b><span>DAMAGE</span></div>
          <div class="stat-cell"><b>${me ? me.headshots : 0}</b><span>HEADSHOTS</span></div>
          <div class="stat-cell"><b>${esc(me ? me.agentName : '—')}</b><span>AGENT</span></div>
        </div>
        <div style="margin-top:10px;font-size:10.5px;color:var(--dim);letter-spacing:0.05em;line-height:1.5">Bot difficulty: <b style="color:#dbe5ef">${esc(diffText)}</b>. You can pick a different tier for the next match in the Main Menu.</div>
      </div>
    </div>
    <div class="post-card">
      <h3>SCOREBOARD — K / D / A / HEADSHOTS / DAMAGE / LOADOUT</h3>
      <table class="sb-table"><tr><th class="num">#</th><th>PLAYER</th><th>AGENT</th><th class="num">K</th><th class="num">D</th><th class="num">A</th><th class="num">HS</th><th class="num">DMG</th><th>LOADOUT</th></tr>${tableRows}</table>
    </div>
    <div class="post-btns">
      <button class="btn btn-primary btn-xl" id="post-rematch">REMATCH <span class="arrow">→</span></button>
      <button class="btn btn-ghost" id="post-setup">CHANGE MODE / MAP / DIFFICULTY</button>
      <button class="btn btn-ghost" id="post-menu">MAIN MENU</button>
    </div>`;

  drawEco(document.getElementById('post-eco-canvas'), summary.economyHistory || [], summary);
  document.getElementById('post-rematch')?.addEventListener('click', () => handlers.onRematch?.());
  document.getElementById('post-setup')?.addEventListener('click', () => handlers.onSetup?.());
  document.getElementById('post-menu')?.addEventListener('click', () => handlers.onMenu?.());
}

function drawEco(canvas, hist, summary) {
  if (!canvas) return; const ctx = canvas.getContext('2d'); const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H); ctx.fillStyle = 'rgba(6,10,16,0.55)'; ctx.fillRect(0, 0, W, H);
  if (!hist.length) {
    ctx.fillStyle = '#64758a'; ctx.font = '600 15px "Segoe UI", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('No economy data for this mode', W / 2, H / 2); return;
  }
  const padL = 46, padR = 14, padT = 14, padB = 24; const maxV = Math.max(9000, ...hist.map(h => Math.max(h.home, h.away)));
  const x = (i) => padL + (hist.length <= 1 ? (W - padL - padR) / 2 : (i / (hist.length - 1)) * (W - padL - padR));
  const y = (v) => H - padB - (v / maxV) * (H - padT - padB);
  ctx.strokeStyle = 'rgba(255,255,255,0.1)'; ctx.fillStyle = '#64758a'; ctx.font = '10px Consolas, monospace'; ctx.textAlign = 'right'; ctx.lineWidth = 1;
  for (let k = 0; k <= 3; k++) { const v = (maxV / 3) * k, yy = y(v); ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(W - padR, yy); ctx.stroke(); ctx.fillText('$' + Math.round(v / 1000) + 'k', padL - 6, yy + 3); }
  const series = [['home', '#3ee0c4'], ['away', '#ff5f6d']];
  for (const [key, col] of series) {
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 2.4; ctx.beginPath();
    hist.forEach((h, i) => { const px = x(i), py = y(h[key]); if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }); ctx.stroke();
    hist.forEach((h, i) => { ctx.beginPath(); ctx.arc(x(i), y(h[key]), 3, 0, Math.PI * 2); ctx.fill(); });
  }
  ctx.fillStyle = '#92a3b5'; ctx.font = '10px Consolas, monospace'; ctx.textAlign = 'center';
  const step = Math.max(1, Math.ceil(hist.length / 13));
  hist.forEach((h, i) => { if (i % step === 0 || i === hist.length - 1) ctx.fillText('R' + h.round, x(i), H - 7); });
  ctx.textAlign = 'left'; ctx.fillStyle = '#3ee0c4'; ctx.fillText('■ YOUR TEAM', padL + 6, padT + 8); ctx.fillStyle = '#ff5f6d'; ctx.fillText('■ ENEMY', padL + 96, padT + 8);
  if (summary.mode.id === 'range') ctx.fillText('practice — economy disabled', W / 2, H / 2);
}

export { rankFromMmr };
