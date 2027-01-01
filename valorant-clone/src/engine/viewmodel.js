import * as THREE from 'three';

const GUNMETAL = 0x252c36, DARK = 0x161b22, POLY = 0x2f3742, STEEL = 0x8a949f;

function mkMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.42, metalness: opts.metal ?? 0.72, emissive: new THREE.Color(opts.emissive ?? 0x000000), emissiveIntensity: opts.ei ?? 0, depthTest: false, depthWrite: false, fog: false });
}

function addBox(parent, w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.renderOrder = 999; parent.add(m); return m;
}

// Every model is built pointing down -Z with the grip at the origin.
function buildModel(id, tier, accent) {
  const g = new THREE.Group(); const a = accent || '#63b3ff';
  const body = mkMat(tier >= 2 ? 0x2c3440 : GUNMETAL), dark = mkMat(DARK, { rough: 0.6, metal: 0.4 }), poly = mkMat(POLY, { rough: 0.7, metal: 0.2 });
  const accentMat = mkMat(new THREE.Color(a).getHex(), { rough: 0.35, metal: 0.5, emissive: new THREE.Color(a).multiplyScalar(tier >= 2 ? 0.9 : 0.25).getHex(), ei: tier >= 2 ? 1.3 : 0.35 });
  const glow = mkMat(0xffffff, { rough: 0.3, metal: 0.1, emissive: new THREE.Color(a).getHex(), ei: tier >= 3 ? 2.2 : 0.9 });
  const steel = mkMat(STEEL, { rough: 0.28, metal: 0.9, emissive: 0x000000 });
  const wood = mkMat(0x6b4a33, { rough: 0.8, metal: 0.05 });
  if (id === 'knife') {
    addBox(g, 0.032, 0.045, 0.2, dark, 0, 0, 0.05); addBox(g, 0.04, 0.055, 0.05, accentMat, 0, 0, -0.055);
    const blade = addBox(g, 0.012, 0.05, 0.34, steel, 0, 0.008, -0.25); blade.geometry.translate(0, 0, 0); addBox(g, 0.014, 0.012, 0.2, glow, 0, 0.026, -0.22);
    return g;
  }
  if (id === 'katana') {
    addBox(g, 0.034, 0.04, 0.3, dark, 0, 0, 0.08); addBox(g, 0.05, 0.06, 0.035, accentMat, 0, 0, -0.08);
    addBox(g, 0.014, 0.055, 0.82, steel, 0, 0.015, -0.5); addBox(g, 0.017, 0.012, 0.7, glow, 0, 0.04, -0.48);
    return g;
  }
  const pistol = ['classic', 'shorty', 'frenzy', 'ghost', 'sheriff'].includes(id);
  if (pistol) {
    const long = id === 'ghost' || id === 'sheriff';
    addBox(g, 0.058, 0.075, long ? 0.38 : 0.28, body, 0, 0.035, -0.12);
    addBox(g, 0.05, 0.045, long ? 0.24 : 0.2, poly, 0, -0.005, -0.2);
    addBox(g, 0.052, 0.16, 0.11, dark, 0, -0.095, 0.01, 0.26, 0, 0);
    addBox(g, 0.062, 0.018, long ? 0.36 : 0.26, accentMat, 0, 0.077, -0.12);
    addBox(g, 0.02, 0.022, 0.05, steel, 0, 0.055, long ? -0.33 : -0.28);
    addBox(g, 0.03, 0.012, 0.14, glow, 0, 0.04, -0.12);
    if (id === 'sheriff') addBox(g, 0.07, 0.09, 0.22, steel, 0, 0.04, -0.24);
    return g;
  }
  // rifles / smgs / shotguns / snipers
  const sniper = id === 'operator' || id === 'marshal';
  const shotgun = id === 'judge' || id === 'bucky' || id === 'shorty';
  const smg = id === 'spectre' || id === 'stinger';
  const warden = id === 'warden';
  const length = sniper ? 0.72 : shotgun ? 0.5 : smg ? 0.34 : 0.5;
  addBox(g, 0.085, 0.11, length, body, 0, 0, -0.12);
  addBox(g, 0.072, 0.085, 0.24, poly, 0, -0.005, 0.06); // stock
  addBox(g, 0.078, 0.12, 0.06, dark, 0, -0.025, 0.2); // butt
  addBox(g, 0.086, 0.04, length * 0.72, accentMat, 0, 0.062, -0.16);
  const barrelLen = sniper ? 0.62 : shotgun ? 0.46 : smg ? 0.28 : 0.42;
  const br = new THREE.Mesh(new THREE.CylinderGeometry(snipingBr(id), snipingBr(id), barrelLen, 8), sniper ? steel : body);
  br.rotation.x = Math.PI / 2; br.position.set(0, 0.012, -0.14 - length / 2 - barrelLen / 2 + 0.05); br.renderOrder = 999; g.add(br);
  addBox(g, 0.045, 0.2, 0.1, dark, 0, -0.13, -0.04, -0.2, 0, 0); // magazine
  addBox(g, 0.05, 0.17, 0.075, dark, 0, -0.11, 0.06, 0.28, 0, 0); // grip
  addBox(g, 0.09, 0.085, 0.026, glow, 0, 0.002, -0.12 - length * 0.36); // emissive side strip
  if (sniper) {
    const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.34, 12), dark); sc.rotation.x = Math.PI / 2; sc.position.set(0, 0.115, -0.22); sc.renderOrder = 999; g.add(sc);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.01, 12), glow); lens.rotation.x = Math.PI / 2; lens.position.set(0, 0.115, -0.395); lens.renderOrder = 999; g.add(lens);
    addBox(g, 0.03, 0.04, 0.06, body, 0, 0.085, -0.1);
  } else {
    addBox(g, 0.028, 0.03, 0.2, dark, 0, 0.075, -0.18); // rail
    addBox(g, 0.05, 0.055, 0.05, accentMat, 0, 0.105, -0.26); // holo sight
    addBox(g, 0.032, 0.03, 0.008, glow, 0, 0.107, -0.288);
  }
  if (shotgun) addBox(g, 0.06, 0.06, 0.3, poly, 0, -0.02, -0.42);
  if (id === 'phantom') { const sup = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 0.34, 10), dark); sup.rotation.x = Math.PI / 2; sup.position.set(0, 0.012, -0.8); sup.renderOrder = 999; g.add(sup); addBox(g, 0.07, 0.07, 0.16, body, 0, 0.012, -0.6); }
  if (id === 'vandal') addBox(g, 0.05, 0.03, 0.24, dark, 0, 0.04, -0.62);
  if (warden) { addBox(g, 0.12, 0.13, 0.3, body, 0, -0.02, -0.3); addBox(g, 0.05, 0.06, 0.12, glow, 0, 0.07, -0.22); }
  if (smg) addBox(g, 0.06, 0.05, 0.16, poly, 0, -0.055, -0.46);
  if (tier >= 3) { addBox(g, 0.012, 0.012, length * 0.9, glow, 0.047, 0.03, -0.12); addBox(g, 0.012, 0.012, length * 0.9, glow, -0.047, 0.03, -0.12); }
  return g;
}

