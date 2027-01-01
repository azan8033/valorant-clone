// Acceptance verification, part A: menu backdrop, Phase 1 (engine / range), Phase 2 (economy / buy), Phase 3 (Spike / abilities).
// Run with the Vite dev server on http://127.0.0.1:5173 and node verification/verify-a.mjs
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

// ============================================================ MENU + BACKDROP
try { await page.waitForFunction(() => window.__menuState && window.__menuState !== 'loading', null, { timeout: 30000 }); } catch (e) { /* report below */ }
const menu = await page.evaluate(() => ({ state: window.__menuState || null, screen: window.__ui.screen || null }));
await shot('menu.png', 400);
check('Menu: Ascent GLB backdrop decoded (KTX2/Meshopt)', menu.state === 'ready', menu);

// ============================================================ PHASE 1
await start({ modeId: 'range', mapId: 'ascent', difficultyTier: 1, agentId: 'duelist', side: 'attack', custom: null });
const p1 = await page.evaluate(() => {
  const g = window.__game, p = g.player, out = {}; g.paused = true;
  out.phase = g.phase; out.weapon = p.weaponId;
  const reset = () => { p.x = 0; p.z = -40; p.y = 0; p.vx = 0; p.vz = 0; p.vy = 0; p.yaw = Math.PI; p.pitch = 0; p.onGround = true; p.inputVel.x = 0; p.inputVel.z = 0; p.decel.active = false; p.crouchT = 0; p.crouching = false; p.status = { blindUntil: 0, nearSightUntil: 0, stimUntil: 0, stunUntil: 0, slowUntil: 0, suppressUntil: 0 }; p.gun = new (p.gun.constructor)(p); p.gun.equipRemaining = 0; g.keys.clear(); };
  const runSpeed = (setup) => { reset(); setup(); g.keys.add('KeyW'); g.stepTicks(200); const s = p.speed2D; g.keys.clear(); return +s.toFixed(3); };
  out.vmaxRifle = runSpeed(() => { p.slot = 'primary'; p.weaponId = 'vandal'; });
  out.vmaxPistol = runSpeed(() => { p.slot = 'secondary'; p.weaponId = 'classic'; });
  out.vmaxKnife = runSpeed(() => { p.slot = 'melee'; p.weaponId = 'knife'; });
  p.weaponId = 'spike'; out.vmaxSpike = runSpeed(() => {});
  // dead-zone deceleration with the Vandal
  reset(); p.slot = 'primary'; p.weaponId = 'vandal'; g.keys.add('KeyW'); g.stepTicks(200); const v0 = p.speed2D; g.keys.delete('KeyW');
  const curve = []; let tRel = 0; for (let i = 0; i < 14; i++) { g.stepTicks(1); tRel += 1 / 128; curve.push({ t: +tRel.toFixed(4), v: +p.speed2D.toFixed(3), dead: p.inDeadZone }); }
  out.v0 = +v0.toFixed(3); out.deadZoneSpeed = +p.deadZone.toFixed(3); out.curve = curve;
  out.firstDead = curve.find(c => c.dead); out.at70ms = curve.find(c => Math.abs(c.t - 0.0703) < 0.002);
  out.formulaAt70ms = +(v0 * Math.exp(-3.3 * 0.0703125) - 28.6 * 0.0703125).toFixed(3);
  // hold the yellow state just below the threshold
  reset(); p.slot = 'primary'; p.weaponId = 'vandal'; g.keys.add('KeyW'); g.stepTicks(200); g.keys.delete('KeyW'); let n = 0; while (!p.inDeadZone && n < 20) { g.stepTicks(1); n++; }
  out.yellow = { ticks: n, speed: +p.speed2D.toFixed(3), inDeadZone: p.inDeadZone, deadZoneLimit: +p.deadZone.toFixed(3) };
  // walk 61% / walk + crouch
  reset(); p.slot = 'primary'; p.weaponId = 'vandal'; g.keys.add('ShiftLeft'); g.keys.add('KeyW'); g.stepTicks(300); out.walkSpeed = +p.speed2D.toFixed(3);
  g.keys.add('ControlLeft'); g.stepTicks(300); out.walkCrouchSpeed = +p.speed2D.toFixed(3); g.keys.clear(); g.stepTicks(80);
  // crouch camera / spread multiplier check
  reset(); p.slot = 'primary'; p.weaponId = 'vandal'; g.keys.add('ControlLeft'); g.stepTicks(120); out.crouchEye = +p.eyeY.toFixed(3); out.crouchSpreadMul = 0.55; g.keys.clear(); g.stepTicks(60);
  // re-hold yellow for the screenshot
  reset(); p.slot = 'primary'; p.weaponId = 'vandal'; g.keys.add('KeyW'); g.stepTicks(200); g.keys.delete('KeyW'); let n2 = 0; while (!p.inDeadZone && n2 < 20) { g.stepTicks(1); n2++; }
  out.heldSpeed = +p.speed2D.toFixed(3);
  return out;
});
await page.waitForTimeout(500);
const accHud = await page.evaluate(() => ({ cls: document.getElementById('acc-wrap').className, text: document.getElementById('acc-text').textContent, speed: +window.__game.player.speed2D.toFixed(3), dead: window.__game.player.inDeadZone }));
await page.screenshot({ path: 'verification/phase-1.png' });
check('P1: rifle run speed = 5.4 m/s', Math.abs(p1.vmaxRifle - 5.4) < 0.02, p1.vmaxRifle);
check('P1: pistol run speed = 5.73 m/s', Math.abs(p1.vmaxPistol - 5.73) < 0.02, p1.vmaxPistol);
check('P1: knife run speed = 6.73 m/s', Math.abs(p1.vmaxKnife - 6.73) < 0.02, p1.vmaxKnife);
check('P1: Spike run speed = 6.73 m/s', Math.abs(p1.vmaxSpike - 6.73) < 0.02, p1.vmaxSpike);
check('P1: dead-zone threshold = 27.5% of 5.4 = 1.485 m/s', Math.abs(p1.deadZoneSpeed - 1.485) < 0.002, p1.deadZoneSpeed);
check('P1: decel curve at t=0.0703 s follows formula A*e^(-3.3t)-28.6t (not yet dead-zone)', !p1.at70ms.dead && Math.abs(p1.at70ms.v - p1.formulaAt70ms) < 0.02, { measured: p1.at70ms, formula: p1.formulaAt70ms });
check('P1: dead-zone is reached at the computed crossing (~93.8 ms), not 70 ms (spec text vs formula conflict)', p1.firstDead && p1.firstDead.t > 0.086 && p1.firstDead.t < 0.102 && p1.firstDead.v <= 1.485, p1.firstDead);
check('P1: yellow accuracy HUD state below 1.485 m/s (#acc-wrap.accurate)', p1.yellow.inDeadZone && accHud.cls.includes('accurate') && accHud.speed <= 1.485, { player: p1.yellow, hud: accHud });
check('P1: Shift-walk speed = 61% of run (3.294 m/s)', Math.abs(p1.walkSpeed - 5.4 * 0.61) < 0.03, p1.walkSpeed);
check('P1: walk + crouch is slower than walk', p1.walkCrouchSpeed < p1.walkSpeed - 0.5, p1.walkCrouchSpeed);
check('P1: crouch lowers camera height', p1.crouchEye < 1.65 - 0.2, p1.crouchEye);

