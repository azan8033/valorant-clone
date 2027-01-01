import { BIND_LABELS, validKeyName } from './profile.js';

const PRESETS = {
  low: { renderScale: 0.75, shadows: 0, shadowSize: 512, bloom: false, bloomStrength: 0.2, ssao: false, fxaa: false, fog: true, grain: false, chroma: false, vignette: false, lut: false, envIntensity: 0.25, dynamicRes: true, aaMode: 'off' },
  medium: { renderScale: 0.9, shadows: 1, shadowSize: 1024, bloom: true, bloomStrength: 0.25, ssao: false, fxaa: true, fog: true, grain: false, chroma: false, vignette: true, lut: true, envIntensity: 0.4, dynamicRes: true, aaMode: 'fxaa' },
  high: { renderScale: 1, shadows: 2, shadowSize: 1536, bloom: true, bloomStrength: 0.32, ssao: false, fxaa: true, fog: true, grain: false, chroma: false, vignette: true, lut: true, envIntensity: 0.5, dynamicRes: true, aaMode: 'fxaa' },
  ultra: { renderScale: 1, shadows: 3, shadowSize: 2048, bloom: true, bloomStrength: 0.42, ssao: true, fxaa: true, fog: true, grain: true, chroma: true, vignette: true, lut: true, envIntensity: 0.65, dynamicRes: false, aaMode: 'fxaa' },
};
const CH_KEYS = ['color', 'size', 'thickness', 'gap', 'outline', 'dot', 'dynamic'];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function chCode(ch) { return `VC;${String(ch.color).replace('#', '')};${ch.size};${ch.thickness};${ch.gap};${ch.outline ? 1 : 0};${ch.dot ? 1 : 0};${ch.dynamic ? 1 : 0}`; }
function parseChCode(code) {
  const p = String(code).trim().split(';'); if (p[0] !== 'VC' || p.length < 8) return null;
  const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  const col = /^[0-9a-fA-F]{6}$/.test(p[1]) ? '#' + p[1] : '#7dffb2';
  return { color: col, size: num(p[2], 1, 20, 6), thickness: num(p[3], 1, 8, 2), gap: num(p[4], 0, 20, 4), outline: p[5] === '1', dot: p[6] === '1', dynamic: p[7] === '1' };
}

export function renderSettings(ui, tab) {
  const s = ui.profile.settings; const panel = document.getElementById('settings-panel');
  for (const b of document.querySelectorAll('#settings-tabs button')) b.classList.toggle('active', b.dataset.tab === tab);
  ui.settingsTab = tab;
  if (tab === 'controls') panel.innerHTML = controlsHtml(s);
  else if (tab === 'crosshair') panel.innerHTML = crosshairHtml(s);
  else if (tab === 'graphics') panel.innerHTML = graphicsHtml(s);
  else if (tab === 'audio') panel.innerHTML = audioHtml(s);
  else if (tab === 'access') panel.innerHTML = accessHtml(s);
  else panel.innerHTML = keysHtml(s);
  bind(ui, tab, panel, s);
  // tab buttons (bind once per render, fine)
  for (const b of document.querySelectorAll('#settings-tabs button')) b.onclick = () => renderSettings(ui, b.dataset.tab);
  document.getElementById('settings-back').onclick = () => ui.closeSettings();
}

function rangeRow(id, label, min, max, step, val, display, hint) {
  return `<div class="set-row"><div class="sr-head"><b>${label}</b><span id="${id}-val">${display}</span></div><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${val}" />${hint ? `<small class="hint">${hint}</small>` : ''}</div>`;
}
function toggleRow(id, label, checked, hint) {
  return `<div class="toggle-row"><div><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</div><label class="switch"><input id="${id}" type="checkbox" ${checked ? 'checked' : ''} /><i></i></label></div>`;
}

