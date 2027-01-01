import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildMapGeometry, isOpen, nearestCallout, siteAt, inBounds, MINIMAP_COLORS } from '../data/maps.js';

const PEN_LIMIT = { Low: 0.12, Medium: 0.32, High: 0.6 };

function makeTexture(kind) {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  let seed = 1337;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  if (kind === 'ground') {
    g.fillStyle = '#c9c9c9'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 2600; i++) { const v = 170 + Math.floor(rnd() * 70); g.fillStyle = `rgba(${v},${v},${v},0.22)`; g.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 3, 2 + rnd() * 3); }
    g.strokeStyle = 'rgba(70,70,70,0.55)'; g.lineWidth = 3;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * S / 4, 0); g.lineTo(i * S / 4, S); g.stroke(); g.beginPath(); g.moveTo(0, i * S / 4); g.lineTo(S, i * S / 4); g.stroke(); }
  } else if (kind === 'wall') {
    g.fillStyle = '#e9e9e9'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 900; i++) { const v = 195 + Math.floor(rnd() * 58); g.fillStyle = `rgba(${v},${v},${v},0.28)`; g.beginPath(); g.arc(rnd() * S, rnd() * S, 1 + rnd() * 5, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(120,120,120,0.22)'; g.lineWidth = 2;
    for (let y = 0; y < S; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); }
    for (let i = 0; i < 20; i++) { g.fillStyle = 'rgba(90,90,90,0.10)'; g.fillRect(rnd() * S, rnd() * S, 2, 20 + rnd() * 60); }
  } else if (kind === 'roof') {
    g.fillStyle = '#dedede'; g.fillRect(0, 0, S, S);
    g.strokeStyle = 'rgba(80,80,80,0.4)'; g.lineWidth = 3;
    for (let y = 0; y < S; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); for (let x = (y / 24 % 2) * 24; x < S; x += 48) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 24); g.stroke(); } }
  } else if (kind === 'crate') {
    g.fillStyle = '#e2e2e2'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(${120 + i * 8},${120 + i * 8},${120 + i * 8},0.25)`; g.fillRect(0, i * 43, S, 3); }
    g.strokeStyle = 'rgba(70,70,70,0.5)'; g.lineWidth = 8; g.strokeRect(4, 4, S - 8, S - 8);
    g.beginPath(); g.moveTo(8, 8); g.lineTo(S - 8, S - 8); g.stroke();
  } else if (kind === 'metal') {
    g.fillStyle = '#d5d5d5'; g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 16) for (let x = (y / 16 % 2) * 12; x < S; x += 24) { g.fillStyle = 'rgba(60,60,60,0.35)'; g.beginPath(); g.arc(x, y + 8, 4, 0, 7); g.fill(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function tiledBox(w, h, d, tile = 4) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (nx > 0.5) uv.setXY(i, z / tile, y / tile);
    else if (ny > 0.5) uv.setXY(i, x / tile, z / tile);
    else uv.setXY(i, x / tile, y / tile);
  }
  return geo;
}

function paintGeo(geo, color) {
  const c = new THREE.Color(color), arr = new Float32Array(geo.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) { arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function rayAabb(ox, oy, oz, dx, dy, dz, b) {
  let tmin = 0, tmax = Infinity, axis = 0, sign = 0;
  for (let a = 0; a < 3; a++) {
    const o = a === 0 ? ox : a === 1 ? oy : oz;
    const d = a === 0 ? dx : a === 1 ? dy : dz;
    const lo = a === 0 ? b.x1 : a === 1 ? b.y1 : b.z1;
    const hi = a === 0 ? b.x2 : a === 1 ? b.y2 : b.z2;
    if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return null; continue; }
    let t1 = (lo - o) / d, t2 = (hi - o) / d;
    if (t1 > t2) { const s = t1; t1 = t2; t2 = s; }
    if (t1 > tmin) { tmin = t1; axis = a; sign = d > 0 ? -1 : 1; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  return { tmin, tmax, axis, sign };
}

export class World {
  constructor(mapId, map) {
    this.id = mapId; this.map = map;
    const g = buildMapGeometry(map);
    this.geom = g; this.buildings = g.buildings; this.solids = g.solids;
    this.barrierRuns = g.barriers; this.barrierActive = false;
    this.barrierBoxes = [];
    for (const team of ['attack', 'defense']) for (const r of g.barriers[team]) this.barrierBoxes.push({ x1: r.x1, z1: r.z - 0.35, x2: r.x2, z2: r.z + 0.35, y1: 0, y2: 4.2, kind: 'barrier', team });
    this.smokes = []; this.dynamic = []; // dynamic solid boxes (e.g. Sage-like walls) if needed
    this.group = new THREE.Group(); this.group.name = 'world';
    this.rings = []; this.barrierMeshes = []; this.time = 0;
    this._buildNav();
  }

  // ---------------------------------------------------------------- collision
  solidsNow(includeBarriers = true) {
    if (!includeBarriers || !this.barrierActive) return this.solids;
    return this.solids.concat(this.barrierBoxes);
  }

  /** Nearest static/dynamic hit for a ray. Returns { hit, t, ... } with penetration data. */
  raycast(ox, oy, oz, dx, dy, dz, maxDist, opts = {}) {
    let best = null;
    const solids = opts.ignoreBarriers ? this.solids : this.solidsNow();
    for (let i = 0; i < solids.length; i++) {
      const b = solids[i];
      if (opts.ignoreHidden && b.hidden) continue;
      const r = rayAabb(ox, oy, oz, dx, dy, dz, b);
      if (!r || r.tmin > maxDist || r.tmax < 0) continue;
      let t = r.tmin;
      if (t < 0) t = 0;
      if (opts.skipInside && t === 0) continue;
      if (!best || t < best.t) {
        const axis = r.axis, nx = axis === 0 ? r.sign : 0, ny = axis === 1 ? r.sign : 0, nz = axis === 2 ? r.sign : 0;
        best = { hit: true, t, kind: b.kind, solid: b, nx, ny, nz, thickness: Math.max(0, r.tmax - Math.max(0, r.tmin)) };
      }
    }
    // ground plane y = 0
    if (dy < -1e-6 && oy > -0.01) {
      const t = -oy / dy;
      if (t >= 0 && t <= maxDist && (!best || t < best.t)) {
        const hx = ox + dx * t, hz = oz + dz * t;
        if (inBounds(this.map, hx, hz, -1.6)) best = { hit: true, t, kind: 'ground', solid: null, nx: 0, ny: 1, nz: 0, thickness: 0 };
      }
    }
    return best || { hit: false, t: maxDist, kind: null, solid: null };
  }

  /** Line of sight between two points. Smoke spheres occlude vision. */
  losClear(ax, ay, az, bx, by, bz, smokes = null) {
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1e-5) return true;
    dx /= dist; dy /= dist; dz /= dist;
    const h = this.raycast(ax, ay, az, dx, dy, dz, dist, { skipInside: false });
    if (h.hit && h.t < dist - 0.08) return false;
    const list = smokes ?? this.smokes;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (s.dead) continue;
      if (s.yTop !== undefined && Math.min(ay, by) > s.yTop) continue;
      // closest point on segment to smoke centre (s.wall = solid smoke, s.hollow = cyber cage shell)
      const cx = s.x - ax, cz = s.z - az; const tt = Math.max(0, Math.min(dist, cx * dx + cz * dz));
      const px = ax + dx * tt - s.x, pz = az + dz * tt - s.z;
      const rr = s.r * (s.visionFactor ?? 1);
      if (px * px + pz * pz < rr * rr) return false;
    }
    return true;
  }

  wallHit(ax, ay, az, bx, by, bz) {
    let dx = bx - ax, dy = by - ay, dz = bz - az; const dist = Math.hypot(dx, dy, dz);
    if (dist < 1e-5) return 0;
    const h = this.raycast(ax, ay, az, dx / dist, dy / dist, dz / dist, dist, { ignoreBarriers: true });
    return h.hit ? Math.min(h.t, dist) : dist;
  }

  // ---------------------------------------------------------------- nav grid
  _buildNav() {
    const B = this.map.bounds, W = Math.round(B.x2 - B.x1), D = Math.round(B.z2 - B.z1);
    this.nav = { nx: W, nz: D, x1: B.x1 + 1, z1: B.z1 + 1, cell: 1, blocked: new Uint8Array(W * D) };
    for (let iz = 0; iz < D; iz++) for (let ix = 0; ix < W; ix++) {
      const x = this.nav.x1 + ix + 0.5, z = this.nav.z1 + iz + 0.5;
      let blocked = !inBounds(this.map, x, z, 0.9);
      if (!blocked) {
        for (const s of this.solids) {
          if (s.hidden) continue;
          if (x + 0.36 > s.x1 && x - 0.36 < s.x2 && z + 0.36 > s.z1 && z - 0.36 < s.z2 && s.y2 > 0.35) { blocked = true; break; }
        }
      }
      this.nav.blocked[iz * W + ix] = blocked ? 1 : 0;
    }
  }
  cellOf(x, z) { return { ix: Math.floor(x - this.nav.x1), iz: Math.floor(z - this.nav.z1) }; }
  walkableAt(x, z) {
    const { ix, iz } = this.cellOf(x, z);
    if (ix < 0 || iz < 0 || ix >= this.nav.nx || iz >= this.nav.nz) return false;
    return !this.nav.blocked[iz * this.nav.nx + ix];
  }
  nearestWalkable(x, z) {
    let c = this.cellOf(x, z);
    if (c.ix < 0 || c.iz < 0 || c.ix >= this.nav.nx || c.iz >= this.nav.nz) return null;
    if (!this.nav.blocked[c.iz * this.nav.nx + c.ix]) return c;
    for (let r = 1; r < 8; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
      const ix = c.ix + dx, iz = c.iz + dz;
      if (ix < 0 || iz < 0 || ix >= this.nav.nx || iz >= this.nav.nz) continue;
      if (!this.nav.blocked[iz * this.nav.nx + ix]) return { ix, iz };
    }
    return null;
  }
  canWalkLine(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 0.3));
    for (let i = 0; i <= n; i++) { const t = i / n; if (!this.walkableAt(ax + (bx - ax) * t, az + (bz - az) * t)) return false; }
    return true;
  }
  findPath(sx, sz, gx, gz) {
    const nav = this.nav; const s = this.nearestWalkable(sx, sz), g = this.nearestWalkable(gx, gz);
    if (!s || !g) return [];
    const N = nav.nx, goal = g.iz * N + g.ix, start = s.iz * N + s.ix;
    if (start === goal) return [{ x: gx, z: gz }];
    const open = [{ i: start, f: 0 }]; const gScore = new Float32Array(N * nav.nz).fill(Infinity); const came = new Int32Array(N * nav.nz).fill(-1); const closed = new Uint8Array(N * nav.nz);
    gScore[start] = 0;
    const hfn = (i) => { const dx = Math.abs((i % N) - g.ix), dz = Math.abs(((i / N) | 0) - g.iz); return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz); };
    let iter = 0;
    while (open.length && iter++ < 12000) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (open[k].f < open[bi].f) bi = k;
      const cur = open.splice(bi, 1)[0];
      if (cur.i === goal) break;
      if (closed[cur.i]) continue; closed[cur.i] = 1;
      const cx = cur.i % N, cz = (cur.i / N) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = cx + dx, nz = cz + dz; if (nx < 0 || nz < 0 || nx >= N || nz >= nav.nz) continue;
        const ni = nz * N + nx; if (nav.blocked[ni] || closed[ni]) continue;
        if (dx && dz && (nav.blocked[cz * N + nx] || nav.blocked[nz * N + cx])) continue;
        const step = dx && dz ? 1.4142 : 1;
        const ng = gScore[cur.i] + step;
        if (ng < gScore[ni]) { gScore[ni] = ng; came[ni] = cur.i; open.push({ i: ni, f: ng + hfn(ni) }); }
      }
    }
    const cells = []; let c = goal;
    if (gScore[goal] === Infinity) return [];
    while (c !== -1) { cells.push(c); c = came[c]; }
    cells.reverse();
    const pts = cells.map(i => ({ x: nav.x1 + (i % N) + 0.5, z: nav.z1 + ((i / N) | 0) + 0.5 }));
    // string-pull smoothing
    const out = []; let anchor = 0;
    while (anchor < pts.length - 1) {
      let far = anchor + 1;
      for (let k = pts.length - 1; k > anchor; k--) if (this.canWalkLine(pts[anchor].x, pts[anchor].z, pts[k].x, pts[k].z)) { far = k; break; }
      out.push(pts[far]); anchor = far;
    }
    return out;
  }

  siteAt(x, z) { return siteAt(this.map, x, z); }
  calloutAt(x, z) { return nearestCallout(this.map, x, z); }

  // ---------------------------------------------------------------- rendering
  buildVisuals(scene, quality = { shadows: true, shadowSize: 2048 }) {
    const map = this.map, th = map.theme, B = map.bounds;
    const texGround = makeTexture('ground'), texWall = makeTexture('wall'), texRoof = makeTexture('roof'), texCrate = makeTexture('crate');
    // ground
    const gw = B.x2 - B.x1 + 8, gd = B.z2 - B.z1 + 8;
    texGround.repeat.set(gw / 7.2, gd / 7.2);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(gw, gd), new THREE.MeshStandardMaterial({ map: texGround, color: th.ground, roughness: 0.93, metalness: 0.02 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set((B.x1 + B.x2) / 2, 0, (B.z1 + B.z2) / 2); ground.receiveShadow = true; ground.name = 'ground';
    this.group.add(ground);

    // buildings merged
    const wallGeos = [], roofGeos = [], trimGeos = [];
    const cWall = new THREE.Color(th.wall), cWall2 = new THREE.Color(th.wall2), cRoof = new THREE.Color(th.roof);
    for (const b of this.buildings) {
      const cx = (b.x1 + b.x2) / 2, cz = (b.z1 + b.z2) / 2;
      const col = cWall.clone().lerp(cWall2, b.tone * 0.65);
      const g = paintGeo(tiledBox(b.w, b.h, b.d, 4.2), col); g.translate(cx, b.h / 2, cz); wallGeos.push(g);
      const tr = paintGeo(tiledBox(b.w + 0.18, 0.85, b.d + 0.18, 3), cWall2.clone().multiplyScalar(0.82)); tr.translate(cx, 0.425, cz); trimGeos.push(tr);
      const rg = paintGeo(tiledBox(b.w + 0.3, 0.32, b.d + 0.3, 2.6), cRoof.clone().offsetHSL(0, 0, (b.tone - 0.5) * 0.08)); rg.translate(cx, b.h + 0.16, cz); roofGeos.push(rg);
    }
    const mkMerged = (geos, mapTex, rough) => {
      if (!geos.length) return null;
      const merged = mergeGeometries(geos, false); geos.forEach(g => g.dispose());
      const m = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ map: mapTex, vertexColors: true, roughness: rough, metalness: 0.04 }));
      m.castShadow = true; m.receiveShadow = true; this.group.add(m); return m;
    };
    this.wallMesh = mkMerged(wallGeos, texWall, 0.84);
    this.trimMesh = mkMerged(trimGeos, texWall, 0.9);
    this.roofMesh = mkMerged(roofGeos, texRoof, 0.8);

    // props
    const propGeos = [], propTrimGeos = [];
    const cCrate = new THREE.Color(th.crate), cMetal = new THREE.Color(th.metal);
    for (const p of map.props) {
      const crate = p.h < 1.65;
      const baseCol = crate ? cCrate.clone().offsetHSL(0, 0, ((p.x * 7 + p.z * 3) % 5) * 0.012) : cMetal.clone();
      const g = paintGeo(tiledBox(p.w, p.h, p.d, 1.7), baseCol); g.translate(p.x, p.h / 2, p.z); propGeos.push(g);
      const band = paintGeo(tiledBox(p.w + 0.08, 0.16, p.d + 0.08, 1.4), baseCol.clone().multiplyScalar(0.62)); band.translate(p.x, p.h - 0.11, p.z); propTrimGeos.push(band);
    }
    this.propMesh = mkMerged(propGeos, texCrate, 0.82);
    this.propTrimMesh = mkMerged(propTrimGeos, texCrate, 0.7);
    if (this.propTrimMesh) this.propTrimMesh.material.metalness = 0.35;

    // Site rings + billboard letters
    for (const s of map.sites) {
      const ringMat = new THREE.MeshBasicMaterial({ color: s.color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(new THREE.RingGeometry(s.radius - 0.14, s.radius, 72), ringMat);
      ring.rotation.x = -Math.PI / 2; ring.position.set(s.x, 0.035, s.z); this.group.add(ring); this.rings.push(ring);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(s.radius - 0.1, 64), new THREE.MeshBasicMaterial({ color: s.color, transparent: true, opacity: 0.06, depthWrite: false }));
      disc.rotation.x = -Math.PI / 2; disc.position.set(s.x, 0.025, s.z); this.group.add(disc);
      const cv = document.createElement('canvas'); cv.width = cv.height = 128; const ctx = cv.getContext('2d');
      ctx.fillStyle = 'rgba(10,14,22,0.72)'; ctx.beginPath(); ctx.arc(64, 64, 58, 0, 7); ctx.fill();
      ctx.strokeStyle = s.color; ctx.lineWidth = 8; ctx.stroke(); ctx.fillStyle = '#fff'; ctx.font = '900 78px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(s.id, 64, 68);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false })); sp.position.set(s.x, 4.6, s.z); sp.scale.set(2.4, 2.4, 1); this.group.add(sp);
    }
    // Barriers
    for (const b of this.barrierBoxes) {
      const w = b.x2 - b.x1, h = b.y2;
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(b.team === 'attack' ? '#ff5f5a' : '#39d9d0') } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
        fragmentShader: `varying vec2 vUv; uniform float uTime; uniform vec3 uColor;
          void main(){ float line=step(0.94,fract(vUv.x*7.0+uTime*0.15))*0.7+step(0.9,fract(vUv.y*3.0-uTime*0.4))*0.5;
            float glow=pow(1.0-vUv.y,2.0)*0.85+0.16+line*0.5; float a=clamp(glow*0.75,0.0,0.92);
            gl_FragColor=vec4(uColor*(0.7+glow),a); }`
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set((b.x1 + b.x2) / 2, h / 2, (b.z1 + b.z2) / 2); m.visible = false; this.group.add(m);
      this.barrierMeshes.push({ mesh: m, team: b.team, mat });
    }
    scene.add(this.group);

    // sky dome
    const skyGeo = new THREE.SphereGeometry(260, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(th.skyTop) }, horizon: { value: new THREE.Color(th.skyHorizon) }, sunDir: { value: new THREE.Vector3(-0.45, 0.55, -0.4).normalize() }, sunCol: { value: new THREE.Color(th.sun) } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `varying vec3 vDir; uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunCol;
        void main(){ float h=clamp(vDir.y*1.25+0.12,0.0,1.0); vec3 c=mix(horizon,top,pow(h,0.72));
          float s=max(dot(normalize(vDir),sunDir),0.0); c+=sunCol*pow(s,220.0)*1.6+sunCol*pow(s,10.0)*0.16;
          gl_FragColor=vec4(c,1.0); }`
    });
    this.sky = new THREE.Mesh(skyGeo, skyMat); this.sky.position.set(0, 0, 0); scene.add(this.sky);
    scene.background = new THREE.Color(th.skyHorizon);
    scene.fog = new THREE.Fog(th.fog, 42, 150);

    // lights
    const hemi = new THREE.HemisphereLight(th.hemiSky, th.hemiGround, 1.05); scene.add(hemi);
    const sun = new THREE.DirectionalLight(th.sun, 2.5); sun.position.set(-38, 62, -28); sun.castShadow = !!quality.shadows;
    sun.shadow.mapSize.set(quality.shadowSize || 2048, quality.shadowSize || 2048);
    const sc = sun.shadow.camera; sc.left = -62; sc.right = 62; sc.top = 62; sc.bottom = -62; sc.near = 1; sc.far = 180; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
    scene.add(sun); sun.target.position.set(0, 0, 0); scene.add(sun.target);
    this.sun = sun; this.hemi = hemi;
    for (const s of map.sites) { const pl = new THREE.PointLight(s.color, 18, 22, 2); pl.position.set(s.x, 5.5, s.z); scene.add(pl); }
    const ct = new THREE.PointLight(th.accent2, 14, 26, 2); ct.position.set(0, 6, 30); scene.add(ct);
    return { sun, hemi, sky: this.sky };
  }

  setBarriers(active) {
    this.barrierActive = active;
    for (const b of this.barrierMeshes) b.mesh.visible = active;
  }

  update(dt) {
    this.time += dt;
    for (let i = 0; i < this.rings.length; i++) this.rings[i].material.opacity = 0.42 + 0.18 * Math.sin(this.time * 2.2 + i);
    for (const b of this.barrierMeshes) b.mat.uniforms.uTime.value = this.time;
    // smoke spheres handled by effects; keep world.smokes synced
  }

  setShadowQuality(level, sizeOverride = 0) {
    if (!this.sun) return;
    this.sun.castShadow = level > 0;
    const size = sizeOverride || (level >= 3 ? 2048 : level === 2 ? 1536 : level === 1 ? 1024 : 512);
    if (this.sun.shadow.mapSize.x !== size) { this.sun.shadow.mapSize.set(size, size); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
  }
}

export { PEN_LIMIT };