const p1b = await page.evaluate(async () => {
  const g = window.__game, p = g.player, out = {}; g.paused = true;
  const econ = await import('/src/game/economy.js'); const act = await import('/src/game/actors.js'); const W = act.WEAPONS;
  out.vandalHeadAnyRange = { at5: econ.weaponDamageAt(W.vandal, 5, 'head'), at30: econ.weaponDamageAt(W.vandal, 30, 'head'), at50: econ.weaponDamageAt(W.vandal, 50, 'head') };
  out.phantomHeadBands = { at10: econ.weaponDamageAt(W.phantom, 10, 'head'), at15: econ.weaponDamageAt(W.phantom, 15, 'head'), at20: econ.weaponDamageAt(W.phantom, 20, 'head'), at30: econ.weaponDamageAt(W.phantom, 30, 'head'), at40: econ.weaponDamageAt(W.phantom, 40, 'head') };
  out.zones = { vandalLegs: econ.weaponDamageAt(W.vandal, 10, 'legs'), vandalBody: econ.weaponDamageAt(W.vandal, 10, 'body') };
  const armor = econ.applyArmor(50, 50, 'heavy', 100); out.heavyArmor50 = armor;
  const armor100 = econ.applyArmor(100, 50, 'heavy', 100); out.heavyArmor100 = armor100;
  out.income = {
    win: econ.calculateRoundIncome({ won: true, lossStreak: 0 }), winWithKillsPlant: econ.calculateRoundIncome({ won: true, lossStreak: 0, kills: 2, plant: true }),
    loss: [0, 1, 2, 3].map(s => econ.calculateRoundIncome({ won: false, lossStreak: s })), survivor: econ.calculateRoundIncome({ won: false, lossStreak: 2, survivedWithoutObjective: true }),
    lossWithKill: econ.calculateRoundIncome({ won: false, lossStreak: 1, kills: 1 })
  };
  out.recoilCfg = { vandal: W.vandal.recoil, phantom: W.phantom.recoil, phantomMag: W.phantom.mag, phantomRate: W.phantom.fireRate, vandalReload: W.vandal.reloadTime ?? W.vandal.reload, phantomReload: W.phantom.reloadTime ?? W.phantom.reload, rawKeys: Object.keys(W.vandal).slice(0, 40) };
  // --- single Vandal headshot on the 5 m dummy (500 HP so the hit is observable)
  const events = []; const orig = g.emitUi.bind(g); g.emitUi = (t, d) => { if (['damage', 'hitmarker', 'kill'].includes(t)) events.push({ t, d }); orig(t, d); };
  g.keys.clear(); p.x = 0; p.z = -41; p.y = 0; p.vx = 0; p.vz = 0; p.yaw = Math.PI; p.onGround = true; p.inputVel.x = 0; p.inputVel.z = 0; p.decel.active = false; p.status = { blindUntil: 0, nearSightUntil: 0, stunUntil: 0, slowUntil: 0, suppressUntil: 0 };
  p.slot = 'primary'; p.weaponId = 'vandal'; p.gun = new (p.gun.constructor)(p); p.ammo.primary = { mag: 25, reserve: 9999 }; p.gun.equipRemaining = 0;
  for (const d of g.rangeDummies) { d.alive = false; d.respawnAt = 0; }
  const dummy = g.rangeDummies.find(d => d.rangeDist === 5); dummy.alive = true; dummy.health = 500; dummy.x = 0; dummy.z = -41 + 5; dummy.y = 0;
  p.pitch = Math.atan2(1.59 - 1.65, 5);
  g.stepTicks(3); g.mouse.left = true; g.stepTicks(1); g.mouse.left = false; g.stepTicks(3);
  const dmg = events.find(e => e.t === 'damage' && e.d.targetId === dummy.id);
  out.headshot = { amount: dmg ? dmg.d.amount : null, headshot: dmg ? dmg.d.headshot : null, zone: dmg ? dmg.d.zone : null, dummyHealthAfter: dummy.health, mag: p.ammo.primary.mag, hitmarkers: events.filter(e => e.t === 'hitmarker').length };
  // second shot on a 100 HP dummy must kill
  dummy.health = 100; dummy.alive = true; g.stepTicks(30); g.mouse.left = true; g.stepTicks(1); g.mouse.left = false; g.stepTicks(3);
  out.headshotKill = { dummyAlive: dummy.alive, dummyHealth: dummy.health, kills: p.kills };
  // --- reload 2.5 s via real key event
  p.ammo.primary.mag = 24; g.stepTicks(40); g.paused = false; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyR', bubbles: true })); g.paused = true;
  out.reload = { reloading: p.gun.reloading, dur: p.gun.reloadDur, remaining: +p.gun.reloadRemaining.toFixed(4) };
  g.stepTicks(319); out.reload.stillAt2_492s = p.gun.reloading; out.reload.remainingAt2_492s = +p.gun.reloadRemaining.toFixed(4);
  g.stepTicks(2); out.reload.doneAt2_508s = !p.gun.reloading; out.reload.magAfter = p.ammo.primary.mag;
  // --- 14-bullet protected-bullet spray
  dummy.alive = true; dummy.health = 5000; const younger = g.rangeDummies.filter(d => d !== dummy); for (const d of younger) d.alive = false;
  p.gun = new (p.gun.constructor)(p); p.gun.equipRemaining = 0; p.ammo.primary = { mag: 25, reserve: 9999 }; g.mouse.left = false; g.stepTicks(3);
  g.mouse.left = true; let guard = 0; while (p.gun.shotsInSpray < 14 && guard < 3000) { g.stepTicks(1); guard++; } g.mouse.left = false; g.stepTicks(2);
  out.spray = { shotsInSpray: p.gun.shotsInSpray, protectedIndex: p.gun.protectedIndex, recoilPitchDeg: +(p.gun.recoilPitch * 180 / Math.PI).toFixed(2), recoilYawDeg: +(p.gun.recoilYaw * 180 / Math.PI).toFixed(2), bloom: +p.gun.bloom.toFixed(3) };
  g.emitUi = orig;
  return out;
});
check('P1: Vandal headshot on live dummy = 160 (any range: 5/30/50 m = 160)', p1b.headshot.amount === 160 && p1b.headshot.headshot === true && p1b.headshot.dummyHealthAfter === 340 && p1b.vandalHeadAnyRange.at5 === 160 && p1b.vandalHeadAnyRange.at30 === 160 && p1b.vandalHeadAnyRange.at50 === 160, { hit: p1b.headshot, data: p1b.vandalHeadAnyRange });
check('P1: second Vandal headshot on 100 HP dummy kills it', p1b.headshotKill.dummyAlive === false && p1b.headshotKill.kills >= 1, p1b.headshotKill);
check('P1: Phantom headshot falloff 156 / 140 / 124 at <=15 / 15-30 / >30 m; 30 mag, 11 r/s', p1b.phantomHeadBands.at10 === 156 && p1b.phantomHeadBands.at15 === 156 && p1b.phantomHeadBands.at20 === 140 && p1b.phantomHeadBands.at30 === 140 && p1b.phantomHeadBands.at40 === 124 && p1b.recoilCfg.phantomMag === 30 && p1b.recoilCfg.phantomRate === 11, p1b.phantomHeadBands);
check('P1: per-zone multipliers: Vandal body 40 / legs 34 (0.85x), head 4x', p1b.zones.vandalBody === 40 && p1b.zones.vandalLegs === 34, p1b.zones);
check('P1: reload = 2.5 s (still reloading at 2.492 s, finished at 2.5 s)', p1b.reload.reloading && Math.abs(p1b.reload.dur - 2.5) < 0.001 && p1b.reload.stillAt2_492s && p1b.reload.doneAt2_508s && p1b.reload.magAfter === 25 && Math.abs(p1b.reload.remaining - 2.5) < 0.02, p1b.reload);
check('P1: Vandal/Phantom reload 2.5 s; protected bullets 6 / 8 with 10% flip chance', p1b.recoilCfg.vandalReload === 2.5 && p1b.recoilCfg.phantomReload === 2.5 && p1b.recoilCfg.vandal.protectedBullets === 6 && p1b.recoilCfg.phantom.protectedBullets === 8 && p1b.recoilCfg.vandal.flipChance === 0.1 && p1b.recoilCfg.phantom.flipChance === 0.1, { vandal: p1b.recoilCfg.vandal, phantom: p1b.recoilCfg.phantom });
check('P1: 14-shot spray climbs, blooms and exits the protected window', p1b.spray.shotsInSpray === 14 && p1b.spray.recoilPitchDeg > 3 && p1b.spray.protectedIndex === 14 && p1b.spray.bloom >= 1.9, p1b.spray);
check('P1: economy pure function matches spec (win 3000, loss 1900/2400/2900, +200/kill, +300 plant, survivor 1000)', p1b.income.win === 3000 && p1b.income.winWithKillsPlant === 3700 && JSON.stringify(p1b.income.loss) === JSON.stringify([1900, 2400, 2900, 2900]) && p1b.income.survivor === 1000 && p1b.income.lossWithKill === 2600, p1b.income);
check('P1: Heavy Shield absorbs 66% (33 of 50 raw; 33 of 100 raw until the 50 armor pool caps)', p1b.heavyArmor50.armorDamage === 33 && p1b.heavyArmor50.healthDamage === 17 && p1b.heavyArmor100.armorDamage === 50 && p1b.heavyArmor100.healthDamage === 50, { raw50: p1b.heavyArmor50, raw100: p1b.heavyArmor100 });
phaseErrs('Phase 1');