function controlsHtml(s) {
  return `<div class="set-grid">
    ${rangeRow('set-sens', 'Mouse sensitivity', 0.05, 2, 0.01, s.sensitivity, s.sensitivity.toFixed(2) + ' · ' + Math.round(s.sensitivity * s.dpi) + ' eDPI', 'In-game sensitivity multiplier. eDPI = sensitivity × DPI.')}
    <div class="set-row"><div class="sr-head"><b>Mouse DPI</b><span id="set-dpi-val">${s.dpi}</span></div><input id="set-dpi" type="number" min="100" max="32000" step="50" value="${s.dpi}" /><small class="hint">Used only for the eDPI readout. Your mouse applies its own DPI.</small></div>
    ${rangeRow('set-ads', 'ADS sensitivity multiplier', 0.3, 1.5, 0.01, s.adsSens, s.adsSens.toFixed(2) + '×', 'Scales look speed while aiming down sights.')}
    <div class="set-row"><div class="sr-head"><b>Field of view</b><span>103° LOCKED</span></div><input type="text" value="103° horizontal (16:9) — locked for competitive consistency" disabled /><small class="hint">FOV is fixed at 103° horizontal and cannot be changed. Fixed 16:9 vertical mapping is applied to every aspect ratio.</small></div>
    ${toggleRow('set-invert', 'Invert vertical look', !!s.invertY, 'Flips mouse Y for aiming up and down.')}
  </div>`;
}

function crosshairHtml(s) {
  const ch = s.crosshair;
  return `<div class="set-grid">
    <div class="set-row wide"><div class="ch-preview" id="ch-preview"><div class="crosshair" id="ch-preview-el"><i class="ch t"></i><i class="ch b"></i><i class="ch l"></i><i class="ch r"></i><i class="ch dot"></i></div></div></div>
    <div class="set-row"><div class="sr-head"><b>Color</b><span id="ch-color-val">${ch.color.toUpperCase()}</span></div><div style="display:flex;gap:8px;flex-wrap:wrap">${['#7dffb2', '#7df9ff', '#ffffff', '#ffd166', '#ff4655', '#c79bff'].map(c => `<button class="btn btn-small ch-swatch" data-color="${c}" style="border-color:${c === ch.color ? c : ''};color:${c}">${c.toUpperCase()}</button>`).join('')}</div><input id="ch-color" type="color" value="${ch.color}" style="margin-top:6px" /></div>
    ${rangeRow('ch-size', 'Line length', 1, 20, 1, ch.size, ch.size + ' px')}
    ${rangeRow('ch-thick', 'Line thickness', 1, 8, 1, ch.thickness, ch.thickness + ' px')}
    ${rangeRow('ch-gap', 'Center gap', 0, 20, 1, ch.gap, ch.gap + ' px')}
    ${toggleRow('ch-outline', 'Outline', ch.outline, 'Dark 1 px outline for visibility on bright maps.')}
    ${toggleRow('ch-dot', 'Center dot', ch.dot, 'Single pixel dot at the center.')}
    ${toggleRow('ch-dynamic', 'Dynamic bloom gap', ch.dynamic, 'Crosshair opens with movement and weapon bloom (accuracy feedback).')}
    <div class="set-row wide"><div class="sr-head"><b>Crosshair code</b><span>EXPORT / IMPORT</span></div><div style="display:flex;gap:8px;flex-wrap:wrap"><input id="ch-code" type="text" readonly value="${chCode(ch)}" style="flex:1;min-width:260px" /><button class="btn btn-small" id="ch-copy">COPY</button><button class="btn btn-small" id="ch-import">IMPORT CODE</button></div><small class="hint" id="ch-msg">Copy this code to save the crosshair, or paste a code into the field and apply it.</small></div>
  </div>`;
}

