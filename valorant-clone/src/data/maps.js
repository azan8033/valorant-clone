// Map layout data. Each map is defined by walkable rectangles. Solid building
// blocks are generated from the complement so corridors and rooms always line up.

export const MAP_ORDER = ['ascent', 'haven', 'bind'];

export const MAPS = {
  ascent: {
    id: 'ascent', name: 'Ascent', subtitle: 'Sunset rooftops · 2 sites · 3 lanes',
    blurb: 'Warm stone courtyards and a long Mid spine. Classic two-site layout with Market connecting Mid to the CT hall.',
    bounds: { x1: -48, z1: -48, x2: 48, z2: 48 },
    theme: {
      skyTop: '#20385f', skyHorizon: '#ff9d6c', fog: '#e3b48f', ground: '#8a6b52', ground2: '#6f5540',
      wall: '#d8c3a5', wall2: '#b89a7a', roof: '#a85d45', crate: '#b58048', metal: '#5d6b78',
      accent: '#ff5f5a', accent2: '#41d3c6', sun: '#ffd2a1', hemiSky: '#bcd7ff', hemiGround: '#6b4a35', exposure: 1.05
    },
    spawns: { attack: { x: 0, z: -41, yaw: Math.PI }, defense: { x: 0, z: 40, yaw: 0 } },
    sites: [
      { id: 'A', name: 'A Site', x: -29, z: 8, radius: 7.4, rect: [-38, -2, -20, 16], color: '#ff5f5a' },
      { id: 'B', name: 'B Site', x: 29, z: 8, radius: 7.4, rect: [20, -2, 38, 16], color: '#41d3c6' }
    ],
    openRects: [
      [-9, -45, 9, -37], [-36, -43, -9, -37], [9, -43, 36, -37],
      [-36, -37, -24, -2], [-5, -37, 5, 20], [24, -37, 36, -2],
      [-38, -2, -20, 16], [20, -2, 38, 16],
      [-10, 10, 10, 20], [-20, 10, -5, 15], [5, 10, 20, 15],
      [-34, 16, -24, 28], [24, 16, 34, 28],
      [-3, 20, 3, 28], [-34, 28, 34, 34], [-9, 34, 9, 45]
    ],
    props: [
      { x: -31, z: 4, w: 2.2, d: 2.2, h: 1.6 }, { x: -25, z: 11.5, w: 2.8, d: 1.4, h: 1.8 },
      { x: -35, z: 12.5, w: 1.5, d: 1.5, h: 1.4 }, { x: -22.5, z: 4.5, w: 1.4, d: 2.6, h: 1.5 },
      { x: 31, z: 4, w: 2.2, d: 2.2, h: 1.6 }, { x: 25, z: 11.5, w: 2.8, d: 1.4, h: 1.8 },
      { x: 35, z: 12.5, w: 1.5, d: 1.5, h: 1.4 }, { x: 22.5, z: 4.5, w: 1.4, d: 2.6, h: 1.5 },
      { x: 0, z: -12, w: 2.2, d: 2.2, h: 1.8 }, { x: -3.2, z: 0, w: 1.4, d: 2.6, h: 1.5 },
      { x: 3.2, z: 5, w: 2.0, d: 2.0, h: 1.6 }, { x: 0, z: 24.5, w: 1.4, d: 1.4, h: 1.3 },
      { x: -15, z: -40, w: 1.8, d: 1.8, h: 1.4 }, { x: 15, z: -40, w: 1.8, d: 1.8, h: 1.4 },
      { x: -16, z: 31, w: 2.2, d: 2.2, h: 1.6 }, { x: 16, z: 31, w: 2.2, d: 2.2, h: 1.6 },
      { x: -33, z: -25, w: 1.5, d: 3.0, h: 1.6 }, { x: 33, z: -25, w: 1.5, d: 3.0, h: 1.6 }
    ],
    callouts: [
      ['Attacker Spawn', 0, -41], ['A Lobby', -22, -40], ['B Lobby', 22, -40], ['A Main', -30, -20],
      ['Mid', 0, -16], ['B Main', 30, -20], ['A Site', -29, 8], ['B Site', 29, 8],
      ['Mid Courtyard', 0, 14], ['A Link', -13, 12.5], ['B Link', 13, 12.5], ['Market', 0, 24],
      ['A Back', -29, 22], ['B Back', 29, 22], ['CT Hall', 0, 31], ['Defender Spawn', 0, 40]
    ],
    lanes: [
      { id: 'A-main', name: 'A Main', site: 'A', role: 'entry' },
      { id: 'B-main', name: 'B Main', site: 'B', role: 'entry' },
      { id: 'A-mid', name: 'Mid → A', site: 'A', role: 'support' },
      { id: 'B-mid', name: 'Mid → B', site: 'B', role: 'support' }
    ],
    holdPoints: {
      A: [{ x: -33, z: 11 }, { x: -25, z: 13 }, { x: -31, z: 1 }, { x: -22, z: 9 }],
      B: [{ x: 33, z: 11 }, { x: 25, z: 13 }, { x: 31, z: 1 }, { x: 22, z: 9 }]
    },
    attackPoints: { A: [-30, 1], B: [30, 1] }
  },

  haven: {
    id: 'haven', name: 'Haven', subtitle: 'Stone gardens · 3 sites · 3 lanes',
    blurb: 'Three sites (A, B, C) around a central court. Defenders must read the rotation; attackers can fake one site and hit another.',
    bounds: { x1: -50, z1: -48, x2: 50, z2: 48 },
    theme: {
      skyTop: '#173c4a', skyHorizon: '#8fd0c4', fog: '#a9c9c3', ground: '#5c6d62', ground2: '#46554c',
      wall: '#d3d6ca', wall2: '#a7b4ab', roof: '#516b63', crate: '#8f7250', metal: '#4c606b',
      accent: '#3ee0c4', accent2: '#ff7a66', sun: '#f1fff4', hemiSky: '#c9f0ee', hemiGround: '#405449', exposure: 1.0
    },
    spawns: { attack: { x: 0, z: -41, yaw: Math.PI }, defense: { x: 0, z: 40, yaw: 0 } },
    sites: [
      { id: 'A', name: 'A Site', x: -33, z: 8, radius: 7.4, rect: [-42, -2, -24, 16], color: '#ff5f5a' },
      { id: 'B', name: 'B Site', x: 0, z: 15, radius: 5.6, rect: [-9, 5, 9, 24], color: '#ffd166' },
      { id: 'C', name: 'C Site', x: 33, z: 8, radius: 7.4, rect: [24, -2, 42, 16], color: '#41d3c6' }
    ],
    openRects: [
      [-9, -45, 9, -37], [-40, -43, -9, -37], [9, -43, 40, -37],
      [-40, -37, -32, -2], [-5, -37, 5, 4], [32, -37, 40, -2],
      [-42, -2, -24, 16], [-9, 4, 9, 24], [24, -2, 42, 16],
      [-24, 10, -9, 15], [9, 10, 24, 15],
      [-38, 16, -28, 26], [28, 16, 38, 26], [-8, 24, 8, 35],
      [-38, 26, 38, 32], [-9, 32, 9, 45]
    ],
    props: [
      { x: -35, z: 3, w: 2.2, d: 2.2, h: 1.6 }, { x: -29, z: 11, w: 2.6, d: 1.4, h: 1.8 },
      { x: -39, z: 12, w: 1.5, d: 1.5, h: 1.4 }, { x: -26.5, z: 5, w: 1.5, d: 2.2, h: 1.5 },
      { x: 35, z: 3, w: 2.2, d: 2.2, h: 1.6 }, { x: 29, z: 11, w: 2.6, d: 1.4, h: 1.8 },
      { x: 39, z: 12, w: 1.5, d: 1.5, h: 1.4 }, { x: 26.5, z: 5, w: 1.5, d: 2.2, h: 1.5 },
      { x: -5.6, z: 8.6, w: 1.8, d: 1.8, h: 1.5 }, { x: 5.6, z: 8.6, w: 1.8, d: 1.8, h: 1.5 },
      { x: -5.6, z: 20.4, w: 1.8, d: 1.8, h: 1.5 }, { x: 5.6, z: 20.4, w: 1.8, d: 1.8, h: 1.5 },
      { x: 0, z: -18, w: 2.2, d: 2.2, h: 1.8 }, { x: -2.5, z: -6, w: 1.3, d: 2.5, h: 1.5 },
      { x: 2.5, z: -1, w: 1.6, d: 1.6, h: 1.4 },
      { x: -20, z: 29.3, w: 2.2, d: 2.2, h: 1.6 }, { x: 20, z: 29.3, w: 2.2, d: 2.2, h: 1.6 },
      { x: -33, z: -22, w: 1.5, d: 2.6, h: 1.5 }, { x: 36, z: -22, w: 1.5, d: 2.6, h: 1.5 }
    ],
    callouts: [
      ['Attacker Spawn', 0, -41], ['A Lobby', -24, -40], ['C Lobby', 24, -40], ['A Long', -36, -20],
      ['B Main', 0, -20], ['C Long', 36, -20], ['A Site', -33, 8], ['B Site', 0, 15],
      ['C Site', 33, 8], ['A Link', -16, 12.5], ['C Link', 16, 12.5], ['A Back', -33, 21],
      ['C Back', 33, 21], ['B Back', 0, 28], ['CT Hall', 0, 29], ['Defender Spawn', 0, 40]
    ],
    lanes: [
      { id: 'A-long', name: 'A Long', site: 'A', role: 'entry' },
      { id: 'C-long', name: 'C Long', site: 'C', role: 'entry' },
      { id: 'B-main', name: 'B Main', site: 'B', role: 'support' }
    ],
    holdPoints: {
      A: [{ x: -36, z: 9 }, { x: -29, z: 12 }, { x: -32, z: 2 }, { x: -26, z: 8 }],
      B: [{ x: -6, z: 14 }, { x: 6, z: 14 }, { x: 0, z: 21 }, { x: 0, z: 7 }],
      C: [{ x: 36, z: 9 }, { x: 29, z: 12 }, { x: 32, z: 2 }, { x: 26, z: 8 }]
    },
    attackPoints: { A: [-33, -3], B: [0, 5], C: [33, -3] }
  },

  bind: {
    id: 'bind', name: 'Bind', subtitle: 'Desert blocks · 2 sites · 5 lanes',
    blurb: 'Tight desert corridors with two routes to each site. A Short and B Short are fast, dangerous flanks off the spawn lobby.',
    bounds: { x1: -44, z1: -46, x2: 44, z2: 46 },
    theme: {
      skyTop: '#3b2a55', skyHorizon: '#ffb56b', fog: '#e6bf98', ground: '#a17f5c', ground2: '#7d6043',
      wall: '#e7cfae', wall2: '#c9a67e', roof: '#b4623f', crate: '#9c6a3f', metal: '#59616e',
      accent: '#ffb703', accent2: '#ff5f5a', sun: '#ffd9a8', hemiSky: '#ffe1c2', hemiGround: '#5d4530', exposure: 1.05
    },
    spawns: { attack: { x: 0, z: -40, yaw: Math.PI }, defense: { x: 0, z: 39, yaw: 0 } },
    sites: [
      { id: 'A', name: 'A Site', x: -29, z: 6, radius: 7.4, rect: [-40, -2, -18, 15], color: '#ff5f5a' },
      { id: 'B', name: 'B Site', x: 29, z: 6, radius: 7.4, rect: [18, -2, 40, 15], color: '#ffb703' }
    ],
    openRects: [
      [-8, -43, 8, -36], [-38, -42, -8, -36], [8, -42, 38, -36],
      [-38, -36, -26, -2], [-22, -36, -17, -2], [-5, -36, 5, 26], [17, -36, 22, -2], [26, -36, 38, -2],
      [-40, -2, -18, 15], [18, -2, 40, 15],
      [-18, 7, -5, 12], [5, 7, 18, 12],
      [-34, 15, -26, 26], [26, 15, 34, 26],
      [-34, 26, 34, 33], [-8, 33, 8, 44]
    ],
    props: [
      { x: -30, z: 3, w: 2.2, d: 2.2, h: 1.6 }, { x: -24, z: 11, w: 2.4, d: 1.4, h: 1.8 },
      { x: -37, z: 12, w: 1.5, d: 1.5, h: 1.4 }, { x: -20.5, z: 5, w: 1.4, d: 2.2, h: 1.5 },
      { x: 30, z: 3, w: 2.2, d: 2.2, h: 1.6 }, { x: 24, z: 11, w: 2.4, d: 1.4, h: 1.8 },
      { x: 37, z: 12, w: 1.5, d: 1.5, h: 1.4 }, { x: 20.5, z: 5, w: 1.4, d: 2.2, h: 1.5 },
      { x: 0, z: -16, w: 2.0, d: 2.0, h: 1.6 }, { x: -2.5, z: -5, w: 1.2, d: 2.4, h: 1.4 },
      { x: 2.5, z: 4, w: 1.6, d: 1.6, h: 1.4 }, { x: 0, z: 19, w: 2.4, d: 1.4, h: 1.6 },
      { x: -33, z: -24, w: 1.5, d: 2.5, h: 1.5 }, { x: 33, z: -24, w: 1.5, d: 2.5, h: 1.5 },
      { x: -15, z: 29.5, w: 2.2, d: 2.2, h: 1.6 }, { x: 15, z: 29.5, w: 2.2, d: 2.2, h: 1.6 },
      { x: -23, z: -39, w: 1.8, d: 1.8, h: 1.4 }, { x: 23, z: -39, w: 1.8, d: 1.8, h: 1.4 }
    ],
    callouts: [
      ['Attacker Spawn', 0, -40], ['A Lobby', -23, -39], ['B Lobby', 23, -39], ['A Main', -32, -20],
      ['A Short', -19.5, -20], ['Mid', 0, -20], ['B Short', 19.5, -20], ['B Main', 32, -20],
      ['A Site', -29, 6], ['B Site', 29, 6], ['A Link', -11.5, 9.5], ['B Link', 11.5, 9.5],
      ['A Back', -30, 20], ['B Back', 30, 20], ['CT Hall', 0, 29.5], ['Defender Spawn', 0, 39]
    ],
    lanes: [
      { id: 'A-main', name: 'A Main', site: 'A', role: 'entry' },
      { id: 'A-short', name: 'A Short', site: 'A', role: 'support' },
      { id: 'mid', name: 'Mid', site: 'B', role: 'support' },
      { id: 'B-main', name: 'B Main', site: 'B', role: 'entry' }
    ],
    holdPoints: {
      A: [{ x: -33, z: 7 }, { x: -25, z: 11 }, { x: -29, z: 1 }, { x: -21, z: 8 }],
      B: [{ x: 33, z: 7 }, { x: 25, z: 11 }, { x: 29, z: 1 }, { x: 21, z: 8 }]
    },
    attackPoints: { A: [-29, -4], B: [29, -4] }
  }
};

