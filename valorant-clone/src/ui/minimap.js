// Minimap + schematics + vision cone. Uses the same map layout data as the 3D world.
const cache = new Map();

export function mapTransform(map, size = 460, pad = 10) {
  const b = map.bounds, w = b.x2 - b.x1, h = b.z2 - b.z1;
  const inner = size - pad * 2, s = inner / Math.max(w, h);
  const ox = pad + (inner - w * s) / 2, oz = pad + (inner - h * s) / 2;
  return {
    s, pad,
    px: (x) => ox + (x - b.x1) * s,
    py: (z) => oz + (z - b.z1) * s,
    wx: (px) => b.x1 + (px - ox) / s,
    wz: (py) => b.z1 + (py - oz) / s
  };
}

function staticLayer(map, size) {
  const key = map.id + ':' + size;
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  const g = c.getContext('2d'); const T = mapTransform(map, size, 10);
  const grd = g.createLinearGradient(0, 0, size, size); grd.addColorStop(0, '#0c1622'); grd.addColorStop(1, '#0a111a');
  g.fillStyle = grd; g.fillRect(0, 0, size, size);
  // faint grid
  g.strokeStyle = 'rgba(255,255,255,0.035)'; g.lineWidth = 1;
  for (let i = 1; i < 8; i++) { const p = (size / 8) * i; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, size); g.moveTo(0, p); g.lineTo(size, p); g.stroke(); }
  // walkable rooms
  for (const r of map.openRects) {
    const x = T.px(r[0]), y = T.py(r[1]), w = T.px(r[2]) - x, h = T.py(r[3]) - y;
    g.fillStyle = '#243447'; g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(160,200,235,0.28)'; g.lineWidth = 1.2; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }
  // sites
  for (const s of map.sites) {
    const r = s.rect, x = T.px(r[0]), y = T.py(r[1]), w = T.px(r[2]) - x, h = T.py(r[3]) - y;
    g.fillStyle = s.color + '2b'; g.fillRect(x, y, w, h);
    g.strokeStyle = s.color + 'cc'; g.lineWidth = 2; g.setLineDash([6, 4]); g.strokeRect(x + 1, y + 1, w - 2, h - 2); g.setLineDash([]);
    g.fillStyle = s.color; g.font = '900 ' + Math.round(size * 0.05) + 'px "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.globalAlpha = 0.85; g.fillText(s.id, T.px(s.x), T.py(s.z)); g.globalAlpha = 1;
  }
  // props
  g.fillStyle = 'rgba(8,12,18,0.55)';
  for (const p of map.props || []) g.fillRect(T.px(p.x - p.w / 2), T.py(p.z - p.d / 2), p.w * T.s, p.d * T.s);
  // spawn rings
  for (const side of ['attack', 'defense']) {
    const sp = map.spawns[side]; const x = T.px(sp.x), y = T.py(sp.z);
    g.strokeStyle = side === 'attack' ? 'rgba(255,120,120,0.5)' : 'rgba(120,220,255,0.5)'; g.lineWidth = 2;
    g.beginPath(); g.arc(x, y, Math.max(4, 1.6 * T.s), 0, Math.PI * 2); g.stroke();
  }
  cache.set(key, c);
  return c;
}

export function drawSchematic(canvas, map) {
  const ctx = canvas.getContext('2d'); const w = canvas.width, h = canvas.height;
  canvas.height = canvas.width * 0.62 | 0;
  const size = Math.max(w, canvas.height) || 420;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const layer = staticLayer(map, 460);
  ctx.drawImage(layer, 0, 0, canvas.width, canvas.height);
  // callout labels on larger previews
  if (canvas.height > 260) {
    const T = mapTransform(map, canvas.width, 10);
    ctx.font = '600 ' + Math.round(canvas.width * 0.022) + 'px "Segoe UI", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(225,235,245,0.8)';
    for (const [name, x, z] of map.callouts) ctx.fillText(name, T.px(x), T.py(z));
  }
}