function graphicsHtml(s) {
  return `<div class="set-grid">
    <div class="set-row wide"><div class="sr-head"><b>Graphics preset</b><span id="gr-preset-val">${String(s.preset).toUpperCase()}</span></div><div class="preset-row" id="gr-presets">${['low', 'medium', 'high', 'ultra'].map(p => `<button data-preset="${p}" class="${s.preset === p ? 'active' : ''}">${p.toUpperCase()}</button>`).join('')}</div><small class="hint">Presets set the options below. Ultra enables all advanced effects. Every change applies immediately.</small></div>
    ${rangeRow('gr-scale', 'Render scale', 0.5, 1.5, 0.05, s.renderScale, Math.round(s.renderScale * 100) + '%', 'Internal resolution scale (50–150 %).')}
    ${toggleRow('gr-dyn', 'Dynamic resolution', !!s.dynamicRes, 'Drops render scale toward 0.65× when frame time exceeds the 16.6 ms budget, restores with headroom.')}
    <div class="set-row"><div class="sr-head"><b>Shadow cascades</b><span id="gr-shadows-val">${['OFF', '1 CASCADE', '2 CASCADES', '4 CASCADES'][s.shadows] || s.shadows}</span></div><input id="gr-shadows" type="range" min="0" max="3" step="1" value="${s.shadows}" /><small class="hint">0 off · 1 single map · 2 dual split · 3 four-way split along view depth, PCF soft shadows.</small></div>
    <div class="set-row"><div class="sr-head"><b>Shadow map size</b><span id="gr-ss-val">${s.shadowSize}²</span></div><select id="gr-ss"><option value="512" ${s.shadowSize === 512 ? 'selected' : ''}>512 × 512</option><option value="1024" ${s.shadowSize === 1024 ? 'selected' : ''}>1024 × 1024</option><option value="1536" ${s.shadowSize === 1536 ? 'selected' : ''}>1536 × 1536</option><option value="2048" ${s.shadowSize === 2048 ? 'selected' : ''}>2048 × 2048</option></select></div>
    <div class="set-row"><div class="sr-head"><b>Anti-aliasing</b><span id="gr-aa-val">${s.aaMode === 'off' ? 'OFF' : 'FXAA + TAA-LIKE ACCUMULATION OFF'}</span></div><select id="gr-aa"><option value="off" ${s.aaMode === 'off' ? 'selected' : ''}>Off</option><option value="fxaa" ${s.aaMode !== 'off' ? 'selected' : ''}>FXAA (post-process)</option></select><small class="hint">FXAA is the post-process AA pass. True temporal TAA is not implemented in this offline build.</small></div>
    <div class="set-row"><div class="sr-head"><b>Texture / IBL quality</b><span id="gr-env-val">${Math.round((s.envIntensity || 0.5) * 100)}%</span></div><input id="gr-env" type="range" min="0" max="1" step="0.05" value="${s.envIntensity}" /><small class="hint">Prefiltered environment (PMREM) intensity. Maps use procedural PBR materials, not KTX2 textures.</small></div>
    ${toggleRow('gr-bloom', 'Bloom', !!s.bloom, 'Thresholded HDR bloom via UnrealBloomPass.')}
    ${toggleRow('gr-ssao', 'SSAO / GTAO', !!s.ssao, 'Ground-truth ambient occlusion pass (GTAOPass).')}
    ${toggleRow('gr-fog', 'Volumetric-style fog', !!s.fog, 'Depth fog with the map palette.')}
    ${toggleRow('gr-grain', 'Film grain', !!s.grain, 'Subtle animated grain, applied in the grade pass.')}
    ${toggleRow('gr-chroma', 'Chromatic aberration', !!s.chroma, 'RGB offset toward screen edges.')}
    ${toggleRow('gr-vignette', 'Vignette', !!s.vignette, 'Edge darkening in the grade pass.')}
    ${toggleRow('gr-lut', 'Per-map color grade (LUT-style)', !!s.lut, 'Per-map RGB grade + saturation; Ascent warm, Haven cool, Bind amber.')}
    ${toggleRow('gr-mb', 'Motion blur (optional, default off)', !!s.motionBlur, 'Radial motion-blur approximation in the grade pass; off by default as in competitive play.')}
    ${toggleRow('gr-dof', 'ADS depth of field (optional)', !!s.dof, 'Subtle radial edge blur while aiming down sights (approximation, no depth buffer pass).')}
    <div class="set-row"><div class="sr-head"><b>FPS cap</b><span id="gr-fps-val">${s.fpsCap ? s.fpsCap + ' FPS' : 'UNCAPPED'}</span></div><select id="gr-fps"><option value="0" ${!s.fpsCap ? 'selected' : ''}>Uncapped</option>${[30, 60, 120, 144, 240].map(v => `<option value="${v}" ${s.fpsCap === v ? 'selected' : ''}>${v} FPS</option>`).join('')}</select></div>
    ${toggleRow('gr-vsync', 'VSync', !!s.vsync, 'Presentation sync hint. Turning VSync on/off applies immediately; browser compositing may still impose sync.')}
    ${toggleRow('gr-fpspanel', 'Performance overlay (also F3)', !!s.showFps, 'CPU ms, simulation ms, draw calls, triangles, memory and render resolution.')}
    <div class="set-row wide"><small class="hint">Not implemented as true GPU passes in this offline build: CSM, SSR, volumetric god rays, tessellation parallax, hardware MSAA, and true temporal TAA. The stack uses forward PBR + HDR half-float composer + GTAO + bloom + grade + FXAA + ACES. Depth prepass/opaque/sorted-transparent ordering is handled by Three.js; geometry is merged per material to cut draw calls.</small></div>
  </div>`;
}