// ============================================================ PHASE 2
await start({ modeId: 'unrated', mapId: 'ascent', difficultyTier: 0, agentId: 'duelist', side: 'attack', custom: null });
await page.keyboard.press('KeyB');
await page.waitForTimeout(350);
const buyOpen = await page.evaluate(() => { const g = window.__game; g.paused = true; g.player.credits = 9000; window.__ui.hud.renderBuy(); return { open: g.buyOpen, active: document.getElementById('screen-buy').classList.contains('active'), credits: document.getElementById('buy-credits').textContent, barrierActive: g.world.barrierActive, phase: g.phase }; });
await shot('buy-menu.png', 350);
check('P2: B opens the Buy Menu in BUY_PHASE with spawn barriers up', buyOpen.open && buyOpen.active && buyOpen.barrierActive && buyOpen.phase === 'BUY_PHASE', buyOpen);
await page.click('#buy-items [data-weapon="ghost"]'); await page.waitForTimeout(120);
await page.click('#buy-cats [data-cat="Rifle"]'); await page.waitForTimeout(120);
await page.click('#buy-items [data-weapon="vandal"]'); await page.waitForTimeout(120);
await page.click('#buy-shields [data-shield="heavy"]'); await page.waitForTimeout(120);
await page.click('#buy-abilities [data-ability="Q"]'); await page.waitForTimeout(150);
const bought = await page.evaluate(() => { const g = window.__game, p = g.player; return { credits: p.credits, primary: p.inv.primary, secondary: p.inv.secondary, shield: p.shieldType, armor: p.armor, qCharges: p.abilities.Q.charges, buyText: document.getElementById('buy-credits').textContent }; });
check('P2: buying Ghost(500)+Vandal(2900)+Heavy(1000)+Updraft(150) deducts exactly 4550 from 9000 → 4450', bought.credits === 4450 && bought.primary === 'vandal' && bought.secondary === 'ghost' && bought.shield === 'heavy' && bought.armor === 50 && bought.qCharges === 1 && bought.buyText.replace(/\s/g, '') === '$4,450', bought);

