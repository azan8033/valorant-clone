import * as THREE from 'three';

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion();

function radialTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  gr.addColorStop(0, inner); gr.addColorStop(0.45, inner.replace(/[\d.]+\)$/, '0.55)')); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function smokeTexture(seed = 1) {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 6, 64, 64, 64);
  gr.addColorStop(0, 'rgba(235,240,245,0.95)'); gr.addColorStop(0.5, 'rgba(190,200,210,0.55)'); gr.addColorStop(1, 'rgba(150,160,170,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  let s = seed * 7919 + 13; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(255,255,255,${0.04 + rnd() * 0.08})`; g.beginPath(); g.arc(30 + rnd() * 68, 30 + rnd() * 68, 10 + rnd() * 28, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Effects {
  constructor(scene, world) {
    this.scene = scene; this.world = world; this.time = 0; this.shakeAmt = 0;
    this.glowTex = radialTexture();
    this.softTex = radialTexture('rgba(255,255,255,0.85)', 'rgba(255,255,255,0)');
    this.smokeTex = [1, 2, 3].map(smokeTexture);
    this.tracers = []; this.sparks = []; this.shells = []; this.decals = []; this.items = []; this.pickupObjs = [];
    this._initPools();
    this._initSpike();
    this._initOrbs();
  }

  _initPools() {
    const tracerGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 32; i++) {
      const m = new THREE.Mesh(tracerGeo, new THREE.MeshBasicMaterial({ color: 0xffe6a8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false; m.frustumCulled = false; this.scene.add(m);
      this.tracers.push({ mesh: m, life: 0, maxLife: 0 });
    }
    for (let i = 0; i < 48; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffd28a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      s.visible = false; this.scene.add(s); this.sparks.push({ sprite: s, life: 0, maxLife: 0, vx: 0, vy: 0, vz: 0 });
    }
    const shellGeo = new THREE.BoxGeometry(0.022, 0.022, 0.055);
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(shellGeo, new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 0.8, roughness: 0.35 }));
      m.visible = false; this.scene.add(m); this.shells.push({ mesh: m, life: 0, vx: 0, vy: 0, vz: 0, spin: 0 });
    }
    const decalGeo = new THREE.CircleGeometry(0.055, 10);
    for (let i = 0; i < 48; i++) {
      const m = new THREE.Mesh(decalGeo, new THREE.MeshBasicMaterial({ color: 0x121212, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.visible = false; this.scene.add(m); this.decals.push({ mesh: m, life: 0 });
    }
  }

  _initSpike() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.26, 0.46, 8), new THREE.MeshStandardMaterial({ color: 0x222831, metalness: 0.7, roughness: 0.35 }));
    body.position.y = 0.23; g.add(body);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.2, 8), new THREE.MeshStandardMaterial({ color: 0x3b4450, metalness: 0.8, roughness: 0.3 })); top.position.y = 0.56; g.add(top);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.25, 10), new THREE.MeshBasicMaterial({ color: 0x35d7ff })); core.position.y = 0.72; g.add(core);
    const casing = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 12, 1, true, 0, Math.PI * 1.5), new THREE.MeshStandardMaterial({ color: 0x59646f, metalness: 0.75, roughness: 0.3, side: THREE.DoubleSide }));
    casing.position.y = 0.05; g.add(casing);
    const light = new THREE.PointLight(0x35d7ff, 10, 12, 2); light.position.y = 0.9; g.add(light);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.66, 40), new THREE.MeshBasicMaterial({ color: 0x35d7ff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; g.add(ring);
    g.visible = false; this.scene.add(g);
    this.spike = { group: g, core, casing, light, ring, planted: false, dropped: false, red: false, beep: 0 };
  }

  _initOrbs() {
    this.orbs = [];
    const geo = new THREE.IcosahedronGeometry(0.28, 1);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.95 }));
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffb347, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(1.8, 1.8, 1); m.add(halo); m.visible = false; this.scene.add(m); this.orbs.push(m);
    }
  }

  setOrbs(points) {
    this.orbPoints = points;
    for (let i = 0; i < this.orbs.length; i++) {
      const m = this.orbs[i]; if (i < points.length) { m.visible = points[i].active !== false; m.position.set(points[i].x, 1.05, points[i].z); } else m.visible = false;
    }
  }

  // ------------------------------------------------------------ pooled one-shots
  tracer(ax, ay, az, bx, by, bz, color = 0xffe6a8, life = 0.075) {
    const t = this.tracers.find(x => x.life <= 0) || this.tracers[0];
    _v1.set(ax, ay, az); _v2.set(bx, by, bz); const len = _v1.distanceTo(_v2);
    if (len < 0.05) return;
    t.mesh.position.copy(_v1).add(_v2).multiplyScalar(0.5);
    t.mesh.scale.set(0.022, 0.022, len);
    t.mesh.lookAt(_v2); t.mesh.material.color.setHex(color); t.mesh.material.opacity = 0.95; t.mesh.visible = true;
    t.life = t.maxLife = life;
  }

  impact(x, y, z, nx = 0, ny = 1, nz = 0, color = 0xffd28a, count = 1) {
    for (let i = 0; i < count; i++) {
      const s = this.sparks.find(p => p.life <= 0) || this.sparks[0];
      s.sprite.position.set(x, y, z); s.sprite.material.color.setHex(color); s.sprite.material.opacity = 1; s.sprite.visible = true;
      s.sprite.scale.setScalar(0.28 + Math.random() * 0.2);
      s.vx = nx * 1.5 + (Math.random() - 0.5) * 2.2; s.vy = ny * 1.5 + Math.random() * 1.8; s.vz = nz * 1.5 + (Math.random() - 0.5) * 2.2;
      s.life = s.maxLife = 0.22 + Math.random() * 0.15;
    }
    // bullet hole decal slightly off the surface
    const d = this.decals.find(p => p.life <= 0) || this.decals[0];
    if (this.decals.length) {
      d.mesh.position.set(x + nx * 0.015, y + ny * 0.015, z + nz * 0.015);
      _v1.set(x + nx, y + ny, z + nz); d.mesh.lookAt(_v1); d.mesh.visible = true; d.mesh.material.opacity = 0.85; d.life = 14;
    }
  }

  muzzle(x, y, z, color = 0xffd28a, scale = 0.5) {
    const s = this.sparks.find(p => p.life <= 0) || this.sparks[0];
    s.sprite.position.set(x, y, z); s.sprite.material.color.setHex(color); s.sprite.material.opacity = 1; s.sprite.visible = true; s.sprite.scale.setScalar(scale);
    s.vx = s.vy = s.vz = 0; s.life = s.maxLife = 0.055;
  }

  shell(x, y, z, vx, vz) {
    const s = this.shells.find(p => p.life <= 0) || this.shells[0];
    s.mesh.position.set(x, y, z); s.mesh.visible = true; s.vx = vx + (Math.random() - 0.5) * 1.6; s.vy = 1.6 + Math.random(); s.vz = vz + (Math.random() - 0.5) * 1.6; s.life = 1.4; s.spin = 8 + Math.random() * 8;
  }

  burst(x, y, z, color = 0x66e0ff, scale = 3, life = 0.35) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.set(x, y, z); s.scale.setScalar(scale * 0.4); this.scene.add(s);
    this.items.push({ kind: 'burst', obj: s, life, maxLife: life, scale });
  }

  shake(amount) { this.shakeAmt = Math.min(1.2, this.shakeAmt + amount); }

  // ------------------------------------------------------------ persistent ability visuals
  addSmoke({ x, z, r = 3.4, duration = 12, color = '#d7dde3', kind = 'smoke', visionFactor = 1, height = 4.2 }) {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.86, depthWrite: false });
    const core = new THREE.Mesh(new THREE.SphereGeometry(r * 0.82, 16, 10), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false }));
    core.position.y = height * 0.55; core.scale.y = height / (r * 1.5); g.add(core);
    const puffs = [];
    for (let i = 0; i < 10; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex[i % 3], color, transparent: true, opacity: 0.82, depthWrite: false }));
      const a = i / 10 * Math.PI * 2, rr = r * (0.35 + (i % 3) * 0.14);
      sp.position.set(Math.cos(a) * rr, 0.8 + (i % 4) * 0.75, Math.sin(a) * rr); sp.scale.setScalar(r * 1.25); g.add(sp); puffs.push(sp);
    }
    this.scene.add(g);
    const smoke = { kind, x, z, r, visionFactor, y: 2, yTop: height, birth: this.time, duration, dead: false, group: g, puffs, core, radius: r };
    this.world.smokes.push(smoke);
    this.items.push({ kind: 'smoke', obj: g, life: duration, maxLife: duration, smoke, puffs, core, r });
    return smoke;
  }

  addMolotov({ x, z, r = 4, duration = 5, damage = 12, team = 'attack', owner = null }) {
    const g = new THREE.Group(); g.position.set(x, 0.05, z);
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.25, r, 40), new THREE.MeshBasicMaterial({ color: 0xff7b2e, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; g.add(ring);
    const puffs = [];
    for (let i = 0; i < 9; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: i % 2 ? 0xff8c2a : 0xffd166, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
      const a = i / 9 * 6.283, rr = r * (0.2 + Math.random() * 0.7); sp.position.set(Math.cos(a) * rr, 0.4 + Math.random() * 0.8, Math.sin(a) * rr); sp.scale.setScalar(1.3 + Math.random()); g.add(sp); puffs.push(sp);
    }
    const light = new THREE.PointLight(0xff8c2a, 22, r * 4, 2); light.position.y = 1.2; g.add(light);
    this.scene.add(g);
    const zone = { kind: 'molotov', x, z, r, t: 0, duration, damage, team, owner, tick: 0, group: g };
    this.items.push({ kind: 'molotov', obj: g, life: duration, maxLife: duration, puffs, zone });
    return zone;
  }

  addOrbital({ x, z, r = 6, delay = 1.4, pulses = 5, team = 'defense', owner = null }) {
    const g = new THREE.Group(); g.position.set(x, 0.06, z);
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.22, r, 56), new THREE.MeshBasicMaterial({ color: 0xff5a3c, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; g.add(ring);
    const inner = new THREE.Mesh(new THREE.CircleGeometry(r - 0.25, 48), new THREE.MeshBasicMaterial({ color: 0xff3b2f, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
    inner.rotation.x = -Math.PI / 2; g.add(inner);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xffc36b, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.9, 22, 10, 1, true), beamMat); beam.position.y = 11; g.add(beam);
    const beam2 = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.5, 22, 10, 1, true), new THREE.MeshBasicMaterial({ color: 0xff5a3c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); beam2.position.y = 11; g.add(beam2);
    this.scene.add(g);
    const zone = { kind: 'orbital', x, z, r, t: 0, delay, pulses, pulseInterval: 0.55, team, owner, group: g, beams: [beam, beam2], pulsesDone: 0, pulseTimer: 0, hit: new Set() };
    this.items.push({ kind: 'orbital', obj: g, life: delay + pulses * 0.55 + 0.8, maxLife: delay + pulses * 0.55 + 0.8, zone });
    return zone;
  }

  addWave({ x, z, r = 12, duration = 0.9, color = 0x9a7bff }) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.9, 56), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.12, z); this.scene.add(m);
    this.items.push({ kind: 'wave', obj: m, life: duration, maxLife: duration, r });
  }

  addFlash(pos, radius = 18) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.set(pos.x, pos.y, pos.z); s.scale.setScalar(3); this.scene.add(s);
    this.items.push({ kind: 'flash', obj: s, life: 0.35, maxLife: 0.35, radius });
  }

  addRecon({ x, z, r = 14, duration = 2.5 }) {
    const m = new THREE.Mesh(new THREE.RingGeometry(r - 0.18, r, 64), new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.15, z); this.scene.add(m);
    this.items.push({ kind: 'wave', obj: m, life: duration, maxLife: duration, r, grow: false });
  }

  addTrapwire({ x, z, radius = 2.2, team = 'defense', owner = null }) {
    const g = new THREE.Group(); g.position.set(x, 0.12, z);
    const m = new THREE.Mesh(new THREE.RingGeometry(radius - 0.08, radius, 32), new THREE.MeshBasicMaterial({ color: 0x63e6ff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; g.add(m);
    const t = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.04, 6, 32, Math.PI), new THREE.MeshBasicMaterial({ color: 0x63e6ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })); t.position.y = 0.45; g.add(t);
    this.scene.add(g);
    const zone = { kind: 'trapwire', x, z, r: radius, team, owner, triggered: false, slowUntil: 0, group: g };
    this.items.push({ kind: 'trapwire', obj: g, life: 60, maxLife: 60, zone });
    return zone;
  }

  addStim({ x, z, r = 6.5, duration = 8 }) {
    const g = new THREE.Group(); g.position.set(x, 0.08, z);
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.12, r, 48), new THREE.MeshBasicMaterial({ color: 0x8dff9e, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); ring.rotation.x = -Math.PI / 2; g.add(ring);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.35, 2.2, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0x8dff9e, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false })); beam.position.y = 1.1; g.add(beam);
    this.scene.add(g);
    this.items.push({ kind: 'stim', obj: g, life: duration, maxLife: duration, zone: { kind: 'stim', x, z, r, duration, t: 0 } });
  }

  addProjectile(id, color = 0xffd166, scale = 0.22) {
    let p = this.projectiles?.get(id);
    if (!p) { if (!this.projectiles) this.projectiles = new Map(); p = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 8), new THREE.MeshBasicMaterial({ color })); this.scene.add(p); this.projectiles.set(id, p); }
    p.scale.setScalar(scale); p.material.color.setHex(color); p.visible = true; return p;
  }
  moveProjectile(id, x, y, z) { const p = this.projectiles?.get(id); if (p) p.position.set(x, y, z); }
  removeProjectile(id) { const p = this.projectiles?.get(id); if (p) { this.scene.remove(p); p.geometry.dispose(); p.material.dispose(); this.projectiles.delete(id); } }

  // ------------------------------------------------------------ per-frame update
  update(dt) {
    this.time += dt;
    for (const t of this.tracers) if (t.life > 0) { t.life -= dt; t.mesh.material.opacity = Math.max(0, t.life / t.maxLife) * 0.95; if (t.life <= 0) t.mesh.visible = false; }
    for (const s of this.sparks) if (s.life > 0) {
      s.life -= dt; s.vy -= 9 * dt; s.sprite.position.x += s.vx * dt; s.sprite.position.y += s.vy * dt; s.sprite.position.z += s.vz * dt;
      s.sprite.material.opacity = Math.max(0, s.life / s.maxLife); if (s.life <= 0) s.sprite.visible = false;
    }
    for (const s of this.shells) if (s.life > 0) {
      s.life -= dt; s.vy -= 12 * dt; s.mesh.position.x += s.vx * dt; s.mesh.position.y += s.vy * dt; s.mesh.position.z += s.vz * dt; s.mesh.rotation.x += s.spin * dt; s.mesh.rotation.z += s.spin * 0.6 * dt;
      if (s.mesh.position.y < 0.03) { s.mesh.position.y = 0.03; s.vy *= -0.35; s.vx *= 0.5; s.vz *= 0.5; }
      if (s.life <= 0) s.mesh.visible = false;
    }
    for (const d of this.decals) if (d.life > 0) { d.life -= dt; d.mesh.material.opacity = Math.min(0.85, d.life / 2) * 0.85; if (d.life <= 0) d.mesh.visible = false; }
    // items
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i]; it.life -= dt;
      if (it.kind === 'smoke') {
        const k = Math.min(1, (it.maxLife - it.life) / 0.3) * Math.min(1, it.life / 0.6);
        it.puffs.forEach((p, idx) => { p.material.opacity = 0.8 * k; p.position.y += Math.sin(this.time * 1.3 + idx) * dt * 0.12; p.material.rotation += dt * 0.16 * (idx % 2 ? 1 : -1); });
        it.core.material.opacity = 0.5 * k; it.smoke.dead = it.life <= 0; it.smoke.r = it.r * Math.max(0.25, k);
      } else if (it.kind === 'molotov') {
        it.puffs.forEach((p, idx) => { p.material.opacity = 0.55 + 0.3 * Math.sin(this.time * 9 + idx); p.scale.setScalar(1.1 + 0.35 * Math.sin(this.time * 7 + idx * 2)); });
      } else if (it.kind === 'orbital') {
        const z = it.zone; z.t += dt; z.pulseTimer += dt;
        const active = z.t >= z.delay && z.pulsesDone < z.pulses;
        const pulseOn = active && ((z.t - z.delay) % z.pulseInterval) < 0.22;
        z.beams[0].material.opacity = pulseOn ? 0.85 : (z.t < z.delay ? 0.12 : 0.05);
        z.beams[1].material.opacity = pulseOn ? 0.45 : 0.0;
        z.group.children[0].scale.setScalar(1 + 0.03 * Math.sin(this.time * 8));
        if (active && (z.t - z.delay) >= z.pulsesDone * z.pulseInterval) { z.pulsesDone++; if (it.onPulse) it.onPulse(z); }
      } else if (it.kind === 'wave') {
        const k = 1 - it.life / it.maxLife; it.obj.scale.setScalar(it.grow === false ? 1 : 0.15 + k * (it.r / 0.65)); it.obj.material.opacity = 0.85 * (1 - k);
      } else if (it.kind === 'burst') {
        const k = 1 - it.life / it.maxLife; it.obj.scale.setScalar(it.scale * (0.4 + k)); it.obj.material.opacity = 0.95 * (1 - k);
      } else if (it.kind === 'flash') {
        const k = 1 - it.life / it.maxLife; it.obj.scale.setScalar(3 + k * 10); it.obj.material.opacity = 1 - k;
      } else if (it.kind === 'stim') {
        it.obj.children[0].rotation.z += dt * 0.5; it.obj.children[1].material.opacity = 0.35 + 0.25 * Math.sin(this.time * 5);
      }
      if (it.life <= 0) {
        if (it.kind === 'smoke') { const idx = this.world.smokes.indexOf(it.smoke); if (idx >= 0) this.world.smokes.splice(idx, 1); }
        this.scene.remove(it.obj);
        it.obj.traverse(o => { if (o.geometry && o.geometry !== undefined) o.geometry.dispose?.(); if (o.material) { if (o.material.map && o.material.map !== this.glowTex && !this.smokeTex.includes(o.material.map)) o.material.map.dispose?.(); o.material.dispose?.(); } });
        this.items.splice(i, 1);
      }
    }
    // spike animation
    const sp = this.spike;
    if (sp.group.visible) {
      const t = sp.red ? 0.55 : 0.35; const pulse = 0.65 + 0.35 * Math.sin(this.time * (sp.beep > 0 ? 14 : 4));
      sp.core.material.color.setHex(sp.red ? 0xff4a45 : 0x35d7ff); sp.light.color.setHex(sp.red ? 0xff4a45 : 0x35d7ff); sp.light.intensity = 8 + pulse * 8;
      sp.ring.material.color.setHex(sp.red ? 0xff4a45 : 0x35d7ff); sp.ring.material.opacity = 0.35 + pulse * 0.5; sp.ring.scale.setScalar(1 + 0.18 * Math.sin(this.time * (sp.beep > 0 ? 9 : 3)));
      sp.casing.position.y = sp.casingY ?? 0.05;
    }
    if (this.orbs) for (let i = 0; i < this.orbs.length; i++) { const o = this.orbs[i]; if (o.visible) { o.rotation.y += dt * 1.7; o.position.y = 1.05 + Math.sin(this.time * 2 + i) * 0.12; } }
    for (const o of this.pickupObjs) o.children[0].rotation.y += dt * 1.5;
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2.6);
  }

  addPickup(x, z, color = 0xffc36b, weaponId = null) {
    const g = new THREE.Group(); g.position.set(x, 0.12, z);
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.2), new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(color).multiplyScalar(0.45), emissiveIntensity: 1.2, roughness: 0.35, metalness: 0.5 })); m.position.y = 0.32; g.add(m);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 28), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; g.add(ring);
    this.scene.add(g); this.pickupObjs.push(g); return g;
  }
  removePickup(obj) {
    if (!obj) return; const i = this.pickupObjs.indexOf(obj); if (i >= 0) this.pickupObjs.splice(i, 1);
    this.scene.remove(obj); obj.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
  }

  clearRoundEffects() {
    for (const it of this.items) {
      this.scene.remove(it.obj);
      it.obj.traverse?.(o => { o.geometry?.dispose?.(); if (o.material) { if (o.material.map && o.material.map !== this.glowTex && !this.smokeTex.includes(o.material.map)) o.material.map.dispose?.(); o.material.dispose?.(); } });
    }
    this.items.length = 0; this.world.smokes.length = 0;
    if (this.projectiles) { for (const [id, p] of this.projectiles) { this.scene.remove(p); p.geometry.dispose(); p.material.dispose(); } this.projectiles.clear(); }
    for (const s of this.sparks) { s.life = 0; s.sprite.visible = false; }
    for (const t of this.tracers) { t.life = 0; t.mesh.visible = false; }
    this.setSpike({ x: 0, z: 0, visible: false });
  }

  setSpike({ x, z, visible, planted = false, red = false, casingY = 0.05, beep = 0 }) {
    const sp = this.spike; sp.group.visible = visible; if (!visible) return;
    sp.group.position.set(x, 0, z); sp.planted = planted; sp.red = red; sp.beep = beep; sp.casingY = casingY;
  }
}

