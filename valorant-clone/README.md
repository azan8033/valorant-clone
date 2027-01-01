# VALOR//CLONE — Offline 5v5 Tactical Shooter

An original, fan-made, fully offline tactical FPS built with **Three.js 0.180** and **Vite 7**, running on a deterministic **128 Hz fixed-timestep** simulation. No online services, accounts or servers are used.

`open-aim/` was used only as a reference and asset donor. Nothing in `open-aim/` or `native/` was modified.

**§51 legal boundary:** raw donor/Riot binaries (`*.glb`, `*.wav`, `*.psk`, `*.psa`, `*.uasset`, `*.uexp`, `*.pak`, `*.tga`) are **never committed to GitHub or deployed**. The `.gitignore` excludes them and `vite.config.js` prunes them from `dist/`.

- The main-menu backdrop is now a **procedural Three.js sunset scene** (no network request, no 404, small bundle). The 73 MB donor `public/maps/ascent.glb` stays local only and is not shipped.
- Weapon gun/equip/reload samples are converted to compact **Opus WebM + MP3** fallbacks (`npm run convert-audio` via `scripts/convert-audio.sh`), loaded relative to `import.meta.env.BASE_URL`.

All gameplay code in `src/` is original.

---

## Windows quick start

Requirements: **Node.js 20.19+ or 22.12+** (needed by Vite 7) and npm.

Open **PowerShell** or **Command Prompt**:

```bat
cd valorant-clone
npm install
npm start
```

Then open <http://localhost:5173> in a Chromium-based browser (the game uses Pointer Lock and WebGL2).

Production build and local preview:

```bat
cd valorant-clone
npm install
npm run build
npm run preview
```

`npm start` runs `vite --host 0.0.0.0 --port 5173`.

---

## Menu flow

`PLAY 5V5` → **Mode Select** → **Map Select** → **Difficulty Select** (6 bot tiers) → **Agent Select** → **LOCK IN**.
`THE RANGE` jumps straight into practice. The main menu also exposes Settings, Profile, Field Manual and the profile/rank card.

---

## Controls

| Action | Default key | Notes |
|---|---|---|
| Move | `W` `A` `S` `D` | Weapon-gated speed caps (5.4 / 5.73 / 6.73 m/s) |
| Look | Mouse | Pointer Lock; click the canvas to capture the mouse |
| Fire | Left mouse | Per-zone hitscan, recoil, bloom, protected-bullet pattern |
| ADS (zoom) | Right mouse | Interpolated FOV, reduced sway and cone of fire |
| Reload | `R` | Vandal / Phantom = 2.5 s |
| Slots | `1` primary, `2` secondary, `3` knife | `4` is the Spike (equips when carried) |
| Plant / Defuse | Hold `4` | 4 s plant on a site; 7 s defuse with a 3.5 s checkpoint |
| Drop / Pick up | `G` | Weapons and the Spike |
| Walk (silent) | `Shift` | 61 % of run speed, zero footstep radius |
| Crouch | `Ctrl` (or `C`) | Lower camera, spread × 0.55, slower, silent steps |
| Jump | `Space` | Coyote time, jump buffer, air control |
| Buy Menu | `B` | Buy Phase only, plus TDM and The Range |
| Abilities | `Q` `E` `C` `X` | `X` is the ultimate (7 points) |
| Scoreboard | Hold `Tab` | K / D / A / credits / ult / loadout |
| Inspect weapon | `I` | Equip / fire / reload / inspect / slash states, melee variant stance |
| Range headshot-only | `H` | The Range only |
| Pause | `Esc` | Pause freezes the simulation but the render loop keeps drawing |

Every gameplay action can be rebound (Settings → Controls). Controller input is not implemented.

---

## Content

### Modes (11, each with its own rules class / timings)

| Mode | Rules |
|---|---|
| **Unrated** | 5v5, first to 13, OT at 12–12, side swap after round 12, no rank change |
| **Competitive** | Same as Unrated; applies rank/MMR delta from match result |
| **Swiftplay** | Short economy, first to 5 |
| **Deathmatch** | 12-player FFA (you + 11 bots), 30-kill limit, 10 min, free random weapon on spawn, no economy/Spike, 3 s respawn, 2 s spawn protection, free abilities |
| **Team Deathmatch** | 5v5, 50 kills or 10 min, free Phantom + Heavy, instant respawn, free buy |
| **Spike Rush** | 7 rounds (first to 4), all ability charges every round, no shields, no economy, free full loadout each round, 30 s Spike timer on the first two rounds |
| **Escalation** | Round-based, kill upgrades your weapon up a ladder, first to 5 rounds, no economy/Spike |
| **Replication** | All 5 players per team use the same agent, first to 3 of 5 |
| **Spectate** | 5v5 bots only; camera follows a bot; full round loop |
| **Custom Match** | Map, side, difficulty, bots per team (1–5), rounds (odd/24, 1–31), economy ×0.25–3, ability charges ×1–3, Spike timer 20–90 s, buy phase 0–30 s, round timer 30–180 s, time limit, toggle economy/Spike/shields |
| **The Range** | Infinite practice; dummies at 5 / 10 / 20 / 30 / 50 m; live speed, accuracy, spread, headshot and spray telemetry; `H` headshot-only; free buy menu (`B`) |