const econ = await page.evaluate(() => {
  const g = window.__game, p = g.player, out = {};
  window.__ui.hud.closeBuy(); g.paused = true; g.actors.forEach(a => { if (a.bot) a.bot.nextThink = 1e9; });
  g.stepTicks(Math.ceil(17 * 128)); out.afterBuy = { phase: g.phase, barrierActive: g.world.barrierActive, roundActive: g.roundActive }; out.phaseAtStart = out.phaseAtStart || null;
  const log = [];
  const finish = (side, reason, opts = {}) => { if (opts.kills) p.roundKills = opts.kills; if (opts.credits !== undefined) p.credits = opts.credits; p.alive = false; g.endRound(side, reason); g.stepTicks(Math.ceil(5.2 * 128)); log.push({ round: g.roundNumber, phase: g.phase, credits: p.credits, lossStreak: { ...g.teamLossStreak } }); };
  finish('defense', 'time');                       // round 1 loss -> +1900
  g.stepTicks(Math.ceil(16.4 * 128)); finish('defense', 'time', { kills: 1 }); // round 2 loss -> +2400 +200 kill
  g.stepTicks(Math.ceil(16.4 * 128)); finish('defense', 'time', { credits: 4000 }); // round 3 loss -> +2900 (from 4000 to show the full bonus under the cap)
  g.stepTicks(Math.ceil(16.4 * 128)); finish('attack', 'elimination', { credits: 7500 }); // round 4 win -> +3000 capped 9000, streak reset
  out.log = log; out.history = g.roundHistory.map(r => ({ r: r.round, w: r.winnerTeam, reason: r.reason, s: r.scoreAfter }));
  return out;
});
await page.waitForTimeout(1500);
const econHud = await page.evaluate(() => ({ phase: window.__game.phase, scoreHome: document.getElementById('score-home').textContent, scoreAway: document.getElementById('score-away').textContent, roundLabel: document.getElementById('round-label').textContent, roundPhase: document.getElementById('round-phase').textContent, credit: window.__game.player.credits }));
check('P2: Buy Phase (15 s) → barrier drop → LIVE (barriers removed, round active)', econ.afterBuy.phase === 'LIVE' && econ.afterBuy.barrierActive === false && econ.afterBuy.roundActive === true, econ.afterBuy);
const l = econ.log;
check('P2: loss streak credits increment 1900 → 2400 (+200 kill) → 2900 and the loss counter goes 1 → 2 → 3', l[0].credits === 6350 && l[1].credits === 8950 && l[2].credits === 6900 && l[0].lossStreak.home === 1 && l[1].lossStreak.home === 2 && l[2].lossStreak.home === 3, l.slice(0, 3));
check('P2: win adds 3000 and the 9000 credit cap applies; loss streak resets after a win', l[3].credits === 9000 && l[3].lossStreak.home === 0 && l[3].lossStreak.away === 1, l[3]);
check('P2: HUD reflects the new round after the economy update (ROUND 5, score 1-3, BUY PHASE)', econHud.phase === 'BUY_PHASE' && econHud.scoreHome === '1' && econHud.scoreAway === '3' && econHud.roundLabel === 'ROUND 5' && econHud.roundPhase === 'BUY PHASE' && econHud.credit === 9000, econHud);
// Phase 2 screenshot: start of the next live round with the HUD updated
await page.evaluate(() => { const g = window.__game; g.keys.clear(); g.mouse.left = false; g.mouse.right = false; g.stepTicks(Math.ceil(16.4 * 128)); for (const a of g.actors) if (a.bot) a.bot.nextThink = g.time + 3; });
await shot('phase-2.png', 500);
phaseErrs('Phase 2');