export const MINIMAP_COLORS = {
  ascent: { bg: '#1b2433', building: '#33435a', open: '#546b86', siteA: '#ff5f5a', siteB: '#41d3c6', siteC: '#ffd166' },
  haven: { bg: '#15272d', building: '#28454a', open: '#426a6b', siteA: '#ff5f5a', siteB: '#ffd166', siteC: '#41d3c6' },
  bind: { bg: '#2a2030', building: '#4a3948', open: '#755c62', siteA: '#ff5f5a', siteB: '#ffb703', siteC: '#ffd166' }
};

function insideRect(x, z, r) { return x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]; }

export function isOpen(map, x, z) {
  for (const r of map.openRects) if (insideRect(x, z, r)) return true;
  return false;
}

// Merge solid 2 m cells into rectangles (greedy). Deterministic and cheap.
export function buildMapGeometry(map) {
  const B = map.bounds, S = 2;
  const nx = Math.round((B.x2 - B.x1) / S), nz = Math.round((B.z2 - B.z1) / S);
  const solid = new Uint8Array(nx * nz);
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const x = B.x1 + (ix + 0.5) * S, z = B.z1 + (iz + 0.5) * S;
    solid[iz * nx + ix] = isOpen(map, x, z) ? 0 : 1;
  }
  const buildings = [];
  const used = new Uint8Array(nx * nz);
  const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) ^ 0x5bf03635; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const idx = iz * nx + ix;
      if (!solid[idx] || used[idx]) continue;
      let w = 1;
      while (ix + w < nx && solid[iz * nx + ix + w] && !used[iz * nx + ix + w]) w++;
      let d = 1;
      outer: while (iz + d < nz) {
        for (let k = 0; k < w; k++) { const j = (iz + d) * nx + ix + k; if (!solid[j] || used[j]) break outer; }
        d++;
      }
      for (let b = 0; b < d; b++) for (let a = 0; a < w; a++) used[(iz + b) * nx + ix + a] = 1;
      const x1 = B.x1 + ix * S, z1 = B.z1 + iz * S;
      const r = hash(ix, iz);
      // Tall facade near the outside, lower market blocks inside.
      const edge = Math.min(ix, nx - 1 - ix, iz, nz - 1 - iz) / Math.max(1, nx / 2);
      const h = 5.5 + (1 - Math.min(1, edge * 3.2)) * 4.5 + r * 3.2;
      buildings.push({ x1, z1, x2: x1 + w * S, z2: z1 + d * S, w: w * S, d: d * S, h: Math.round(h * 10) / 10, tone: r });
    }
  }
  // Collision solids: buildings, props, outer wall.
  const solids = [];
  for (const b of buildings) solids.push({ x1: b.x1, z1: b.z1, x2: b.x2, z2: b.z2, y1: 0, y2: b.h, kind: 'building' });
  for (const p of map.props) solids.push({ x1: p.x - p.w / 2, z1: p.z - p.d / 2, x2: p.x + p.w / 2, z2: p.z + p.d / 2, y1: 0, y2: p.h, kind: 'prop' });
  const T = 1.4;
  solids.push({ x1: B.x1 - T, z1: B.z1 - T, x2: B.x1, z2: B.z2 + T, y1: 0, y2: 14, kind: 'wall', hidden: true });
  solids.push({ x1: B.x2, z1: B.z1 - T, x2: B.x2 + T, z2: B.z2 + T, y1: 0, y2: 14, kind: 'wall', hidden: true });
  solids.push({ x1: B.x1 - T, z1: B.z1 - T, x2: B.x2 + T, z2: B.z1, y1: 0, y2: 14, kind: 'wall', hidden: true });
  solids.push({ x1: B.x1 - T, z1: B.z2, x2: B.x2 + T, z2: B.z2 + T, y1: 0, y2: 14, kind: 'wall', hidden: true });
  const barriers = {
    attack: solidRunsAtZ(map, map.barrierAttackZ ?? (map.spawns.attack.z + 7)),
    defense: solidRunsAtZ(map, map.barrierDefenseZ ?? (map.spawns.defense.z - 5))
  };
  return { buildings, solids, barriers, nx, nz, S };
}

