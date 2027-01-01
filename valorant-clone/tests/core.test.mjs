import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import agents from '../src/data/agents_catalog.json' with { type: 'json' };
import skins from '../src/data/skins_catalog.json' with { type: 'json' };
import buddies from '../src/data/buddies_catalog.json' with { type: 'json' };
import hardwareData from '../src/data/hardware_profiles.json' with { type: 'json' };
import { detectHardware, AdaptiveGovernor, getGovernorConfig } from '../src/platform/hardware.js';
import { parseUrlState, buildUrlState } from '../src/platform/urlState.js';
import { getBenchmarkPreset } from '../src/platform/benchmark.js';
import { TICK_DT, TICK_RATE, decelSpeed, inAccuracyDeadZone } from '../src/game/movement.js';
import { capCredits, calculateRoundIncome, lossBonusForStreak, shieldCost, ECON } from '../src/game/economy.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('agent roster has 30 agents with 7/9/7/7 role split', () => {
  assert.equal(agents.agents.length, 30);
  const counts = { Duelist: 0, Controller: 0, Initiator: 0, Sentinel: 0 };
  for (const a of agents.agents) counts[a.role]++;
  assert.deepEqual(counts, { Duelist: 7, Controller: 9, Initiator: 7, Sentinel: 7 });
  assert.equal(new Set(agents.agents.map((a) => a.id)).size, 30);
});

test('weapon skins catalog defines editions, levels and chromas', () => {
  assert.ok(skins.editions.length >= 6);
  for (const c of skins.collections) {
    assert.ok(c.weapons.length > 0, `${c.id} has weapons`);
    assert.ok(c.levels.length >= 1, `${c.id} has levels`);
    assert.ok(c.chromas.length >= 1, `${c.id} has chromas`);
    const levels = c.levels.map((l) => l.level);
    assert.equal(new Set(levels).size, levels.length);
  }
});

test('gun buddies catalog defines socket and pendulum physics metadata', () => {
  assert.equal(buddies.socket.boneName, 'weapon_buddy_socket');
  assert.equal(buddies.socket.localOffset.length, 3);
  assert.ok(buddies.socket.swingDamping > 0);
  assert.ok(buddies.socket.gravity > 0);
  assert.ok(buddies.buddies.length >= 6);
});

test('hardware profiles cover low-end GPUs and adaptive tick rates', () => {
  assert.deepEqual(hardwareData.tickRateSteps, [64, 96, 128]);
  const low = detectHardware('low');
  assert.equal(low.profile.id, 'low');
  assert.equal(low.tickRateHz, 64);
  const high = detectHardware('high');
  assert.equal(high.tickRateHz, 128);
  assert.ok(getGovernorConfig().degradeP95Ms > getGovernorConfig().upgradeP95Ms);
});

test('adaptive governor degrades under slow frames and recovers under headroom', () => {
  const gov = new AdaptiveGovernor({ initialProfile: hardwareData.profiles[2] });
  let now = 1000;
  for (let i = 0; i < 120; i++) { now += 50; gov.sample(40, now); }
  assert.ok(gov.renderScale < 0.92, 'render scale drops on slow frames');
  assert.ok(gov.fallbackActive || gov.renderScale <= 0.6 || gov.tickRateHz <= 96);
  const govFast = new AdaptiveGovernor({ initialProfile: hardwareData.profiles[0] });
  let t = 1000;
  for (let i = 0; i < 120; i++) { t += 10; govFast.sample(8, t); }
  assert.ok(govFast.renderScale >= 0.65);
});