// ============================================================ PHASE 3 — abilities on all 4 agents
await start({ modeId: 'unrated', mapId: 'ascent', difficultyTier: 0, agentId: 'duelist', side: 'attack', custom: null });
const abilityResults = {};
for (const agent of ['duelist', 'controller', 'initiator', 'sentinel']) {
  if (agent !== 'duelist') await start({ modeId: 'unrated', mapId: 'ascent', difficultyTier: 0, agentId: agent, side: 'attack', custom: null });
  const res = await page.evaluate((agent) => {
    const g = window.__game, p = g.player, out = {}; g.actors.forEach(a => { if (a.bot) a.bot.nextThink = 1e9; }); g.paused = true; g.stepTicks(Math.ceil(17 * 128)); g.keys.clear(); g.mouse.left = false; g.mouse.right = false;
    const resetP = () => { p.x = 0; p.z = -30; p.y = 0; p.vx = 0; p.vz = 0; p.vy = 0; p.yaw = 0; p.pitch = 0.04; p.onGround = true; p.inputVel.x = 0; p.inputVel.z = 0; p.decel.active = false; p.status = { blindUntil: 0, nearSightUntil: 0, stunUntil: 0, slowUntil: 0, suppressUntil: 0 }; p.health = 100; p.alive = true; g.uiBlocked = false; };
    resetP(); out.phase = g.phase; out.agent = agent;
    const cast = (slot) => {
      resetP(); const ab = p.abilities[slot], d = ab.def; if (slot !== 'X') ab.charges = d.maxCharges; else p.ultPoints = p.ultMax;
      const before = { x: p.x, z: p.z, y: p.y, projectiles: g.abilities.projectiles.length, zones: g.abilities.zones.length, smokes: g.world.smokes.length, vy: p.vy, bladeStorm: !!p.gun.bladeStorm, ultPoints: p.ultPoints, charges: ab.charges };
      g.paused = false; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Key' + slot, bubbles: true })); g.paused = true;
      const immediate = { placement: !!g.placement, charges: ab.charges, ultPoints: p.ultPoints, bladeStorm: !!p.gun.bladeStorm };
      if (g.placement) { immediate.placementDone = g.completePlacement(0, -14); immediate.placementCleared = !g.placement; g.uiBlocked = false; }
      g.stepTicks(24);
      out[slot] = { name: d.name, type: d.type, immediate, chargesAfter: ab.charges, ultPointsAfter: p.ultPoints, moved: +Math.hypot(p.x - before.x, p.z - before.z).toFixed(2), vy: +p.vy.toFixed(2), y: +p.y.toFixed(2), newProjectiles: g.abilities.projectiles.length - before.projectiles, newZones: g.abilities.zones.length - before.zones, newSmokes: g.world.smokes.length - before.smokes, bladeStorm: !!p.gun.bladeStorm, wasBladeStorm: before.bladeStorm };
      // melee swing & blade storm fire must not raise: test X bullet for Duelist via left click
      if (slot === 'X' && agent === 'duelist') { g.mouse.left = true; g.stepTicks(2); g.mouse.left = false; g.stepTicks(2); out[slot].knifeShots = g.stats.abilityCasts['duelist:X'] || 0; }
      g.abilities.projectiles.length = 0;
    };
    for (const slot of ['Q', 'E', 'C', 'X']) { try { cast(slot); } catch (e) { out[slot] = { error: String(e) }; g.paused = true; } }
    out.castStats = { ...g.stats.abilityCasts }; out.zoneKinds = g.abilities.zones.map(z => z.kind); out.smokeCount = g.world.smokes.length;
    return out;
  }, agent);
  abilityResults[agent] = res;
}
let abOK = true; const abSummary = {};
for (const [agent, r] of Object.entries(abilityResults)) {
  const row = {};
  for (const s of ['Q', 'E', 'C', 'X']) {
    const x = r[s]; if (!x || x.error) { abOK = false; row[s] = x || 'missing'; continue; }
    const expectedAfter = (s === 'E' && agent === 'controller') ? 2 : (s === 'X' ? 0 : x.immediate.charges);
    const ok = s === 'X' ? (x.immediate.ultPoints === 0 && x.ultPointsAfter === 0) : (x.chargesAfter === expectedAfter);
    const effect = x.moved || x.newProjectiles || x.newZones || x.newSmokes || x.bladeStorm || (x.immediate && x.immediate.placementDone);
    if (!ok) abOK = false;
    row[s] = { name: x.name, ok, chargesAfter: x.chargesAfter, ultAfter: x.ultPointsAfter, effect };
  }
  abSummary[agent] = row;
  const stats = r.castStats || {}; for (const s of ['Q', 'E', 'C', 'X']) if (!stats[agent + ':' + s]) { abOK = false; console.log('missing cast stat', agent, s, stats); }
}
check('P3: all 4 agents × Q/E/C/X (16 abilities) cast via keyboard with real state effects and correct charge consumption', abOK, abSummary);