/** Draw live minimap onto the 460x460 HUD canvas. */
export function drawMinimap(canvas, game, opts = {}) {
  const ctx = canvas.getContext('2d'); const size = canvas.width; const map = game.map; const T = mapTransform(map, size, 10);
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(staticLayer(map, size), 0, 0);

  const p = game.player; const now = game.time;
  const view = p || null;
  const side = p ? p.team : game.homeSide;
  const allies = game.actors.filter(a => a.alive && !a.isRangeDummy && a.team === side && (p ? a.id !== p.id || true : true));
  const intel = game.intel || { spotted: new Map(), revealed: new Map(), lastKnown: [], rings: [] };

  // sound rings (white, ~32 m)
  for (const r of intel.rings || []) {
    const age = now - r.born; if (age > 1.4) continue;
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.65 * (1 - age / 1.4)).toFixed(2) + ')'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(T.px(r.x), T.py(r.z), Math.max(4, (r.r || 32) * T.s * Math.min(1, 0.35 + age * 0.9)), 0, Math.PI * 2); ctx.stroke();
  }
  // zones (smokes / fire / orbital / stun)
  for (const z of game.abilities?.zones || []) {
    if (z.expired) continue;
    let col = 'rgba(190,205,220,0.55)';
    if (z.kind === 'fire') col = 'rgba(255,120,40,0.6)'; else if (z.kind === 'orbital') col = 'rgba(255,80,60,0.55)'; else if (z.kind === 'stun') col = 'rgba(170,120,255,0.55)'; else if (z.kind === 'stim') col = 'rgba(80,230,190,0.5)';
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(T.px(z.x), T.py(z.z), Math.max(3, (z.r ?? z.radius ?? 3) * T.s), 0, Math.PI * 2); ctx.fill();
  }
  // smoke volumes (map smoke, cloudburst, cyber cage)
  for (const sm of game.world?.smokes || []) {
    if (sm.dead) continue;
    ctx.fillStyle = sm.kind === 'cybercage' ? 'rgba(150,135,255,0.5)' : 'rgba(205,215,226,0.42)'; ctx.beginPath(); ctx.arc(T.px(sm.x), T.py(sm.z), Math.max(3, (sm.r || 3) * T.s), 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(235,242,250,0.65)'; ctx.lineWidth = 1.4; ctx.stroke();
  }
  // spike
  const sp = game.spike;
  if (game.mode.spikeEnabled) {
    if (sp.planted) {
      const x = T.px(sp.x), y = T.py(sp.z); const pulse = 0.6 + 0.4 * Math.sin(now * 6);
      ctx.fillStyle = sp.red ? 'rgba(255,70,70,' + pulse + ')' : 'rgba(255,209,102,' + pulse + ')';
      ctx.beginPath(); ctx.arc(x, y, size * 0.022, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    } else if (sp.dropped) {
      ctx.fillStyle = '#ffd166'; ctx.fillRect(T.px(sp.x) - 4, T.py(sp.z) - 4, 8, 8);
    }
  }
  // death X marks
  for (const m of opts.marks || []) {
    const x = T.px(m.x), y = T.py(m.z), s = 4.5;
    ctx.strokeStyle = m.team === side ? '#6fc3ff' : '#ff5964'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(x - s, y - s); ctx.lineTo(x + s, y + s); ctx.moveTo(x + s, y - s); ctx.lineTo(x - s, y + s); ctx.stroke();
  }

  if (view && view.alive) {
    const px = T.px(view.x), py = T.py(view.z);
    // vision cone (FOV 103° total, range 30 m, clipped by walls via short ray samples)
    const half = (51.5 * Math.PI) / 180, range = 30;
    const grd = ctx.createRadialGradient(px, py, 2, px, py, range * T.s);
    grd.addColorStop(0, 'rgba(120,220,255,0.34)'); grd.addColorStop(1, 'rgba(120,220,255,0)');
    ctx.save(); ctx.beginPath();
    ctx.moveTo(px, py);
    for (let i = 0; i <= 14; i++) {
      const ang = view.yaw - half + (half * 2 * i) / 14; let dx = Math.sin(ang), dz = Math.cos(ang); let d = range;
      const sx = view.x, sz = view.z;
      for (let t = 1.5; t <= range; t += 1.5) { if (!game.world.walkableAt(sx + dx * t, sz + dz * t)) { d = t; break; } }
      ctx.lineTo(T.px(sx + dx * d), T.py(sz + dz * d));
    }
    ctx.closePath(); ctx.fillStyle = grd; ctx.fill(); ctx.restore();
  }

  // revealed enemies (through walls) — purple rings
  for (const [id] of intel.revealed) {
    const e = game.actorById(id); if (!e || !e.alive) continue;
    const x = T.px(e.x), y = T.py(e.z);
    ctx.strokeStyle = '#c79bff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, size * 0.03 + Math.sin(now * 8) * 2, 0, Math.PI * 2); ctx.stroke();
    dot(ctx, x, y, '#c79bff', size * 0.014);
  }
  // spotted enemies
  for (const [id, pos] of intel.spotted) {
    if (intel.revealed.has(id)) continue;
    dot(ctx, T.px(pos.x), T.py(pos.z), '#ff5964', size * 0.014);
  }
  // last known '?'
  for (const lk of intel.lastKnown || []) {
    ctx.fillStyle = '#ffb454'; ctx.font = '900 ' + Math.round(size * 0.038) + 'px "Segoe UI", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('?', T.px(lk.x), T.py(lk.z));
  }
  // orbs
  for (const o of game.orbs || []) if (o.active) { ctx.fillStyle = 'rgba(255,209,102,0.8)'; ctx.beginPath(); ctx.arc(T.px(o.x), T.py(o.z), size * 0.008, 0, Math.PI * 2); ctx.fill(); }

  // allies
  for (const a of game.actors) {
    if (!a.alive || a.isRangeDummy) continue;
    if (a === p) continue;
    const isAlly = !game.rules.ffa && (p ? a.team === p.team : a.team === game.homeSide);
    if (isAlly) { dot(ctx, T.px(a.x), T.py(a.z), '#3ee0c4', size * 0.014); }
  }
  // player arrow
  if (view && view.alive && p) {
    const x = T.px(view.x), y = T.py(view.z); const fx = Math.sin(view.yaw), fz = Math.cos(view.yaw);
    const r = size * 0.026;
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(fx, -fz));
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#0a0f16'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -r * 1.25); ctx.lineTo(r * 0.85, r); ctx.lineTo(0, r * 0.5); ctx.lineTo(-r * 0.85, r); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
}

function dot(ctx, x, y, color, r) {
  ctx.fillStyle = color; ctx.strokeStyle = 'rgba(5,9,14,0.9)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
}

/** Top-down smoke placement preview. Returns hit-tested map coords or null. */
export function drawPlacement(canvas, game) {
  const ctx = canvas.getContext('2d'); const size = canvas.width; const map = game.map; const T = mapTransform(map, size, 10);
  const pl = game.placement, p = game.player;
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(staticLayer(map, size), 0, 0);
  if (!p) return;
  // map callout labels
  ctx.font = '600 ' + Math.round(size * 0.019) + 'px "Segoe UI", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(220,232,244,0.7)';
  for (const [name, x, z] of map.callouts) ctx.fillText(name, T.px(x), T.py(z));
  // range ring
  if (pl) {
    const r = (pl.range || 45) * T.s;
    ctx.strokeStyle = 'rgba(99,179,255,0.5)'; ctx.lineWidth = 2; ctx.setLineDash([10, 7]);
    ctx.beginPath(); ctx.arc(T.px(p.x), T.py(p.z), r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    // player position
    dot(ctx, T.px(p.x), T.py(p.z), '#3ee0c4', size * 0.014);
    // target preview
    const tx = pl.tx ?? (game.placementPreviewX ?? p.x + Math.sin(p.yaw) * 10);
    const tz = pl.tz ?? (game.placementPreviewZ ?? p.z + Math.cos(p.yaw) * 10);
    const dist = Math.hypot(tx - p.x, tz - p.z);
    const ok = dist <= (pl.range || 45);
    ctx.strokeStyle = ok ? 'rgba(62,224,196,0.95)' : 'rgba(255,70,85,0.9)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(T.px(tx), T.py(tz), (pl.radius || 3.6) * T.s, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = ok ? 'rgba(62,224,196,0.16)' : 'rgba(255,70,85,0.14)'; ctx.fill();
    // line from player
    ctx.strokeStyle = ok ? 'rgba(62,224,196,0.6)' : 'rgba(255,70,85,0.5)'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.moveTo(T.px(p.x), T.py(p.z)); ctx.lineTo(T.px(tx), T.py(tz)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#fff'; ctx.font = '700 ' + Math.round(size * 0.022) + 'px "Consolas", monospace'; ctx.textAlign = 'left';
    ctx.fillText(Math.round(dist) + ' m / ' + (pl.range || 45) + ' m', 18, size - 18);
  }
  // existing zones
  for (const z of game.abilities?.zones || []) {
    if (z.expired) continue;
    ctx.fillStyle = 'rgba(190,205,220,0.35)'; ctx.beginPath(); ctx.arc(T.px(z.x), T.py(z.z), Math.max(3, (z.r ?? z.radius ?? 3) * T.s), 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(220,232,244,0.7)'; ctx.lineWidth = 2; ctx.stroke();
  }
  for (const sm of game.world?.smokes || []) {
    if (sm.dead) continue;
    ctx.fillStyle = 'rgba(200,212,225,0.35)'; ctx.beginPath(); ctx.arc(T.px(sm.x), T.py(sm.z), Math.max(3, sm.r * T.s), 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = 'rgba(220,232,244,0.7)'; ctx.lineWidth = 2; ctx.stroke();
  }
}

export function placementMapHit(canvas, map, clientX, clientY) {
  const r = canvas.getBoundingClientRect(); const T = mapTransform(map, canvas.width, 10);
  const sx = ((clientX - r.left) / r.width) * canvas.width, sy = ((clientY - r.top) / r.height) * canvas.height;
  return { x: T.wx(sx), z: T.wz(sy) };
}
