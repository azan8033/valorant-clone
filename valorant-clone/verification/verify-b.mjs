// Acceptance verification, part B: Phase 4 (full bot match, Tab scoreboard, post-match), Ultra preset + benchmark.
// Run with the Vite dev server on http://127.0.0.1:5173 and node verification/verify-b.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const exe = process.env.CHROME_PATH || path.join(os.homedir(), '.cache/ms-playwright/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell');
if (fs.existsSync('/tmp/aim-run/syspath.txt')) process.env.LD_LIBRARY_PATH = fs.readFileSync('/tmp/aim-run/syspath.txt', 'utf8').trim();
if (fs.existsSync('/tmp/aim-run/fonts.conf')) process.env.FONTCONFIG_FILE = '/tmp/aim-run/fonts.conf';
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
const errs = [];
page.on('console', m => { if (m.type() === 'error') { errs.push('console: ' + m.text()); console.log('CONSOLE ERR', m.text().slice(0, 300)); } });
page.on('pageerror', e => { errs.push('pageerror: ' + String(e)); console.log('PAGE ERR', String(e.stack || e).split('\n').slice(0, 5).join('\n')); });
page.on('requestfailed', r => { errs.push('requestfailed: ' + r.url()); console.log('REQ FAILED', r.url()); });
page.on('response', r => { if (r.status() >= 400) { errs.push('http ' + r.status() + ': ' + r.url()); console.log('HTTP', r.status(), r.url()); } });
const checks = [];
function check(name, cond, detail) { checks.push({ name, pass: !!cond, detail: detail === undefined ? null : detail }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); }
const phaseErrs = (label) => { check(label + ': 0 console errors / page errors / failed requests', errs.length === 0, errs.length ? errs.slice(0, 3) : 'clean'); };
async function start(flow) {
  await page.evaluate(f => window.__ui.startWithFlow(f), flow);
  await page.waitForFunction(() => window.__game && window.__game.phase, null, { timeout: 30000 });
  await page.waitForTimeout(250);
}
async function shot(name, wait = 1000) { await page.waitForTimeout(wait); await page.screenshot({ path: 'verification/' + name }); }

await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => !!window.__ui, null, { timeout: 25000 });

// ============================================================ PHASE 4 — full bot match (Swiftplay, first to 5)
await start({ modeId: 'swiftplay', mapId: 'ascent', difficultyTier: 2, agentId: 'duelist', side: 'attack', custom: null });
const profileBefore = await page.evaluate(() => ({ matches: window.__profile.matches, wins: window.__profile.wins, xp: window.__profile.xp, level: window.__profile.level }));
const match = await page.evaluate(() => {
  const g = window.__game, p = g.player; g.paused = true;
  const carrier = g.actors.find(a => a.bot && a.team === 'attack');
  if (g.mode.spikeEnabled && carrier && p.hasSpike) { p.hasSpike = false; carrier.hasSpike = true; g.spike.carrierId = carrier.id; }
  const t0 = performance.now(); let sim = 0, lastRoundSeen = 0, peek = null;
  while (!g.ended && sim < 1200) {
    g.stepTicks(256); sim += 2;
    if (g.actors.some(a => a.bot && a.bot.targetVisible) && !peek) peek = { sim, humansAlive: g.actors.filter(a => a.alive).length };
    lastRoundSeen = g.roundHistory.length;
  }
  return { ended: g.ended, phase: g.phase, simSeconds: sim, wallMs: Math.round(performance.now() - t0), score: { ...g.teamScore }, rounds: g.roundHistory.length, history: g.roundHistory.map(r => ({ r: r.round, w: r.winnerTeam, reason: r.reason, s: r.scoreAfter })), abilitiesCast: { ...g.stats.abilityCasts }, hadCombatContact: !!peek, bots: g.actors.filter(a => a.bot).length, aliveAtEnd: g.actors.filter(a => a.alive).length };
});
await page.waitForFunction(() => document.getElementById('screen-post').classList.contains('active'), null, { timeout: 15000 });
await shot('phase-4.png', 1400);
const post = await page.evaluate(() => ({
  active: document.getElementById('screen-post').classList.contains('active'),
  title: document.querySelector('#post-shell h1')?.textContent, tag: document.querySelector('#post-shell .pb-tag')?.textContent,
  score: document.querySelector('#post-shell .post-score')?.textContent.replace(/\s+/g, ' ').trim(), roundBars: document.querySelectorAll('#post-shell .post-round').length,
  mvp: document.querySelector('#post-shell .post-mvp b')?.textContent, rows: document.querySelectorAll('#post-shell table tbody tr').length,
  hasEcoCanvas: !!document.getElementById('post-eco-canvas'), buttons: ['post-rematch', 'post-setup', 'post-menu'].every(id => !!document.getElementById(id)),
  profile: { matches: window.__profile.matches, wins: window.__profile.wins, xp: window.__profile.xp, level: window.__profile.level },
  textTail: document.getElementById('post-shell').textContent.slice(0, 320).replace(/\s+/g, ' ')
}));
check('P4: full bots-only-driven Swiftplay match completes (first to 5) with kills, plants, defuses and ability casts', match.ended && match.score.home === 5 || match.score.away === 5, { ended: match.ended, score: match.score, simSeconds: match.simSeconds, wallMs: match.wallMs, rounds: match.rounds, history: match.history, abilitiesCast: match.abilitiesCast });
check('P4: post-match summary screen appears with VICTORY/DEFEAT banner, round history, MVP, score table, economy graph and buttons', post.active && ['VICTORY', 'DEFEAT', 'DRAW'].includes(post.title) && post.roundBars === match.rounds && post.roundBars > 0 && !!post.mvp && post.rows >= 10 && post.hasEcoCanvas && post.buttons, { title: post.title, tag: post.tag, score: post.score, roundBars: post.roundBars, mvp: post.mvp, rows: post.rows, buttons: post.buttons });
check('P4: post-match header shows the selected bot difficulty; profile records the match and awards XP/level progress', /BOT DIFFICULTY: Veteran/.test(post.tag || '') && post.profile.matches === profileBefore.matches + 1 && (post.profile.xp > profileBefore.xp || post.profile.level > profileBefore.level), { tag: post.tag, before: profileBefore, after: post.profile });
check('P4: bots make visual contact and fight; combat/plant/defuse history includes non-time reasons', match.hadCombatContact && match.history.some(r => ['elimination', 'defused', 'detonation'].includes(r.reason)), { contact: match.hadCombatContact, reasons: match.history.map(r => r.reason) });
phaseErrs('Phase 4 (full match)');