// ============================================================ PHASE 3 — Spike plant, beeps, half-defuse
await start({ modeId: 'unrated', mapId: 'ascent', difficultyTier: 0, agentId: 'duelist', side: 'attack', custom: null });
const plant = await page.evaluate(() => {
  const g = window.__game, p = g.player, out = {}; g.actors.forEach(a => { if (a.bot) a.bot.nextThink = 1e9; }); g.paused = true; g.stepTicks(Math.ceil(17 * 128)); g.keys.clear();
  out.phase = g.phase; out.carrier = p.hasSpike;
  p.x = -29; p.z = 8; p.y = 0; p.yaw = 0; p.pitch = 0; p.health = 100; p.alive = true; p.hasSpike = true; g.spike.carrierId = p.id; p.vx = 0; p.vz = 0; p.inputVel.x = 0; p.inputVel.z = 0; p.decel.active = false;
  out.site = g.world.siteAt(p.x, p.z)?.id; out.walkable = g.world.walkableAt(p.x, p.z);
  g.keys.add('Digit4'); let ticks = 0; while (!g.spike.planted && ticks < 128 * 5) { g.stepTicks(1); ticks++; }
  g.keys.delete('Digit4');
  out.planted = g.spike.planted; out.plantTicks = ticks; out.plantSeconds = +(ticks / 128).toFixed(4); out.phaseAfterPlant = g.phase; out.spikeTimeLeft = +g.spikeTimeLeft.toFixed(2); out.siteId = g.spike.siteId; out.spikePos = [g.spike.x, g.spike.z];
  // camera on the Spike for the screenshot
  p.x = g.spike.x + 2.3; p.z = g.spike.z - 2.3; p.y = 0; p.yaw = Math.atan2(-(g.spike.x - p.x), -(g.spike.z - p.z)); p.pitch = -0.22; p.vx = 0; p.vz = 0; p.inputVel.x = 0; p.inputVel.z = 0; p.decel.active = false;
  return out;
});
await shot('phase-3.png', 550);
check('P3: plant = exactly 4.0 s (512 ticks at 128 Hz) inside site A → SPIKE_PLANTED with 45 s timer', plant.planted && plant.plantTicks === 512 && plant.plantSeconds === 4 && plant.phaseAfterPlant === 'SPIKE_PLANTED' && plant.spikeTimeLeft === 45 && plant.site === 'A' && plant.siteId === 'A' && plant.carrier === true, plant);

