// ?benchmark=low/medium/high synthetic benchmark mode + F3 debug overlay.
const BENCH_PRESETS = {
  low: { durationSec: 12, targetFps: 30, preset: 'low', renderScale: 0.6, tickRateHz: 64 },
  medium: { durationSec: 15, targetFps: 60, preset: 'medium', renderScale: 0.85, tickRateHz: 96 },
  high: { durationSec: 15, targetFps: 144, preset: 'high', renderScale: 1.0, tickRateHz: 128 },
};

export function getBenchmarkPreset(name) {
  return BENCH_PRESETS[String(name || '').toLowerCase()] || null;
}

export class LowBenchmark {
  constructor(level = 'low', onUpdate = () => {}) {
    this.preset = getBenchmarkPreset(level) || BENCH_PRESETS.low;
    this.level = level;
    this.onUpdate = onUpdate;
    this.active = false;
    this.startedAt = 0;
    this.frames = [];
    this.lastNow = 0;
    this.raf = 0;
    this.stage = null;
  }

  mount() {
    if (this.stage || typeof document === 'undefined') return;
    const el = document.createElement('div');
    el.id = 'benchmark-overlay';
    el.style.cssText = 'position:fixed;inset:0;z-index:9000;display:flex;flex-direction:column;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 35%, #1c2434 0%, #090d14 75%);color:#e2e8f0;font-family:ui-monospace,monospace;text-align:center;padding:20px';
    el.innerHTML = `
      <div style="font-size:12px;letter-spacing:.22em;color:#ff4655;font-weight:700">LOW-END BENCHMARK · ${this.level.toUpperCase()}</div>
      <div id="bench-num" style="font-size:72px;font-weight:900;line-height:1.05;margin:18px 0 6px">0</div>
      <div style="font-size:12px;color:#94a3b8;letter-spacing:.12em">FPS · TARGET ${this.preset.targetFps}</div>
      <div id="bench-bars" style="display:flex;gap:6px;height:90px;align-items:flex-end;margin:26px 0 18px;width:min(520px,86vw)"></div>
      <div id="bench-metrics" style="font-size:12px;color:#94a3b8;line-height:1.8"></div>
      <div id="bench-result" style="margin-top:18px;font-size:12px;color:#facc15;letter-spacing:.08em"></div>
      <button id="bench-close" style="margin-top:22px;background:#1f2937;color:#e2e8f0;border:1px solid #374151;border-radius:8px;padding:10px 20px;font-weight:700;cursor:pointer">CLOSE BENCHMARK</button>
    `;
    for (let i = 0; i < 24; i++) {
      const bar = document.createElement('div');
      bar.style.cssText = 'flex:1;background:linear-gradient(180deg,#ff4655,#7f1d1d);border-radius:2px;height:2px;transition:height .1s';
      el.querySelector('#bench-bars').appendChild(bar);
    }
    el.querySelector('#bench-close').addEventListener('click', () => this.stop());
    document.body.appendChild(el);
    this.stage = el;
  }

  start() {
    this.mount();
    this.active = true;
    this.startedAt = performance.now();
    this.lastNow = this.startedAt;
    this.frames = [];
    const tick = (now) => {
      if (!this.active) return;
      this.raf = requestAnimationFrame(tick);
      const dt = now - this.lastNow;
      this.lastNow = now;
      if (dt > 0 && dt < 1000) this.frames.push(dt);
      const elapsed = (now - this.startedAt) / 1000;
      const recent = this.frames.slice(-30);
      const avg = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : 16.6;
      const fps = avg > 0 ? 1000 / avg : 0;
      const sorted = [...recent].sort((a, b) => a - b);
      const p95 = sorted.length ? sorted[Math.floor(sorted.length * 0.95)] : 16.6;
      const numEl = this.stage?.querySelector('#bench-num');
      if (numEl) numEl.textContent = String(Math.round(fps));
      const bars = this.stage?.querySelectorAll('#bench-bars div') || [];
      for (let i = 0; i < bars.length; i++) {
        const sample = this.frames[Math.max(0, this.frames.length - bars.length + i)];
        const h = sample ? Math.max(2, Math.min(90, (1000 / sample) * (90 / 144))) : 2;
        bars[i].style.height = `${h}px`;
      }
      const metrics = this.stage?.querySelector('#bench-metrics');
      if (metrics) metrics.innerHTML = `AVG FPS: <b style="color:#f8fafc">${fps.toFixed(1)}</b> · P95 FRAME: <b style="color:#f8fafc">${p95.toFixed(1)} ms</b><br/>TICK: ${this.preset.tickRateHz} Hz · RENDER SCALE: ${this.preset.renderScale.toFixed(2)} · ELAPSED: ${elapsed.toFixed(1)}s / ${this.preset.durationSec}s`;
      try { this.onUpdate({ fps, p95, elapsed, frames: this.frames.length }); } catch { /* ignore */ }
      if (elapsed >= this.preset.durationSec) {
        const resultEl = this.stage?.querySelector('#bench-result');
        if (resultEl) {
          const pass = fps >= this.preset.targetFps * 0.85;
          resultEl.textContent = pass
            ? `PASS · THIS DEVICE CAN RUN ${this.level.toUpperCase()} PRESET`
            : `BELOW TARGET · RECOMMEND LOWER PRESET (GOT ${fps.toFixed(1)} FPS)`;
          resultEl.style.color = pass ? '#34d399' : '#fb7185';
        }
        this.finish();
      }
    };
    this.raf = requestAnimationFrame(tick);
  }

  finish() {
    this.active = false;
    cancelAnimationFrame(this.raf);
  }

  stop() {
    this.finish();
    try { this.stage?.remove(); } catch { /* ignore */ }
    this.stage = null;
  }
}

export function createDebugOverlay() {
  let el = null;
  let visible = false;
  let lastText = '';
  function ensure() {
    if (el || typeof document === 'undefined') return el;
    el = document.createElement('div');
    el.id = 'debug-overlay';
    el.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:9500;background:rgba(6,10,16,0.88);border:1px solid #334155;border-radius:8px;padding:10px 12px;font:11px/1.55 ui-monospace,monospace;color:#93c5fd;white-space:pre;pointer-events:none';
    document.body.appendChild(el);
    return el;
  }
  return {
    toggle() {
      visible = !visible;
      const node = ensure();
      if (node) node.style.display = visible ? 'block' : 'none';
      return visible;
    },
    setVisible(v) {
      visible = Boolean(v);
      const node = ensure();
      if (node) node.style.display = visible ? 'block' : 'none';
    },
    get visible() { return visible; },
    update(data) {
      if (!visible) return;
      const node = ensure();
      if (!node) return;
      const text = [
        `VALOR//CLONE DEBUG [F3]`,
        `fps: ${data.fps?.toFixed?.(1) ?? '-'}  p95: ${data.p95Ms?.toFixed?.(1) ?? '-'} ms`,
        `tick: ${data.tickRateHz ?? '-'} Hz  renderScale: ${(data.renderScale ?? 1).toFixed?.(2) ?? '-'}`,
        `hardware: ${data.profileId ?? '-'} (${data.gpu ?? 'unknown'})`,
        `sync: ${data.syncState ?? '-'}  pending: ${data.pending ?? 0}`,
        `pos: ${data.pos ?? '-'}  entities: ${data.entities ?? '-'}`,
      ].join('\n');
      if (text !== lastText) { node.textContent = text; lastText = text; }
    },
  };
}