test('URL deep-link state parses approved values and rejects invalid ones', () => {
  const s = parseUrlState('?mode=competitive&map=haven&difficulty=4&agent=controller&preset=low&autostart=1&benchmark=low');
  assert.equal(s.mode, 'competitive');
  assert.equal(s.map, 'haven');
  assert.equal(s.difficulty, 4);
  assert.equal(s.agent, 'controller');
  assert.equal(s.preset, 'low');
  assert.equal(s.autostart, true);
  assert.equal(s.benchmark, 'low');
  const bad = parseUrlState('?mode=../../etc&map=x&difficulty=999&agent=hacker&preset=ultra');
  assert.equal(bad.mode, null);
  assert.equal(bad.map, null);
  assert.equal(bad.difficulty, 6);
  assert.equal(bad.agent, null);
  assert.equal(bad.benchmark, null);
  const q = buildUrlState({ mode: 'unrated', map: 'ascent', difficulty: 2, agent: 'duelist', preset: 'potato', autostart: true });
  assert.match(q, /mode=unrated/);
  assert.match(q, /autostart=1/);
});

test('benchmark presets exist for low, medium, high', () => {
  const low = getBenchmarkPreset('low');
  assert.equal(low.preset, 'low');
  assert.equal(low.tickRateHz, 64);
  assert.ok(getBenchmarkPreset('medium'));
  assert.ok(getBenchmarkPreset('high'));
  assert.equal(getBenchmarkPreset('bogus'), null);
});

test('simulation constants and economy rules stay intact', () => {
  assert.equal(TICK_RATE, 128);
  assert.ok(Math.abs(TICK_DT - 1 / 128) < 1e-12);
  assert.equal(decelSpeed(5.4, 0), 5.4);
  assert.ok(decelSpeed(5.4, 0.5) < 5.4);
  assert.equal(inAccuracyDeadZone(0, 5.4), true);
  assert.equal(capCredits(12000), ECON.CAP);
  assert.equal(shieldCost('heavy'), 1000);
  assert.ok(lossBonusForStreak(1) < lossBonusForStreak(3));
  assert.ok(calculateRoundIncome({ won: true, lossStreak: 0 }) >= 3000);
});

test('security headers, PWA manifest, service worker and Vercel config exist and are strict', () => {
  for (const f of ['public/_headers', 'public/manifest.webmanifest', 'public/sw.js', 'vercel.json', 'netlify.toml', 'vite.config.js']) {
    assert.ok(existsSync(join(ROOT, f)), `${f} should exist`);
  }
  const headers = readFileSync(join(ROOT, 'public/_headers'), 'utf8');
  assert.match(headers, /Content-Security-Policy/);
  assert.match(headers, /Cross-Origin-Opener-Policy:\s*same-origin/);
  assert.match(headers, /Cross-Origin-Embedder-Policy:\s*require-corp/);
  assert.doesNotMatch(headers, /'unsafe-eval'/);
  const sw = readFileSync(join(ROOT, 'public/sw.js'), 'utf8');
  assert.match(sw, /vc-shell-v/);
  assert.match(sw, /skipWaiting/);
  assert.match(sw, /QuotaExceededError/);
  const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  assert.ok(vercel.headers.length > 0);
  assert.ok(vercel.rewrites.length > 0);
  const manifest = JSON.parse(readFileSync(join(ROOT, 'public/manifest.webmanifest'), 'utf8'));
  assert.ok(manifest.icons.some((i) => i.sizes === '192x192'));
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512'));
});

test('no raw Riot donor binaries are committed to tracked content', () => {
  const gitignore = readFileSync(join(ROOT, '.gitignore'), 'utf8');
  for (const ext of ['*.glb', '*.psk', '*.psa', '*.uasset', '*.uexp', '*.pak', '*.tga']) {
    assert.ok(gitignore.includes(ext), `.gitignore must exclude ${ext}`);
  }
});

test('supabase migration defines all 7 tables with RLS enabled', () => {
  const migrationPath = join(ROOT, '..', 'supabase', 'migrations', '20261231000001_initial_schema.sql');
  assert.ok(existsSync(migrationPath), 'initial migration should exist');
  const sql = readFileSync(migrationPath, 'utf8');
  for (const t of ['profiles', 'matches', 'match_players', 'leaderboard', 'achievements', 'player_achievements', 'settings']) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${t}`, 'i'), `table ${t}`);
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security`, 'i'), `RLS on ${t}`);
  }
  assert.match(sql, /create policy/i);
  assert.match(sql, /rate_limit|rate limit/i);
});