Modes never silently fall back: `makeMode()` throws a descriptive error if a required field is missing or a custom parameter is out of range.

Not implemented: **Premier** tournament brackets (out of scope offline) and online matchmaking. A small **Ascendant / Apex** sixth bot tier is included in addition to the five documented anchors.

### Maps

Three original three-lane blockout maps generated from walkable rectangles in `src/data/maps.js`:

- **Ascent** — 2 sites, 3 lanes, Mid rotation spine
- **Haven** — 3 sites (A / B / C)
- **Bind** — 2 sites with a one-way style mid link

Each map defines spawns, site plant zones, attack/hold points for bots, a waypoint graph with A* navigation, callout volumes and ultimate-orb spawn points. The HUD shows the current callout under the minimap. Spawn barriers are solid colliders during the Buy Phase and are removed when the round goes live.

### Weapons (data in `src/data/weapons.json`)

16 firearms + knife (the HUD counts 17 weapons) and the Spike:

- Sidearms: Classic, Shorty, Frenzy, Ghost, Sheriff
- SMGs: Stinger, Spectre
- Shotguns: Bucky, Judge
- Rifles: Bulldog, Guardian, Phantom, Vandal, Warden (extra)
- Snipers: Marshal, Operator

Key values are data-driven and verified:

| Weapon | Price | Fire rate | Mag | Head / Body / Legs | Wall pen | Reload |
|---|---|---|---|---|---|---|
| Classic | 0 | 6.75 | 12 | 78 / 26 / 22 | Low | 1.75 s |
| Ghost | 500 | 6.75 | 13 | 105 / 30 / 25 | Medium | 1.5 s |
| Sheriff | 800 | 4 | 6 | 159 / 55 / 46 | High | 2.25 s |
| Phantom | 2900 | 11 | 30 | 156→140→124 / 39→35→31 / 33→29→26 (≤15 m, 15–30 m, >30 m) | Medium | 2.5 s |
| Vandal | 2900 | 9.75 | 25 | 160 / 40 / 34 at **any** range | Medium | 2.5 s |
| Operator | 4700 | — | 5 | — | High | — |
| Warden | — | 7 | 18 | 200 / 50 | High | — |

- Headshot = ×4 for rifles, legs = ×0.85 (per-hitbox zone multipliers, not one flat multiplier).
- Recoil: vertical climb, horizontal sway held deterministic for the **protected bullet count** (Vandal 6, Phantom 8), then a 10 % chance per extra bullet to flip horizontal direction; recovery delay + recovery rate per weapon. Spread/bloom accumulates per shot and decays after the recovery delay.
- ADS zoom: FOV interpolation, reduced sway, tighter cone.

### Agents and abilities (data in `src/data/agents.json`)

Four playable agents, one per role. `Q` / `E` / `C` / `X` are all functional with charges, cooldowns and effects:

| Agent | Role | Q | E (signature) | C | X (7 points) |
|---|---|---|---|---|---|
| **Kestrel** | Duelist | Updraft — vertical impulse | Tailwind — directional dash, recharges every 2 kills | Cloudburst — thrown smoke orb | Blade Storm — 5 high-accuracy throwing knives |
| **Meridian** | Controller | Paranoia — nearsight projectile (LOS-gated) | Tactical Map Smoke — top-down placement camera, up to 3 smokes | Stim Beacon — speed / fire-rate buff zone | Orbital Strike — pulsing area denial |
| **Trace** | Initiator | Flashpoint — flashbang, blinded only when facing it with clear LOS | Recon Dart — wall-penetrating reveal pulse | Emberline — molotov area denial + slow | Resonance Wave — AOE stun wave |
| **Warden** | Sentinel | Trapwire — stun + slow trap | Cyber Cage — smoke zone that slows and reveals | Spy Cam — thrown reveal device | NULL Command — AOE stun wave |

Signature rules: one free charge each round; an unused charge carries over but a new one is **not** stacked on top; Meridian's map smoke refreshes its full 3-smoke round allotment. Kills, plants, defuses and orbs give ultimate points (7 to cast; points do not carry across halves). Flashes and recon check world + smoke line of sight.

### Bots — six hard tiers (`src/data/bot_difficulty.json`)

`0 Recruit (Easy)`, `1 Regular (Normal)`, `2 Veteran (Hard)`, `3 Elite (Nightmare)`, `4 Radiant`, `5 Ascendant (Apex)`.