function snipingBr(id) { return id === 'operator' ? 0.03 : id === 'marshal' ? 0.024 : id === 'judge' ? 0.036 : id === 'spectre' || id === 'stinger' ? 0.02 : 0.019; }

export class Viewmodel {
  constructor(camera, scene) {
    this.camera = camera; this.scene = scene;
    this.root = new THREE.Group(); camera.add(this.root); scene.add(camera);
    this.models = {}; this.currentId = null; this.current = null;
    this.base = new THREE.Vector3(0.235, -0.245, -0.52);
    this.ads = new THREE.Vector3(0.0, -0.155, -0.4);
    this.kick = 0; this.kickRot = 0; this.swayX = 0; this.swayY = 0; this.bob = 0; this.adsT = 0; this.equipT = 0; this.equipDur = 0.35;
    this.reloadT = 0; this.reloadDur = 0; this.inspectT = 0; this.meleeT = 0; this.meleeHeavy = false; this.flashT = 0;
    this.accent = '#63b3ff'; this.tier = 1; this.buddy = null; this.meleeVariant = 'knife';
    // camera-attached fill light for the weapon rig
    this.fill = new THREE.PointLight(0xdfe8ff, 2.2, 4, 2); this.fill.position.set(0.2, 0.25, -0.15); camera.add(this.fill);
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeFlashTex(), color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false }));
    this.flash.renderOrder = 1000; this.flash.scale.setScalar(0.24); this.flash.position.set(0, 0.05, -0.95); this.root.add(this.flash);
    this.shell = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 0.05), new THREE.MeshBasicMaterial({ color: 0xd9a441, depthTest: false })); this.shell.renderOrder = 1000; this.shell.visible = false; this.root.add(this.shell);
  }

  configure({ accent, tier, buddy, meleeVariant }) {
    if (accent) this.accent = accent; if (tier) this.tier = tier; if (buddy !== undefined) this.buddy = buddy; if (meleeVariant) this.meleeVariant = meleeVariant;
  }

  setWeapon(id, { equip = true, equipDur = 0.35 } = {}) {
    const modelKey = id === 'knife' ? this.meleeVariant : id;
    this.currentId = id;
    this.current = this._model(modelKey, id === 'knife' || id === 'katana' ? 'knife' : id);
    for (const k in this.models) this.models[k].visible = false;
    if (this.current) { this.current.visible = true; }
    if (equip) { this.equipT = 0; this.equipDur = Math.max(0.1, equipDur); }
    this.reloadT = 0; this.inspectT = 0; this.meleeT = 0;
  }

  _model(key, baseId) {
    if (!this.models[key]) {
      const m = buildModel(baseId, this.tier, this.accent);
      // Gun buddy socket: small charm hanging from the left side of the gun.
      if (this.buddy && !baseId.startsWith('knife')) {
        const charm = new THREE.Group();
        const bm = new THREE.Mesh(new THREE.OctahedronGeometry(0.022), mkMat(0xffd166, { emissive: 0xffb300, ei: 1.2, metal: 0.8, rough: 0.2 })); charm.add(bm);
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 4), mkMat(0xd0d6dd, { metal: 0.9 })); cord.position.y = 0.035; charm.add(cord);
        charm.position.set(-0.058, -0.03, -0.1); charm.userData.buddy = true; charm.name = 'buddySocket'; m.add(charm);
      }
      this.models[key] = m; this.root.add(m);
    }
    return this.models[key];
  }

  refreshCosmetics() {
    for (const k in this.models) { this.root.remove(this.models[k]); this.models[k].traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); }
    this.models = {};
    if (this.currentId) { const id = this.currentId; this.currentId = null; this.setWeapon(id, { equip: false }); }
  }

  fire(strong = 0.16, heavy = false) { this.kick = Math.min(0.55, this.kick + (heavy ? strong * 1.9 : strong)); this.kickRot = Math.min(0.4, this.kickRot + strong * 0.8); this.flashT = 0.055; this.flash.material.rotation = Math.random() * 6.28; this.shell.visible = true; this.shellT = 0.35; this.shellV = 0; }
  reload(dur) { this.reloadT = dur; this.reloadDur = dur; this.inspectT = 0; }
  inspect(dur = 1.1) { this.inspectT = dur; if (this.currentId === 'knife') { this.meleeVariant = this.meleeVariant === 'katana' ? 'knife' : 'katana'; const old = this.current; this.current = null; this.current = this._model(this.meleeVariant, 'knife'); for (const k in this.models) this.models[k].visible = this.models[k] === this.current; this.current.visible = true; } }
  melee(heavy = false) { this.meleeT = heavy ? 0.5 : 0.3; this.meleeHeavy = heavy; this.meleeDur = this.meleeT; }
  addSway(dx, dy) { this.swayX = Math.max(-0.04, Math.min(0.04, this.swayX - dx * 0.0007)); this.swayY = Math.max(-0.03, Math.min(0.03, this.swayY - dy * 0.0007)); }

  update(dt, st) {
    // st: { adsT, speed, onGround, crouchT, hidden, reloading, scoped }
    this.adsT += ((st.adsT || 0) - this.adsT) * Math.min(1, dt * 14);
    const scoped = st.scoped && this.adsT > 0.72;
    this.root.visible = !st.hidden && !scoped;
    if (this.equipT < this.equipDur) this.equipT = Math.min(this.equipDur, this.equipT + dt);
    if (this.reloadT > 0) this.reloadT = Math.max(0, this.reloadT - dt);
    if (this.inspectT > 0) this.inspectT = Math.max(0, this.inspectT - dt);
    if (this.meleeT > 0) this.meleeT = Math.max(0, this.meleeT - dt);
    this.kick += (0 - this.kick) * Math.min(1, dt * 13); this.kickRot += (0 - this.kickRot) * Math.min(1, dt * 11);
    this.swayX += (0 - this.swayX) * Math.min(1, dt * 8); this.swayY += (0 - this.swayY) * Math.min(1, dt * 8);
    const speed = st.speed || 0; this.bob += dt * speed * 1.9;
    const bobAmt = Math.min(1, speed / 5) * (st.onGround ? 1 : 0.25) * (1 - this.adsT * 0.72);
    const pos = this.root.position;
    pos.lerpVectors(this.base, this.ads, this.adsT);
    pos.x += this.swayX + Math.sin(this.bob) * 0.008 * bobAmt;
    pos.y += this.swayY - Math.abs(Math.sin(this.bob * 2)) * 0.007 * bobAmt - (1 - this.equipT / this.equipDur) * 0.26 + this.kick * 0.14 - (st.crouchT || 0) * 0.02;
    pos.z += this.kick * 0.24;
    let rx = this.kickRot + this.swayY * 2, ry = this.swayX * 2.2, rz = -this.swayX * 1.2;
    if (this.reloadT > 0) { const k = 1 - this.reloadT / Math.max(0.01, this.reloadDur); const dip = Math.sin(Math.min(1, k) * Math.PI); pos.y -= dip * 0.2; rx -= dip * 0.55; rz += dip * 0.35; }
    if (this.inspectT > 0) { const k = 1 - this.inspectT / 1.1; const s = Math.sin(Math.min(1, Math.max(0, k)) * Math.PI); rz += s * 1.25; ry += s * 0.45; pos.y += s * 0.04; }
    if (this.meleeT > 0) { const k = 1 - this.meleeT / this.meleeDur; const s = Math.sin(k * Math.PI); pos.x -= s * 0.18; pos.z -= s * (this.meleeHeavy ? 0.25 : 0.16); rx -= s * 0.8; rz += s * 0.9; }
    this.root.rotation.set(rx, ry, rz);
    // muzzle flash
    if (this.flashT > 0) { this.flashT -= dt; this.flash.material.opacity = Math.max(0, this.flashT / 0.055); } else this.flash.material.opacity = 0;
    if (this.shell.visible) { this.shellT -= dt; this.shellV += dt; this.shell.position.set(-0.02 - this.shellV * 0.05, 0.03 + this.shellV * 0.04 - this.shellV * this.shellV * 0.06, -0.25 + this.shellV * 0.02); this.shell.rotation.x += dt * 14; if (this.shellT <= 0) this.shell.visible = false; }
  }
}

function makeFlashTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 1, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,240,1)'); gr.addColorStop(0.3, 'rgba(255,200,90,0.9)'); gr.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); g.fillStyle = 'rgba(255,240,190,0.95)';
  for (let i = 0; i < 5; i++) { g.save(); g.translate(32, 32); g.rotate(i * 1.256); g.beginPath(); g.moveTo(0, -3); g.lineTo(30, 0); g.lineTo(0, 3); g.closePath(); g.fill(); g.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