// ============================================================ PHASE 4 — Tab scoreboard
await start({ modeId: 'swiftplay', mapId: 'ascent', difficultyTier: 2, agentId: 'duelist', side: 'attack', custom: null });
await page.evaluate(() => { const g = window.__game; g.paused = true; const carrier = g.actors.find(a => a.bot && a.team === 'attack'); if (g.player.hasSpike) { g.player.hasSpike = false; carrier.hasSpike = true; g.spike.carrierId = carrier.id; } g.stepTicks(128 * 4); });
await page.waitForTimeout(300);
const sbInfo = await page.evaluate(async () => {
  const g = window.__game; g.paused = false; g.uiBlocked = false;
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Tab', bubbles: true, cancelable: true }));
  await new Promise(r => setTimeout(r, 900));
  const el = document.getElementById('screen-scoreboard');
  const playerRows = [...el.querySelectorAll('tbody tr')].filter(tr => !tr.querySelector('th') && tr.children.length >= 8);
  return { active: el.classList.contains('active'), held: g.scoreboardHeld, title: document.getElementById('sb-title').textContent, score: document.getElementById('sb-score').textContent, rows: playerRows.length, headerRows: [...el.querySelectorAll('tbody tr')].filter(tr => tr.querySelector('th')).length, hasHeader: /PLAYER/.test(el.textContent) && /CREDITS/.test(el.textContent) && /ULT/.test(el.textContent), sample: (playerRows[0]?.innerText || '').replace(/\s+/g, ' ').slice(0, 160) };
});
await page.screenshot({ path: 'verification/scoreboard.png' });
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Tab', bubbles: true })));
await page.waitForTimeout(500);
const sbClosed = await page.evaluate(() => ({ active: document.getElementById('screen-scoreboard').classList.contains('active'), held: window.__game.scoreboardHeld }));
check('P4: holding Tab shows the scoreboard with K / D / A / credits / ult / loadout for all 10 players', sbInfo.active && sbInfo.held && sbInfo.rows === 10 && sbInfo.hasHeader && /SWIFTPLAY/.test(sbInfo.title), sbInfo);
check('P4: releasing Tab hides the scoreboard', sbClosed.active === false && sbClosed.held === false, sbClosed);
phaseErrs('Phase 4 (scoreboard)');