function audioHtml(s) {
  return `<div class="set-grid">
    ${rangeRow('au-master', 'Master volume', 0, 1, 0.01, s.master, Math.round(s.master * 100) + '%')}
    ${rangeRow('au-sfx', 'SFX — weapons, footsteps, abilities', 0, 1, 0.01, s.sfx, Math.round(s.sfx * 100) + '%', 'Footsteps and gunfire are mixed at SFX priority and duck music/ambience.')}
    ${rangeRow('au-amb', 'Ambience', 0, 1, 0.01, s.ambience, Math.round(s.ambience * 100) + '%')}
    ${rangeRow('au-voice', 'Voice lines', 0, 1, 0.01, s.voice, Math.round(s.voice * 100) + '%')}
    ${rangeRow('au-music', 'Music', 0, 1, 0.01, s.music, Math.round(s.music * 100) + '%')}
    <div class="set-row wide"><small class="hint">Bus layout: Master → SFX / Ambience / Voice / Music. Sounds are synthesized with the Web Audio API using the copied donor WAVs for gunfire/reload/equip where available. Stereo pan + distance attenuation are applied; walls low-pass and muffle rather than mute. Use captions in Accessibility for ability and system callouts.</small></div>
  </div>`;
}

function accessHtml(s) {
  return `<div class="set-grid">
    ${rangeRow('ac-ui', 'UI scale', 0.8, 1.3, 0.05, s.uiScale, Math.round(s.uiScale * 100) + '%', 'Scales the whole HUD and menu layer.')}
    ${rangeRow('ac-hud', 'HUD opacity', 0.3, 1, 0.05, s.hudOpacity, Math.round(s.hudOpacity * 100) + '%')}
    <div class="set-row"><div class="sr-head"><b>Colorblind mode</b><span>${s.colorblind.toUpperCase()}</span></div><select id="ac-cb"><option value="none" ${s.colorblind === 'none' ? 'selected' : ''}>Off</option><option value="protanopia" ${s.colorblind === 'protanopia' ? 'selected' : ''}>Protanopia (red-weak filter)</option><option value="deuteranopia" ${s.colorblind === 'deuteranopia' ? 'selected' : ''}>Deuteranopia (green-weak filter)</option><option value="tritanopia" ${s.colorblind === 'tritanopia' ? 'selected' : ''}>Tritanopia (blue-weak filter)</option></select><small class="hint">Applies a hue/saturation correction to the 3D view. HUD keeps teammate (teal) vs enemy (red) plus icon shapes.</small></div>
    ${toggleRow('ac-motion', 'Reduced motion', !!s.reducedMotion, 'Turns off CSS animations, cuts camera shake to 15 % and lowers flash intensity.')}
    ${toggleRow('ac-cap', 'Closed captions', !!s.captions, 'System and ability callouts are always shown as caption lines; this toggle marks the preference for match captions.')}
    <div class="set-row wide"><small class="hint">Controller support: not implemented. Every keyboard action can be rebound under Key Binds (mouse buttons are fixed: LMB fire, RMB ADS).</small></div>
  </div>`;
}