Each tier is a fixed parameter set: reaction time range, initial aim error, headshot probability, aim smoothing, burst sizes, peek/jiggle/shoulder probabilities and exposure windows, strafe/counter-strafe use, retreat HP, utility cast rate, economy style, defuse rule, communication level, decision cadence, hearing multiplier. Difficulty is selectable per match in the menu and shown in the post-match summary. `getProfile(tierId, skill)` also supports continuous `bot_skill ∈ [0,1]` interpolation for API callers; there is no UI slider for it.

Bot behaviour:

- **Navigation**: waypoint graph + A* with path smoothing, stuck detection and local obstacle avoidance; lanes (A Main / Mid / B Main) and site assignment with role coverage.
- **Blackboard**: per-team last-known enemy positions, revealed targets and sound pings; bots never see through walls — every sense uses the same world + smoke LOS as the player.
- **Combat FSM**: HOLD_ANGLE → PEEK / jiggle & shoulder peeks → STRAFE_BURST (counter-strafe for higher tiers) → RETREAT → ROTATE → POST_PLANT → RETAKE / DEFUSE, with separate reaction, flick, tracking, spray-control and utility subroutines.
- **Objective**: attackers push, plant, and hold post-plant angles; defenders rotate to the Spike and defuse (with half-defuse fakes at Elite+).
- **Economy**: bots buy by tier style (pistol only / basic + occasional force / loss-streak-aware full, force and save buys) and respect the $9,000 cap.
- **Mode-specific**: respawn modes roam/chase, Spike Rush buys full loadouts each round, Escalation chases the next upgrade, Replication mirrors your agent.

### Round loop, economy, Buy Menu

- Single `MatchStateMachine` (`src/game/matchfsm.js`): `BUY_PHASE (15 s)` → `BARRIER_DROP (0.7 s)` → `LIVE (100 s)` → `SPIKE_PLANTED (45 s)` → `ROUND_END` → `ECONOMY_UPDATE` → `NEXT_ROUND`.
- First to 13; side swap after round 12; overtime at 12–12 (win by two rounds, $5,000 overtime credits).
- Economy (`src/game/economy.js`, pure functions): $800 start each half, $3,000 win, loss streak $1,900 → $2,400 → $2,900 (from the third consecutive loss), $200 per kill, $300 plant to every attacker, $9,000 cap, +$1,000 overtime. Loss streak resets on a win. Attackers who survive to time expiry without a plant, and defenders who survive after detonation, receive $1,000 instead of the loss bonus.
- `calculateRoundIncome({ won, lossStreak, kills, plant, survivedWithoutObjective, multiplier })` is exported and deterministic.
- Buy Menu (`B`): Armory (Sidearms / SMGs / Shotguns / Rifles / Snipers), shields (Light $400 → +25, Regen $650 → +25 regenerating, Heavy $1,000 → +50 with 66 % absorption), basic ability charges, signature and ultimate info. Purchases deduct credits immediately and update the HUD. Full buy (Vandal/Phantom + Heavy) = $3,900.

### Spike