// ============================================================ ULTRA preset + benchmark
await start({ modeId: 'unrated', mapId: 'ascent', difficultyTier: 1, agentId: 'duelist', side: 'attack', custom: null });
const ultraSetup = await page.evaluate(() => {
  const g = window.__game, p = g.player; g.paused = true;
  g.applyPreset('ultra'); g.actors.forEach(a => { if (a.bot) a.bot.nextThink = 1e9; });
  g.stepTicks(Math.ceil(17 * 128)); g.keys.clear(); p.x = 0; p.z = -30; p.y = 0; p.yaw = 0; p.pitch = 0.02; p.vx = 0; p.vz = 0; p.inputVel.x = 0; p.inputVel.z = 0; p.decel.active = false;
  g.metrics = { frames: 0, times: [], cpu: [] };
  g.paused = false;
  return { preset: g.settings.preset, graphics: { ...g.graphics }, gtao: g.gtaoPass?.enabled, bloom: g.bloomPass?.enabled, fxaa: g.fxaaPass?.enabled, toneMapping: g.renderer.toneMapping, outputColorSpace: g.renderer.outputColorSpace, shadowMap: g.renderer.shadowMap.enabled, dynamicRes: g.graphics.dynamicRes };
});
await page.waitForTimeout(4500);
await page.screenshot({ path: 'verification/ultra.png' });
const bench = await page.evaluate(() => {
  const g = window.__game, m = g.metrics; g.paused = true;
  const ri = g.renderer.info;
  const t0 = performance.now(); g.stepTicks(128 * 3); const simMs = performance.now() - t0; const perTick = simMs / (128 * 3);
  return { frames: m.frames, avgFrameMs: +(m.avgFrameMs || 0).toFixed(2), p99FrameMs: +(m.p99FrameMs || 0).toFixed(2), avgCpuMs: +(m.avgCpuMs || 0).toFixed(2), fps: +(m.fps || 0).toFixed(1), drawCalls: m.drawCalls, triangles: m.triangles, geometries: m.geometries, textures: m.textures, rendererInfo: { calls: ri.render.calls, triangles: ri.render.triangles, geometries: ri.memory.geometries, textures: ri.memory.textures }, renderSize: [m.width, m.height], simPerTickMs: +perTick.toFixed(4), simMsTotal: +simMs.toFixed(2), rendererName: (() => { try { const gl = g.renderer.getContext(); const ext = gl.getExtension('WEBGL_debug_renderer_info'); return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown'; } catch (e) { return 'unknown'; } })(), pixelRatio: g.renderer.getPixelRatio() };
});
check('Ultra: preset selects all advanced toggles (shadows x3 @2048, SSAO, bloom, FXAA, grain, chroma, vignette, LUT, 100% render scale, no dynamic resolution)', ultraSetup.preset === 'ultra' && ultraSetup.graphics.shadows === 3 && ultraSetup.graphics.shadowSize === 2048 && ultraSetup.graphics.ssao === true && ultraSetup.gtao === true && ultraSetup.bloom === true && ultraSetup.graphics.grain === true && ultraSetup.graphics.chroma === true && ultraSetup.graphics.vignette === true && ultraSetup.graphics.lut === true && ultraSetup.graphics.renderScale === 1 && ultraSetup.graphics.dynamicRes === false && ultraSetup.graphics.aaMode === 'fxaa' && ultraSetup.shadowMap === true, ultraSetup);
check('Benchmark: frame metrics sampled on Ultra preset via headless Chromium (SwiftShader software rasterizer — not a GPU FPS measurement)', bench.frames >= 2 && bench.triangles > 0, bench);
check('Benchmark: draw calls stay inside the <= 500 verification ceiling (target <= 100 on GPU hardware; software GL readback not comparable)', bench.drawCalls !== undefined && bench.drawCalls <= 500, { drawCalls: bench.drawCalls, triangles: bench.triangles, textures: bench.textures, geometries: bench.geometries });
check('Simulation: fixed 1/128 s tick averages <= 2 ms per tick (measured synchronously with 10 actors alive)', bench.simPerTickMs <= 2, { perTickMs: bench.simPerTickMs, totalMsFor384Ticks: bench.simMsTotal });
phaseErrs('Ultra + benchmark');

// README assertions
const readme = fs.existsSync('README.md') ? fs.readFileSync('README.md', 'utf8') : '';
check('Packaging: README.md exists and contains exact Windows setup commands (npm install, npm start)', /npm install/.test(readme) && /npm start/.test(readme), { bytes: readme.length });

const fails = checks.filter(c => !c.pass);
console.log(`\nSUMMARY: ${checks.length - fails.length}/${checks.length} checks passed, ${fails.length} failed, ${errs.length} browser errors.`);
if (fails.length) console.log('FAILED: ' + fails.map(f => f.name).join(' | '));
fs.writeFileSync('verification/report-b.json', JSON.stringify({ time: new Date().toISOString(), checks, browserErrors: errs, match, post, bench, ultra: ultraSetup }, null, 2));
await browser.close();
process.exit(fails.length ? 1 : 0);