function solidRunsAtZ(map, z) {
  const B = map.bounds, runs = [];
  let start = null;
  for (let x = B.x1; x <= B.x2; x += 0.5) {
    const open = isOpen(map, x + 0.25, z) || isOpen(map, x - 0.25, z);
    if (open && start === null) start = x - 0.25;
    if (!open && start !== null) { runs.push({ x1: start, x2: x - 0.25, z }); start = null; }
  }
  if (start !== null) runs.push({ x1: start, x2: B.x2, z });
  return runs.filter(r => r.x2 - r.x1 >= 1.2);
}

export function nearestCallout(map, x, z) {
  let best = 'Mid', bd = Infinity;
  for (const [name, cx, cz] of map.callouts) {
    const d = (cx - x) ** 2 + (cz - z) ** 2;
    if (d < bd) { bd = d; best = name; }
  }
  return best;
}

export function siteAt(map, x, z) {
  for (const s of map.sites) {
    if ((x - s.x) ** 2 + (z - s.z) ** 2 <= s.radius * s.radius) return s;
  }
  return null;
}

export function inBounds(map, x, z, margin = 0.4) {
  const B = map.bounds;
  return x > B.x1 + margin && x < B.x2 - margin && z > B.z1 + margin && z < B.z2 - margin;
}

export const OBJ_NAMES = ['A Main', 'Mid', 'B Main', 'A Site', 'B Site', 'Mid', 'A Link', 'B Link', 'CT Hall'];