// ---------------------------------------------------------------- third-person actor view
export class ActorView {
  constructor(scene, actor) {
    this.scene = scene; this.actor = actor; this.healthShown = -1; this.flash = 0; this.walkPhase = 0; this.deadT = 0;
    const agentColor = actor.agentColor || '#ff5f6d', teamColor = actor.team === 'attack' ? '#ff6b5e' : '#3fd8d0';
    const dark = new THREE.MeshStandardMaterial({ color: 0x1c222c, roughness: 0.75, metalness: 0.25 });
    const cloth = new THREE.MeshStandardMaterial({ color: 0x2b3442, roughness: 0.85 });
    const accent = new THREE.MeshStandardMaterial({ color: teamColor, roughness: 0.55, metalness: 0.15, emissive: new THREE.Color(teamColor).multiplyScalar(0.12) });
    const agentMat = new THREE.MeshStandardMaterial({ color: agentColor, roughness: 0.6, metalness: 0.1 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xd9a986, roughness: 0.85 });
    const g = this.group = new THREE.Group();
    const mk = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
    this.legL = mk(0.2, 0.82, 0.24, cloth, -0.15, 0.43, 0); this.legR = mk(0.2, 0.82, 0.24, cloth, 0.15, 0.43, 0);
    this.torso = mk(0.58, 0.62, 0.32, cloth, 0, 1.12, 0);
    mk(0.62, 0.2, 0.36, accent, 0, 1.0, 0); // belt / team stripe
    mk(0.3, 0.18, 0.06, agentMat, 0, 1.25, -0.19); // chest emblem (front is -Z)
    this.head = mk(0.28, 0.3, 0.28, skin, 0, 1.58, 0);
    mk(0.3, 0.12, 0.1, dark, 0, 1.62, -0.13); // visor
    mk(0.32, 0.14, 0.32, agentMat, 0, 1.74, 0.02); // hair / cap
    this.armL = mk(0.16, 0.56, 0.18, cloth, -0.39, 1.15, 0); this.armR = mk(0.16, 0.56, 0.18, cloth, 0.39, 1.15, 0);
    this.weapon = new THREE.Group(); this.weapon.position.set(0.3, 1.22, -0.34);
    const wb = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.13, 0.78), new THREE.MeshStandardMaterial({ color: 0x333a45, roughness: 0.45, metalness: 0.6 })); wb.position.z = -0.22; this.weapon.add(wb);
    const wm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.1), accent); wm.position.set(0, -0.13, 0.02); this.weapon.add(wm);
    g.add(this.weapon);
    // health bar sprite
    const cv = document.createElement('canvas'); cv.width = 192; cv.height = 40; this.hpCanvas = cv; this.hpTex = new THREE.CanvasTexture(cv);
    this.hpSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.hpTex, transparent: true, depthWrite: false, depthTest: true })); this.hpSprite.position.set(0, 2.12, 0); this.hpSprite.scale.set(1.5, 0.31, 1); g.add(this.hpSprite);
    g.position.set(actor.x, actor.y, actor.z); g.rotation.y = actor.yaw;
    scene.add(g);
  }

  update(dt, visible = true) {
    const a = this.actor, g = this.group;
    g.visible = visible;
    if (!visible) return;
    g.position.set(a.x, a.y, a.z);
    if (!a.alive) {
      this.deadT += dt; g.rotation.x = -Math.min(Math.PI / 2 * 0.92, this.deadT * 4.2); g.rotation.z = Math.min(0.25, this.deadT * 0.7); g.position.y = a.y + Math.min(0.16, this.deadT * 0.5);
      this.hpSprite.visible = false; return;
    }
    this.deadT = 0; g.rotation.x = 0; g.rotation.z = 0; this.hpSprite.visible = true;
    g.rotation.y = a.yaw;
    const speed = Math.hypot(a.vx, a.vz);
    this.walkPhase += dt * speed * 2.3;
    const sw = a.alive ? Math.sin(this.walkPhase) * Math.min(0.6, speed * 0.12) : 0;
    this.legL.rotation.x = sw; this.legR.rotation.x = -sw; this.armL.rotation.x = -sw * 0.7;
    this.torso.rotation.x = a.crouching ? 0.28 : (a.spikeProgress > 0 || a.defuseProgress > 0 ? 0.5 : 0.04);
    g.position.y = a.y + (a.crouching ? -0.22 : 0) + Math.abs(Math.sin(this.walkPhase * 2)) * 0.025 * Math.min(1, speed / 4);
    const weaponBob = Math.sin(this.walkPhase * 2) * 0.015 * Math.min(1, speed / 4);
    this.weapon.position.set(0.3, 1.22 + weaponBob - (a.crouching ? 0.2 : 0), -0.34);
    this.weapon.rotation.x = a.aimPitch ? -a.aimPitch * 0.6 : 0;
    if (a.alive && Math.floor(a.health) !== this.healthShown) { this.healthShown = Math.floor(a.health); this._drawBar(); }
    if (this.flash > 0) { this.flash -= dt; }
  }

  _drawBar() {
    const a = this.actor, c = this.hpCanvas, ctx = c.getContext('2d'); ctx.clearRect(0, 0, 192, 40);
    ctx.fillStyle = 'rgba(8,12,18,0.72)'; ctx.fillRect(18, 20, 156, 9);
    ctx.fillStyle = a.isPlayer ? '#41d3c6' : (a.team === 'attack' ? '#ff6b5e' : '#3fd8d0'); ctx.fillRect(19, 21, 154 * Math.max(0, a.health / 100), 7);
    ctx.font = '700 17px Arial'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff'; ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 4;
    ctx.fillText(a.name + (a.isPlayer ? ' (YOU)' : ''), 96, 15); ctx.shadowBlur = 0;
    this.hpTex.needsUpdate = true;
  }

  dispose() { this.scene.remove(this.group); this.group.traverse(o => { o.geometry?.dispose?.(); if (o.material) { o.material.map?.dispose?.(); o.material.dispose?.(); } }); }
}