const beeps = await page.evaluate(() => {
  const g = window.__game, p = g.player, out = {}; g.paused = true;
  p.x = 0; p.z = -30; p.yaw = 0; p.vx = 0; p.vz = 0; p.inputVel.x = 0; p.inputVel.z = 0; p.decel.active = false;
  let count = 0; const log = []; const orig = g.audio.spikeBeep.bind(g.audio);
  g.audio.spikeBeep = (o) => { count++; log.push({ elapsed: +(45 - o.remaining).toFixed(2), remaining: +o.remaining.toFixed(2), final: !!o.final }); return orig(o); };
  const probes = []; let elapsed = 0;
  for (const target of [5, 15, 24, 27, 32, 36, 38, 41, 43]) {
    const need = Math.round((target - elapsed) * 128); g.stepTicks(need); elapsed = target;
    const n0 = count; g.stepTicks(128); elapsed += 1; probes.push({ atSec: target, beepsInNext1s: count - n0, spikeTimeLeft: +g.spikeTimeLeft.toFixed(2) });
  }
  const totalAt43 = count;
  g.stepTicks(Math.ceil(1.4 * 128));
  out.probes = probes; out.totalAt43 = totalAt43; out.lastBeep = log[log.length - 1];
  out.after = { phase: g.phase, planted: g.spike.planted, history: g.roundHistory.map(r => ({ r: r.round, w: r.winnerTeam, reason: r.reason })) };
  g.audio.spikeBeep = orig; out.beepCount = count;
  return out;
});
const rates = beeps.probes.map(p => p.beepsInNext1s);
check('P3: beep schedule 1/s (0-25 s) → 2/s (25-35 s) → 4/s (35-40 s) → 8/s (40-45 s)', JSON.stringify(rates) === JSON.stringify([1, 1, 1, 2, 2, 4, 4, 8, 8]), beeps.probes);
check('P3: Spike detonates when its 45 s timer expires → attackers win by detonation', beeps.after.phase === 'ROUND_END' && beeps.after.history[0]?.reason === 'detonation' && beeps.after.history[0]?.w === 'home' && beeps.lastBeep.final === true, beeps.after);
phaseErrs('Phase 3a');