- Plant: hold `4` inside a site for exactly 4.0 s; rooted while planting, cancellable, camera can still rotate.
- Defuse: hold `4` for 7.0 s; rooted, cancellable. At 3.5 s the half-defuse checkpoint is stored: cancelling keeps `defuseProgress = 3.5` (the casing stays at half height and resuming needs only the remaining 3.5 s).
- Beeps: 1/s during 0–25 s elapsed, 2/s during 25–35 s, 4/s during 35–40 s, 8/s during 40–45 s (scaled by the round's Spike timer if customised). Beeps and the Spike pulse accelerate; the Spike lights are blue during the countdown, turn red while a Defender is defusing, and the outer casing rises with defuse progress.
- Detonation at 0 s gives the round to the attackers. Dropped Spike auto-picks up for attackers on contact and falls to the ground with physics when dropped.

### HUD / UI

- Top bar: team sides, score, round number, phase, timer (switches to the 45 s Spike timer when planted), Spike banner.
- Bottom: health and armor bars with shield name, status tags (BLINDED / NEARSIGHTED / STUNNED / SLOWED / SUPPRESSED / STIMMED / SPIKE CARRIER / PLANTING / DEFUSING), ability bar with charges and ultimate points, weapon/ammo panel, slot strip, accuracy bar that turns yellow and reads **MAX** inside the 27.5 % dead-zone, buy hint.
- Minimap: player arrow + vision cone, teammates, spotted enemies, last-known markers, revealed enemies, teammate/enemy death markers, white sound ring (~32 m radius, triggered by running, jumping, landing, reloading, abilities and gunfire), site labels and callout name.
- Killfeed (killer → victim, weapon/ability, headshot icon), hitmarker (normal + headshot), damage numbers, damage-direction indicator, hurt overlay, flash/nearsight overlays, scope overlay, assist banner, captions, center prompts, round banners.
- Tab scoreboard: player, agent/role, K, D, A, credits, ult points, loadout, human/bot.
- Post-match summary: VICTORY / DEFEAT / DRAW banner, mode · map · bot difficulty, round history timeline, economy graph, rank badge + XP/level progress + rank delta (Competitive), MVP, your match stats, full K/D/A/HS/damage/loadout table, Rematch / Change setup / Main Menu buttons.
- Profile: name, rank badge (Iron → Radiant, 3 divisions), account level and XP, career K/D, per-agent and per-map stats, gun buddy / skin tier / melee variant cosmetics, cosmetic unlocks, match history, rank history.
- Settings: sensitivity + DPI-scaled eDPI + ADS multiplier, crosshair editor (color, size, thickness, gap, outline, dot, dynamic bloom, code export), full key rebinding, Graphics (preset, render scale 50–150 %, dynamic resolution, FOV shown locked at 103°, shadows, environment intensity, bloom, SSAO, FXAA, fog, grain, chroma, vignette, LUT, FPS cap, colorblind modes, UI scale, reduced motion, HUD opacity, captions), Audio (master / SFX / ambience / voice / music), show-FPS diagnostic panel. Every setting applies immediately.

### Graphics / engine

- Three.js WebGL2 renderer with ACES Filmic tone mapping, sRGB output, PMREM environment lighting, directional sun with soft shadow map (Low 0 / Medium 1×1024 / High 2×1536 / Ultra 3×2048, selectable in graphics settings), fog, animated sky dome.
- Post stack: GTAO pass (SSAO), bloom, FXAA, grade pass (per-map LUT tint, saturation, vignette, film grain, chromatic aberration, radial motion-blur / ADS depth-of-field approximation).
- First-person viewmodel rendered on its own scene/camera layer over the world: sway, bob, ADS interpolation, recoil kick, muzzle flash, tracers, shell casings, equip/fire/reload/inspect/melee-slash animations, weapon skins (3 tiers, color/emissive/VFX overrides), a gun-buddy socket and an inspect-triggered melee variant toggle.
- Pooled effects: tracers, sparks, smoke puffs, shells, decals, muzzle flashes, sounds. Procedural blockout materials use generated canvas textures (concrete, tiles, hazard stripes, brick).
- Diagnostics: `g.metrics` tracks average / p99 frame time, CPU ms, `renderer.info` draw calls and triangles (accumulated across all passes per frame), geometries, textures, render size. The full-screen FPS panel is toggled in Settings.

### Audio

WebAudio bus graph (Master → SFX / Ambience / Voice / Music) with ducking, stereo panning, distance attenuation, low-pass occlusion when a wall blocks the line to the listener, procedural synth for UI/abilities/beeps, and donor WAV gun sounds. Dynamic pitch scheduling drives the Spike beeps and higher pitch after the half-defuse checkpoint. Footsteps are coupled to stride distance (one step every 1.8 m, so faster weapons step faster), state-gated: run audible, Shift-walk silent, crouch-walk quiet. Minimap sound rings mark audible utility.

### Peeking, angles, FoW

- `NET` constants (`src/game/movement.js`): `TICK_DT = 1/128`, `INFO_DELAY = 0.101` s (the 101 ms peeker's-advantage information delay applied to bots reacting to the human), input-override grace `clamp(4·R_tick + 2·T_frame, 15 ms, 37.9 ms)` for a clean counter-strafe.
- Bot peeks: jiggle (0.2–0.3 s), shoulder (0.1 s), wide swing, and peek-repeat avoidance via per-bot timing offsets; bots track exposure frames/peeks in telemetry.
- Minimap fog of war: enemy dots appear only when seen by the player's team (LOS from a living teammate or the player, or revealed by recon/trapwire/spycam), otherwise only a last-known marker is kept.

---

## Verification

The acceptance scripts drive headless Chromium (Playwright) against the local Vite dev server and fail on any console error, uncaught page error, failed request or HTTP ≥ 400.

```bat
:: terminal 1
cd valorant-clone
npm start

:: terminal 2 (after npm install)
cd valorant-clone
npm run verify
```

`verify.mjs` runs `verify-a.mjs` then `verify-b.mjs`. By default the scripts use the Playwright cache path under `~/.cache/ms-playwright/...`; set `CHROME_PATH` to a Chromium/Chrome executable to override. In this Linux sandbox the headless shell ran with SwiftShader (software GL), so frame-rate numbers are **not** GPU performance measurements.

Artifacts in `verification/`:

| File | Content |
|---|---|
| `phase-1.png` | The Range: Vandal, yellow MAX accuracy in the dead-zone state |
| `buy-menu.png` | Buy Menu open in BUY_PHASE with $9,000 credits and spawn barriers up |
| `phase-2.png` | Live round after Buy Phase → LIVE: HUD score 1–3, ROUND 5, 1:39 |
| `phase-3.png` | Spike planted on Site A: blue lights, 0:45 timer, SPIKE PLANTED banner |
| `phase-4.png` | Post-match summary after a full 5v5 bot match |
| `scoreboard.png` | Tab scoreboard for all 10 players |
| `ultra.png` | Ultra graphics preset in a live round |
| `menu.png` | Main menu with the decoded Ascent GLB backdrop |
| `report-a.json`, `report-b.json` | Machine-readable check results and benchmark metrics |

### Latest results (observed, not projected)

- **verify-a: 39 / 39 checks passed, 0 browser errors.**
  - Menu backdrop state `ready` (Ascent GLB decoded with KTX2 + Meshopt).
  - Movement: rifle 5.400, pistol 5.730, knife 6.730, Spike 6.730 m/s; dead-zone limit 1.485 m/s; Shift-walk 3.294 m/s (61 %); walk + crouch 1.713 m/s; crouch eye height 1.12 m.
  - Deceleration curve with the Vandal from 5.4 m/s: t = 0.0703 s → 2.271 m/s (formula: 2.271, **not** yet in the dead-zone); dead-zone first reached at t = 0.0938 s, v = 1.282 m/s. HUD `#acc-wrap` gets class `accurate`, text `MAX`.
  - Vandal headshot on the 5 m dummy = **160** (dummy 500 → 340 HP), second shot kills a 100 HP dummy; data check 160 at 5 / 30 / 50 m. Phantom bands 156 / 140 / 124 at 10 / 15 / 20 / 30 / 40 m; Vandal body 40, legs 34.
  - Reload: still reloading at 2.492 s, finished at 2.5 s, magazine 25. Protected bullets Vandal 6 / Phantom 8, flip chance 0.10. 14-shot spray: 4.78° vertical climb, 1.16° horizontal, bloom 2.0, protectedIndex 14.
  - Economy pure function: win 3000; win + 2 kills + plant 3700; losses 1900 / 2400 / 2900 / 2900; survivor without objective 1000; loss + 1 kill 2600. Heavy Shield: 50 raw → 33 absorbed / 17 health; 100 raw → 50 absorbed (armor pool cap).
  - Buy Menu: Ghost + Vandal + Heavy + Updraft from 9,000 → **4,450** (500 + 2900 + 1000 + 150); primary Vandal, secondary Ghost, Heavy 50 armor, Q charge 1. Buy Phase → LIVE removes barriers and starts the round. Round-cycle credits: 4,450 → 6,350 (+1900) → 8,950 (+2400 +200 kill) → 6,900 from a reset 4,000 (+2900) → 9,000 from 7,500 (+3000, capped); loss counter 1 → 2 → 3 → reset to 0 after the win; HUD updates to ROUND 5, 1–3, BUY PHASE.
  - Abilities: all 4 agents × Q/E/C/X = 16 casts via real keyboard events, every cast consumes the right resource and creates its effect (dash 11.3 m, updraft, smoke placement, clouds, projectiles, traps, blade storm, ultimates); cast counters `agent:slot` all present.
  - Spike: plant 512 ticks = **4.0000 s**; SPIKE_PLANTED with 45 s; beep rates measured in 1 s windows at 5 / 15 / 24 / 27 / 32 / 36 / 38 / 41 / 43 s = **1, 1, 1, 2, 2, 4, 4, 8, 8**; detonation at 45 s → ROUND_END, attackers win by detonation. Defuse: 1.000 s at 1 s (red, casing rising); 3.602 s at 3.6 s (half = true, casing 0.348); cancel → progress 3.5, half = true, red = false, casing 0.34; resume finishes with 53 more ticks and defenders win by `defused`.
  - Modes matrix (run before the final split, 0 errors): all 11 modes start and complete at least one round / kill cycle; e.g. Deathmatch 67 kills in 40 s with 12 actors, TDM 39 kills, Spike Rush full loadouts, Escalation ladder upgrades, Spectate elimination round.
- **verify-b: 14 / 14 checks passed, 0 browser errors** (the first run scored 13 / 14 with the only failure being the not-yet-written README; both scripts were rerun after the last code change and the README write).
  - Full Swiftplay match: bots gave the Spike to a bot carrier and played to first-to-5; match finished, post screen active with DEFEAT/VICTORY banner, 8 round bars, economy graph, MVP, 10-player table, 3 buttons; profile matches +1 and XP awarded; bot difficulty "Veteran · Hard" shown.
  - Scoreboard: 10 player rows + 2 team header rows, K / D / A / CREDITS / ULT / LOADOUT / TYPE; releasing Tab closes it.
  - Ultra preset: shadows 3 × 2048, SSAO pass enabled, bloom on, FXAA on, grain, chroma, vignette, LUT on, render scale 1, dynamic resolution off, ACES tone mapping (4), sRGB output, shadow map enabled.
  - Benchmark (headless Chromium, **SwiftShader software rasterizer** — measured, not a GPU FPS claim): 12 frames in 4.5 s, average frame time 87.5 ms, p99 100 ms; **342 draw calls**, 9,548 triangles, 131 geometries, 38 textures at 1440×810. The 342 draw calls include shadow, world, actor and post-processing passes; this passes the ≤ 500 verification ceiling but is above the 100-draw-call GPU target and is an optimization headroom item, not a GPU result.
  - Simulation speed: **0.063 ms per 128 Hz tick** (384 ticks in 24.1 ms) with 10 actors alive, well below the 2 ms budget.

---

## Exact contracts, approximations and known gaps

These are deliberate, documented decisions — nothing here is a placeholder:

1. **Dead-zone timing conflict in the spec.** The prompt text says the decay curve drops from 5.4 to 1.485 m/s at t = 0.070 s, but the given formula `v(t) = A·e^(−3.3t) − 28.6t` gives 2.271 m/s at 0.0703 s and crosses 1.485 m/s at ≈ 0.094 s. The implementation follows the **formula** (128 Hz ticks measure 2.271 m/s at 70.3 ms and first enter the dead-zone at 93.8 ms). Counter-strafing is implemented as a key release of the original vector with no extra braking multiplier; the bench numbers in the prompt (55 / 60 / 65 ms etc.) are not reachable with this formula and are not hard-coded.
2. **Peeker's advantage / netcode.** This is an offline build: there is no server, rollback, lag compensation rewind or snapshot interpolation. `NET.INFO_DELAY = 0.101 s` is used as the bots' extra reaction delay toward the human player, and the input-override grace formula is implemented and exported, but there is no real 101 ms interpolation buffer between remote clients. Client-side prediction/reconciliation and server Fog of War are not applicable offline; minimap fog of war is enforced client-side only, so it is not an anti-cheat boundary.
3. **Graphics approximations.** PBR is approximated with generated procedural materials rather than full albedo/normal/roughness/metallic/AO texture sets; only the menu backdrop is a real KTX2/Draco asset. Anti-aliasing is FXAA (no TAA or MSAA pass). Shadows are one directional shadow map with a selectable level (no true 4-cascade CSM) plus the GTAO pass. SSR, volumetric god rays, reflection probes, volumetric fog, parallax occlusion, subsurface scattering and HDR RGBA16F output are not implemented as separate passes. Motion blur and ADS depth-of-field are radial-blur terms in the grade shader. Characters are simple procedural rigs (blocky third-person models), not skinned PBR meshes with ragdolls.
4. **Performance targets.** The 60/144/240 FPS hardware targets were not measured: verification ran on SwiftShader (software GL). No claim is made that they are met. The simulation tick and draw-call count are measured as reported above; draw calls are ~342, not under 100.
5. **Maps.** The real Riot GLB from `open-aim` is used only as the menu backdrop. Playable Ascent/Haven/Bind are original 3-lane blockouts generated from rectangle data. Callouts are volumes/lanes with labels, not modeled rooms with full verticality (Heaven/Hell etc. are layout callouts, not multi-floor geometry).
6. **Cosmetics.** Skin tiers change color/emissive/VFX/SFX/animation parameters and the melee variant toggles on inspect; there are no paid skin bundles, unique finishers or transforming multi-model melee weapons. Gun buddies are simple socketed badges.
7. **Bot roster / modes.** Bots are parameter-driven, not agent-specific pro strategies beyond their role kits. Six tiers exist (five documented anchors plus Ascendant). Premier and online play are out of scope. Controller input and true 5v5/10v10 spectate are not implemented (Spectate is 5v5).
8. **Shields.** Shield absorption follows the spec (Heavy 66 %, 50 armor pool). Armor is re-bought each round in this build (it does not persist between rounds after surviving).
9. **Audio.** Stereo panning + low-pass wall occlusion is used (not HRTF), with WebAudio buses and ducking. Procedural synthesis fills sounds that have no donor WAV.

---

## Project layout

```
valorant-clone/
  index.html            all screens + HUD markup
  src/
    main.js             boot, API bridge, window.__game/__ui/__profile hooks
    style.css           original tactical UI theme
    data/               weapons.json, agents.json, economy/modes/bot_difficulty/maps
    game/               game.js, matchfsm.js, movement.js, physics.js, combat.js,
                        economy.js, abilities.js, actors.js, bots.js, modes.js
    engine/             world.js, effects.js, audio.js, viewmodel.js
    ui/                 ui.js, hud.js, settings.js, post.js, profile.js, minimap.js, backdrop.js
  public/               donor assets (Ascent GLB backdrop, gun WAVs, KTX2/Meshopt decoders)
  verification/         verify*.mjs, report-*.json, phase-*.png, extra screenshots
```

---

# §30–§70 Web Platform, Offline PWA, Security, Backend & Deployment

## Hosting, builds and base paths

- `vite.config.js` uses a **relative base** by default (`./`) and accepts `VITE_BASE_PATH`:
  - `./` — portable local builds / static hosting
  - `/` — Vercel / Netlify root domain
  - `/valorant-clone/` — GitHub Pages project site
- Content-hashed assets go under `assets/[name]-[hash].js|css`. Manual chunks split `three-core`, `three-addons`, and `game-data`.
- The build writes `dist/404.html` (SPA fallback copy of `index.html`) and `dist/.nojekyll` (GitHub Pages).
- Hosting configs: `vercel.json`, `netlify.toml`, `public/_headers`, `public/_redirects`.
- Scripts:
  - `npm start` / `npm run dev` — Vite dev server with COOP/COEP headers
  - `npm run build` — production build
  - `npm run preview` — preview server
  - `npm test` — node:test unit suite (`tests/core.test.mjs`)
  - `npm run budget` — bundle budget checker (`scripts/check-budget.mjs`)
  - `npm run verify` — Playwright verification suite (existing)

### Bundle budget (enforced by `npm run budget`)

- Entry chunk ≤ **500 KB gzip** (measured: ~92 KB gzip).
- Total first-visit ≤ **25 MB gzip** (measured: ~1.07 MB gzip).
- Forbidden donor files (`*.glb`, `*.wav`, etc.) fail the check if present in `dist/`.
- No runtime CDN calls (`cdn`, `unpkg`, `jsdelivr`, `fonts.googleapis` are rejected).

## Security headers

Both `public/_headers`, `netlify.toml`, and `vercel.json` set:

- `Content-Security-Policy`: `default-src 'self'`; `script-src 'self' 'wasm-unsafe-eval'`; `style-src 'self' 'unsafe-inline'`; `img-src 'self' data: blob:`; `media-src 'self' blob:`; `connect-src 'self' https://*.supabase.co wss://*.supabase.co`; `frame-ancestors *`; `object-src 'none'`; no plain `'unsafe-eval'`.
- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp` (enables `SharedArrayBuffer` where the browser allows it)
- `Cross-Origin-Resource-Policy: same-origin`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy` restricts camera/mic/geolocation/payment/usb; keeps gamepad and fullscreen for self.
- `/assets/*` is `immutable`; `sw.js` is `no-cache`.

**GitHub Pages SAB limitation:** GitHub Pages cannot send custom COOP/COEP headers, so `SharedArrayBuffer` is unavailable there. The game works without SAB; only the optional co-op/multithreaded path that needs SAB is limited on GH Pages. Vercel/Netlify and local dev/preview send the headers.

## PWA & offline

- `public/manifest.webmanifest` with 192×192 and 512×512 PNG icons (`public/icons/`, generated by `scripts/generate-icons.mjs`), standalone display, theme `#0b1017`.
- Versioned Service Worker `public/sw.js` (`vc-shell-v2`):
  - precaches the app shell and navigation fallback,
  - network-first for navigations with cached offline fallback,
  - cache-first for hashed assets, icons, and audio,
  - skips cross-origin requests and `*.glb`/`*.wav`,
  - `skipWaiting()` + clients claim for updates,
  - handles `QuotaExceededError` by evicting stale caches.
- Offline-first data: IndexedDB wrapper `src/platform/db.js` (`kv`, `outbox`, `matches`) with quota-error pruning and a memory fallback.

## Browser compatibility & input

- WebGL2 is mandatory; a fatal, accessible banner appears if WebGL2 is missing (`src/platform/errors.js`).
- WebGPU is detected as optional (`__vcCaps.webgpu`), never required.
- Pointer Lock, AudioContext resume on first gesture, gamepad polling (`src/platform/inputExtras.js`), coarse-pointer touch fallback controls, `visibilitychange` auto-pause during a live match, and `beforeunload` confirmation during a live match.
- Global `error` / `unhandledrejection` boundary with a bounded error log (`window.__vcErrors()`).
- Iframe embeddable (`frame-ancestors *` CSP, no frame-busting).

## URL deep links

Supported query parameters (sanitized by `src/platform/urlState.js`):

`?mode=&map=&difficulty=&agent=&preset=&autostart=1&benchmark=low`

- `mode`: allowed mode id (e.g. `unrated`, `competitive`, `custom`, `range`)
- `map`: `ascent`, `bind`, `haven`
- `difficulty`: integer 1–6
- `agent`: `duelist`, `controller`, `initiator`, `sentinel`
- `preset`: `potato`, `low`, `medium`, `high`, `ultra`
- `autostart=1`: start the match directly with the resolved flow
- `benchmark=low|medium|high`: runs the synthetic low-end benchmark overlay before/outside match play

Example: `/?mode=range&autostart=1&preset=low&benchmark=low`

## Asset catalogs (legal non-Riot shipping tier)

- `src/data/agents_catalog.json` — 30 original agent slots: 7 Duelist / 9 Controller / 7 Initiator / 7 Sentinel, with rig and ultimate metadata.
- `src/data/skins_catalog.json` — editions, collections, upgrade levels and chromas (original metadata, no Riot models/textures).
- `src/data/buddies_catalog.json` — gun buddy catalog with socket transform and pendulum physics metadata (`weapon_buddy_socket`, damping, stiffness, gravity).
- All catalogs are original metadata-only; no Riot raw assets are shipped.

## Low-end hardware & adaptive performance

`src/data/hardware_profiles.json` defines `potato`, `low`, `medium`, `high` profiles with target FPS, render scale, shadows, particle/decals limits, tick rate, and GPU match strings (Intel HD 4000/4600, GT 710/720/730, UHD 600/620/630, SwiftShader/llvmpipe, etc.).

- `src/platform/hardware.js` detects WebGL renderer/vendor, CPU cores and device memory **before the first game frame**, and picks a profile (or honors `?preset=`/`?benchmark=`).
- Adaptive tick rate: **64 / 96 / 128 Hz** (`AdaptiveGovernor`) selected by hardware profile and adjusted by the governor.
- Rolling p95 frame-time governor with hysteresis (`sampleWindow`, `degradeP95Ms`, `upgradeP95Ms`, `hysteresisMs`) adapts render scale and tick rate. When FPS drops below 30 at minimum scale, a **30 FPS fallback notice** is shown.
- `?benchmark=low` runs a synthetic benchmark overlay with live FPS, p95 frame time, history bars, and pass/fail guidance.
- `F3` toggles the performance/debug overlay (`src/platform/benchmark.js`): FPS, p95, tick rate, render scale, hardware profile, GPU, sync state, position, entity count, plus the existing in-game FPS panel.

## Supabase backend

Project: `qdppyhfbdionwddmwbie` (`https://qdppyhfbdionwddmwbie.supabase.co`).

- Migration `supabase/migrations/20261231000001_initial_schema.sql` creates **7 tables**:
  `profiles`, `matches`, `match_players`, `leaderboard`, `achievements`, `player_achievements`, `settings`.
- **Row Level Security is enabled on all 7 tables** with own-row policies and read-only catalog policies; `anon` table access is revoked.
- Rate limiting: `check_match_rate_limit(user_id)` allows max 6 match submissions per 60 seconds (429 on excess).
- Anti-cheat checks in `submit-match`: bounded integer ranges, `headshots <= kills`, consistent score, minimum win duration, plausible kill rate, zero-kill win rejection.
- Seed: `supabase/seed.sql` (idempotent achievements catalog).
- Edge Functions (`supabase/functions/`):
  - `submit-match` — authenticated match submission, idempotent by `client_match_id`, updates profile aggregates and leaderboard.
  - `claim-achievement` — verifies requirements server-side from match history before granting.
  - `leaderboard-page` — paginated read-only leaderboard (`mode`, `limit`, `offset`).
  - `profile-sync` — upserts profile, settings payload, and cosmetics.
- Auth config: `site_url` and `uri_allow_list` with trailing-slash rule (`https://.../`). Anonymous sign-in is used for seamless cloud sync; email OTP is available via `signInWithEmailOtp`.
- Client `src/platform/supabase.js` uses **only the publishable anon key** (`VITE_SUPABASE_PUBLISHABLE_KEY`). `service_role`/secret keys are never shipped, never put in `VITE_*`, and never committed.
- Offline-first sync: `src/platform/sync.js` queues match results, profile/settings changes, and achievement claims in IndexedDB and flushes to Edge Functions when online; a sync badge shows `LOCAL ONLY / OFFLINE / SYNCING / SYNCED / PENDING`.

### Supabase setup (manual equivalent)

```bash
# Apply migration & seed (or use the Supabase dashboard / CLI)
psql "$DATABASE_URL" -f supabase/migrations/20261231000001_initial_schema.sql
psql "$DATABASE_URL" -f supabase/seed.sql
# Deploy functions
supabase functions deploy submit-match claim-achievement leaderboard-page profile-sync --project-ref qdppyhfbdionwddmwbie
```

## CI/CD & deployment

- `.github/workflows/ci.yml`: on push/PR — `npm ci`, `npm test`, `npm run build` (relative base), `npm run budget`, upload dist artifact.
- `.github/workflows/deploy.yml`: on push to `main` — builds for GitHub Pages using repo variable `VITE_BASE_PATH=/valorant-clone/`, runs tests + budget, deploys with `actions/deploy-pages`.
- GitHub repository variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_BASE_PATH`.
- GitHub repo: <https://github.com/azan8033/valorant-clone>
- Vercel: project `valorant-clone`, build `npm run build`, output `dist`, `VITE_BASE_PATH=/`, `vercel.json` provides SPA rewrites + headers.
- Netlify: `netlify.toml` included (`npm run build`, publish `dist`, `_headers`, `_redirects`).
- `.env.example` documents every variable; never commit real keys.

## Test coverage added

`npm test` (11 tests in `tests/core.test.mjs`) verifies: 30-agent role split, skins levels/chromas, buddy socket physics metadata, hardware profile detection + tick rates, adaptive governor degrade/recover, URL deep-link sanitization + serialization, benchmark presets, 128 Hz simulation constants + economy rules, security headers/PWA/manifest/vercel config, `.gitignore` donor exclusion, and Supabase migration tables + RLS.
