// Main-menu backdrop: procedural Three.js sunset scene (no network requests, no donor GLB,
// ships inside the 25 MB budget). The huge donor ascent.glb is intentionally excluded.
import * as THREE from 'three';

export class MenuBackdrop {
  constructor(canvas, onState) {
    this.canvas = canvas; this.onState = onState || (() => {}); this.running = false; this.disposed = false; this.ready = false; this.failed = false; this.raf = 0; this.lastDraw = 0;
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(Math.min(1, window.devicePixelRatio || 1) * 0.75);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.05;
      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color('#0b1017');
      this.scene.fog = new THREE.Fog('#1b1326', 40, 150);
      this.camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.5, 400);
      this.hemi = new THREE.HemisphereLight('#ffd0a6', '#1a2032', 1.5); this.scene.add(this.hemi);
      this.sunLight = new THREE.DirectionalLight('#ffb072', 2.6); this.sunLight.position.set(-30, 26, -40); this.scene.add(this.sunLight);

      // Sky dome with a procedural sunset gradient shader.
      const skyGeo = new THREE.SphereGeometry(260, 24, 16);
      const skyMat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uTop: { value: new THREE.Color('#0a1224') },
          uMid: { value: new THREE.Color('#7a2f4d') },
          uHorizon: { value: new THREE.Color('#ff8a4c') },
        },
        vertexShader: 'varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `
          uniform vec3 uTop, uMid, uHorizon; varying vec3 vPos;
          void main(){
            float h = normalize(vPos).y;
            vec3 c = mix(uHorizon, uMid, smoothstep(-0.02, 0.28, h));
            c = mix(c, uTop, smoothstep(0.22, 0.72, h));
            gl_FragColor = vec4(c, 1.0);
          }`,
      });
      this.sky = new THREE.Mesh(skyGeo, skyMat); this.scene.add(this.sky);

      // Low sun disc near the horizon.
      const sunMat = new THREE.MeshBasicMaterial({ color: '#ffd29a', transparent: true, opacity: 0.92, fog: false });
      this.sunDisc = new THREE.Mesh(new THREE.CircleGeometry(14, 32), sunMat);
      this.sunDisc.position.set(-38, 16, -120); this.sunDisc.lookAt(0, 12, 0); this.scene.add(this.sunDisc);

      // Distant silhouette skyline built from merged-free box blocks with deterministic layout.
      const city = new THREE.Group();
      const blockMat = new THREE.MeshStandardMaterial({ color: '#141a28', roughness: 0.92, metalness: 0.1 });
      const windowMat = new THREE.MeshBasicMaterial({ color: '#ffb56b' });
      let seed = 1337;
      const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      for (let i = 0; i < 64; i++) {
        const w = 4 + rnd() * 10, h = 8 + rnd() * 34, d = 4 + rnd() * 8;
        const x = -95 + i * 3 + rnd() * 2, z = -55 - rnd() * 55;
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), blockMat);
        b.position.set(x, h / 2 - 2, z);
        city.add(b);
        if (rnd() > 0.55) {
          const strip = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.5, 0.6), windowMat);
          strip.position.set(x, 3 + rnd() * (h - 6), z + d / 2 + 0.06);
          city.add(strip);
        }
      }
      // Ground plane and reflection haze.
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(500, 300), new THREE.MeshStandardMaterial({ color: '#0d1320', roughness: 0.85, metalness: 0.25 }));
      ground.rotation.x = -Math.PI / 2; ground.position.set(0, -2, -40); city.add(ground);
      this.city = city; this.scene.add(city);

      // Floating dust motes for depth.
      const dustCount = 180;
      const dustPos = new Float32Array(dustCount * 3);
      for (let i = 0; i < dustCount; i++) {
        dustPos[i * 3] = (rnd() - 0.5) * 120;
        dustPos[i * 3 + 1] = rnd() * 40;
        dustPos[i * 3 + 2] = -20 - rnd() * 90;
      }
      const dustGeo = new THREE.BufferGeometry();
      dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
      this.dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: '#ffd9b0', size: 0.35, transparent: true, opacity: 0.55, depthWrite: false }));
      this.scene.add(this.dust);

      this.ready = true;
      this.resize();
      this._onResize = () => this.resize();
      window.addEventListener('resize', this._onResize);
      this.onState('ready');
      this._draw(performance.now());
    } catch (e) {
      this.failed = true;
      this.onState('failed');
    }
  }

  resize() {
    if (!this.renderer) return;
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  start() {
    if (this.running || this.disposed) return;
    this.running = true;
    const tick = (t) => {
      if (!this.running || this.disposed) return;
      this.raf = requestAnimationFrame(tick);
      if (t - this.lastDraw < 60) return;
      this._draw(t);
    };
    this.raf = requestAnimationFrame(tick);
  }

  _draw(t) {
    if (!this.renderer || this.disposed) return;
    this.lastDraw = t;
    const w = window.innerWidth, h = window.innerHeight;
    if (this._lw !== w || this._lh !== h) { this._lw = w; this._lh = h; this.resize(); }
    const orbit = Math.sin(t * 0.00006) * 0.25;
    const drift = Math.sin(t * 0.00009) * 0.6;
    this.camera.position.set(Math.sin(orbit) * 16, 9 + drift, 46);
    this.camera.lookAt(-8, 12 + drift * 0.4, -70);
    if (this.dust) this.dust.rotation.y = t * 0.00002;
    this.renderer.render(this.scene, this.camera);
  }

  _disposeObject(root) {
    root.traverse((o) => {
      o.geometry?.dispose?.();
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) m.dispose?.();
      }
    });
  }

  stop() { this.running = false; cancelAnimationFrame(this.raf); }

  dispose() {
    this.stop();
    this.disposed = true;
    window.removeEventListener('resize', this._onResize);
    try {
      if (this.scene) this._disposeObject(this.scene);
      this.renderer?.dispose?.();
      this.renderer?.forceContextLoss?.();
    } catch (e) { /* ignore */ }
  }
}