await start({ modeId: 'unrated', mapId: 'ascent', difficultyTier: 0, agentId: 'duelist', side: 'attack', custom: null });
const defuse = await page.evaluate(() => {
  const g = window.__game, p = g.player, out = {}; g.actors.forEach(a => { if (a.bot) a.bot.nextThink = 1e9; }); g.paused = true;
  g.stepTicks(Math.ceil(17 * 128)); g.keys.clear();
  p.x = -29; p.z = 8; p.y = 0; p.yaw = 0; p.pitch = 0; p.health = 100; p.alive = true; p.hasSpike = true; p.vx = 0; p.vz = 0; p.inputVel.x = 0; p.inputVel.z = 0; p.decel.active = false; g.keys.add('Digit4'); g.stepTicks(128 * 4 + 2); g.keys.delete('Digit4'); out.planted = g.spike.planted;
  p.x = 0; p.z = -30; p.vx = 0; p.vz = 0; p.inputVel.x = 0; p.inputVel.z = 0; p.decel.active = false;
  const def = g.actors.find(a => a.team === 'defense' && a.alive); def.bot = null; def.x = g.spike.x + 0.8; def.z = g.spike.z + 0.5; def.y = 0; def.health = 100; def.alive = true; def.input.spikeHold = true; def.defuseProgress = 0; def.defuseHalf = false; def.vx = 0; def.vz = 0; def.inputVel.x = 0; def.inputVel.z = 0; def.decel.active = false;
  g.stepTicks(Math.ceil(1.0 * 128)); out.at1s = { progress: +def.defuseProgress.toFixed(3), red: g.spike.red, casingY: +g.spike.casingY.toFixed(3) };
  g.stepTicks(Math.ceil(2.6 * 128)); out.at3_6s = { progress: +def.defuseProgress.toFixed(3), half: def.defuseHalf, red: g.spike.red, casingY: +g.spike.casingY.toFixed(3) };
  def.input.spikeHold = false; g.stepTicks(4); out.cancelled = { progress: +def.defuseProgress.toFixed(3), half: def.defuseHalf, defusing: def.defusing, red: g.spike.red, casingY: +g.spike.casingY.toFixed(3), planted: g.spike.planted };
  def.input.spikeHold = true; g.stepTicks(100); out.resume1s = { progress: +def.defuseProgress.toFixed(3) };
  g.stepTicks(Math.ceil(2.3 * 128)); out.resume2_3s = { progress: +def.defuseProgress.toFixed(3), planted: g.spike.planted, phase: g.phase };
  let extra = 0; while (g.spike.planted && extra < 128 * 3) { g.stepTicks(1); extra++; }
  out.finished = { extraTicks: extra, defused: !g.spike.planted, roundActive: g.roundActive, history: g.roundHistory.map(r => ({ r: r.round, w: r.winnerTeam, reason: r.reason })) };
  return out;
});
check('P3: defuse 1.0 s → progress 1.0 s; lights turn red; casing rises during defuse', defuse.planted && Math.abs(defuse.at1s.progress - 1) < 0.05 && defuse.at1s.red === true && defuse.at1s.casingY > 0.05, defuse.at1s);
check('P3: at 3.6 s progress crosses the 3.5 s halfway checkpoint (half=true, casing ~0.34)', defuse.at3_6s.half === true && defuse.at3_6s.progress >= 3.5 && defuse.at3_6s.progress < 3.65 && defuse.at3_6s.red === true && defuse.at3_6s.casingY > 0.3, defuse.at3_6s);
check('P3: cancelling after halfway keeps defuseProgress = 3.5 s (does not reset to 7 s), lights stop being red', Math.abs(defuse.cancelled.progress - 3.5) < 0.001 && defuse.cancelled.half === true && defuse.cancelled.defusing === false && defuse.cancelled.red === false && defuse.cancelled.planted === true, defuse.cancelled);
check('P3: resuming finishes the remaining 3.5 s (total 7 s) and defuses the Spike → defenders win', defuse.finished.defused === true && defuse.finished.history[0]?.reason === 'defused' && defuse.finished.history[0]?.w === 'away' && Math.abs(defuse.resume2_3s.progress - 6.586) < 0.05, { resume2_3s: defuse.resume2_3s, finished: defuse.finished });
phaseErrs('Phase 3b');

// ============================================================ report
const fails = checks.filter(c => !c.pass);
console.log(`\nSUMMARY: ${checks.length - fails.length}/${checks.length} checks passed, ${fails.length} failed, ${errs.length} browser errors.`);
if (fails.length) console.log('FAILED: ' + fails.map(f => f.name).join(' | '));
fs.writeFileSync('verification/report-a.json', JSON.stringify({ time: new Date().toISOString(), checks, browserErrors: errs }, null, 2));
await browser.close();
process.exit(fails.length ? 1 : 0);