function keysHtml(s) {
  return `<div style="margin-bottom:10px;font-size:11px;color:var(--muted);letter-spacing:0.04em">Click a binding, then press the new key. Esc cancels. If the key is already used, the two bindings swap. Mouse look, fire and ADS are fixed.</div><div class="keybind-list">${Object.keys(BIND_LABELS).map(action => `<div class="kb-row"><span>${esc(BIND_LABELS[action])}</span><button data-action="${action}" class="${uiCapturing(ui, action) ? 'capturing' : ''}">${uiCapturing(ui, action) ? 'PRESS A KEY...' : esc(validKeyName(s.binds[action]))}</button></div>`).join('')}</div>`;
}
function uiCapturing(ui, action) { return ui.capturing === action; }

function updatePreview(panel, ch) {
  const el = panel.querySelector('#ch-preview-el'); if (!el) return;
  el.style.setProperty('--ch-color', ch.color); el.style.setProperty('--ch-size', ch.size + 'px'); el.style.setProperty('--ch-thick', ch.thickness + 'px'); el.style.setProperty('--ch-gap', ch.gap + 'px'); el.style.setProperty('--ch-dot', ch.dot ? 1 : 0);
  el.classList.toggle('no-outline', !ch.outline);
}

function bind(ui, tab, panel, s) {
  const $ = (id) => panel.querySelector('#' + id);
  const on = (id, ev, fn) => { const e = $(id); if (e) e.addEventListener(ev, fn); };
  const push = (graphics = false) => ui.pushSettings({ graphics });
  if (tab === 'controls') {
    on('set-sens', 'input', (e) => { s.sensitivity = Number(e.target.value); $('set-sens-val').textContent = s.sensitivity.toFixed(2) + ' · ' + Math.round(s.sensitivity * s.dpi) + ' eDPI'; push(); });
    on('set-dpi', 'input', (e) => { s.dpi = Math.max(100, Math.min(32000, Number(e.target.value) || 800)); $('set-dpi-val').textContent = s.dpi; const v = $('set-sens-val'); if (v) v.textContent = s.sensitivity.toFixed(2) + ' · ' + Math.round(s.sensitivity * s.dpi) + ' eDPI'; push(); });
    on('set-ads', 'input', (e) => { s.adsSens = Number(e.target.value); $('set-ads-val').textContent = s.adsSens.toFixed(2) + '×'; push(); });
    on('set-invert', 'change', (e) => { s.invertY = e.target.checked; push(); });
  } else if (tab === 'crosshair') {
    const ch = s.crosshair; updatePreview(panel, ch);
    const refresh = () => { updatePreview(panel, ch); const c = $('ch-code'); if (c) c.value = chCode(ch); const cv = $('ch-color-val'); if (cv) cv.textContent = ch.color.toUpperCase(); const cc = $('ch-color'); if (cc) cc.value = ch.color; push(); };
    on('ch-color', 'input', (e) => { ch.color = e.target.value; refresh(); });
    for (const b of panel.querySelectorAll('.ch-swatch')) b.addEventListener('click', () => { ch.color = b.dataset.color; refresh(); });
    on('ch-size', 'input', (e) => { ch.size = Number(e.target.value); $('ch-size-val').textContent = ch.size + ' px'; refresh(); });
    on('ch-thick', 'input', (e) => { ch.thickness = Number(e.target.value); $('ch-thick-val').textContent = ch.thickness + ' px'; refresh(); });
    on('ch-gap', 'input', (e) => { ch.gap = Number(e.target.value); $('ch-gap-val').textContent = ch.gap + ' px'; refresh(); });
    on('ch-outline', 'change', (e) => { ch.outline = e.target.checked; refresh(); });
    on('ch-dot', 'change', (e) => { ch.dot = e.target.checked; refresh(); });
    on('ch-dynamic', 'change', (e) => { ch.dynamic = e.target.checked; refresh(); });
    on('ch-copy', 'click', async () => { const inp = $('ch-code'); inp.select(); let ok = false; try { await navigator.clipboard.writeText(inp.value); ok = true; } catch (err) { try { ok = document.execCommand('copy'); } catch (e2) { ok = false; } } $('ch-msg').textContent = ok ? 'Copied to clipboard: ' + inp.value : 'Clipboard blocked — the code is selected, copy it manually.'; });
    on('ch-import', 'click', () => { const parsed = parseChCode($('ch-code').value); if (!parsed) { $('ch-msg').textContent = 'Invalid code. Expected VC;RRGGBB;size;thickness;gap;outline;dot;dynamic'; return; } Object.assign(ch, parsed); renderSettings(ui, 'crosshair'); push(); });
  } else if (tab === 'graphics') {
    for (const b of panel.querySelectorAll('#gr-presets button')) b.addEventListener('click', () => { const p = PRESETS[b.dataset.preset]; if (!p) return; Object.assign(s, p, { preset: b.dataset.preset }); renderSettings(ui, 'graphics'); push(true); });
    on('gr-scale', 'input', (e) => { s.renderScale = Number(e.target.value); $('gr-scale-val').textContent = Math.round(s.renderScale * 100) + '%'; push(true); });
    on('gr-dyn', 'change', (e) => { s.dynamicRes = e.target.checked; push(true); });
    on('gr-shadows', 'input', (e) => { s.shadows = Number(e.target.value); $('gr-shadows-val').textContent = ['OFF', '1 CASCADE', '2 CASCADES', '4 CASCADES'][s.shadows] || s.shadows; push(true); });
    on('gr-ss', 'change', (e) => { s.shadowSize = Number(e.target.value); $('gr-ss-val').textContent = s.shadowSize + '²'; push(true); });
    on('gr-aa', 'change', (e) => { s.aaMode = e.target.value; s.fxaa = s.aaMode !== 'off'; $('gr-aa-val').textContent = s.aaMode === 'off' ? 'OFF' : 'FXAA (post-process)'; push(true); });
    on('gr-env', 'input', (e) => { s.envIntensity = Number(e.target.value); $('gr-env-val').textContent = Math.round(s.envIntensity * 100) + '%'; push(true); });
    const tg = (id, key) => on(id, 'change', (e) => { s[key] = e.target.checked; push(true); });
    tg('gr-bloom', 'bloom'); tg('gr-ssao', 'ssao'); tg('gr-fog', 'fog'); tg('gr-grain', 'grain'); tg('gr-chroma', 'chroma'); tg('gr-vignette', 'vignette'); tg('gr-lut', 'lut'); tg('gr-mb', 'motionBlur'); tg('gr-dof', 'dof');
    on('gr-fps', 'change', (e) => { s.fpsCap = Number(e.target.value); $('gr-fps-val').textContent = s.fpsCap ? s.fpsCap + ' FPS' : 'UNCAPPED'; push(false); });
    on('gr-vsync', 'change', (e) => { s.vsync = e.target.checked; push(false); });
    on('gr-fpspanel', 'change', (e) => { s.showFps = e.target.checked; push(false); });
    // changing individual options breaks the preset label only visually; keep selected preset highlight until another preset is chosen
  } else if (tab === 'audio') {
    const au = (id, key) => on(id, 'input', (e) => { s[key] = Number(e.target.value); $(id + '-val').textContent = Math.round(s[key] * 100) + '%'; push(false); });
    au('au-master', 'master'); au('au-sfx', 'sfx'); au('au-amb', 'ambience'); au('au-voice', 'voice'); au('au-music', 'music');
  } else if (tab === 'access') {
    on('ac-ui', 'input', (e) => { s.uiScale = Number(e.target.value); $('ac-ui-val').textContent = Math.round(s.uiScale * 100) + '%'; push(false); });
    on('ac-hud', 'input', (e) => { s.hudOpacity = Number(e.target.value); $('ac-hud-val').textContent = Math.round(s.hudOpacity * 100) + '%'; push(false); });
    on('ac-cb', 'change', (e) => { s.colorblind = e.target.value; push(false); renderSettings(ui, 'access'); });
    on('ac-motion', 'change', (e) => { s.reducedMotion = e.target.checked; push(false); });
    on('ac-cap', 'change', (e) => { s.captions = e.target.checked; push(false); });
  } else if (tab === 'keys') {
    for (const b of panel.querySelectorAll('.kb-row button')) b.addEventListener('click', () => { ui.capturing = b.dataset.action; renderSettings(ui, 'keys'); });
  }
}
