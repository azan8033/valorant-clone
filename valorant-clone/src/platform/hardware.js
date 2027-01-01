// Hardware auto-detection + adaptive tick rate (64/96/128 Hz) and rolling p95 frame-time governor.
import hardwareData from '../data/hardware_profiles.json' with { type: 'json' };

const { profiles, governor, tickRateSteps } = hardwareData;

let cachedDetection = null;

function getGpuInfo() {
  if (typeof document === 'undefined') return { renderer: '', vendor: '' };
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return { renderer: '', vendor: '' };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : String(gl.getParameter(gl.RENDERER) || '');
    const vendor = ext ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) || '') : String(gl.getParameter(gl.VENDOR) || '');
    try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* ignore */ }
    return { renderer, vendor };
  } catch {
    return { renderer: '', vendor: '' };
  }
}

export function detectHardware(overridePreset = null) {
  if (cachedDetection && !overridePreset) return cachedDetection;
  const gpu = getGpuInfo();
  const gpuText = `${gpu.vendor} ${gpu.renderer}`.toLowerCase();
  const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 4) : 4;
  const memoryGb = typeof navigator !== 'undefined' && navigator.deviceMemory ? navigator.deviceMemory : 8;

  let matched = null;
  for (const prof of profiles) {
    if (prof.gpuMatch?.some((needle) => gpuText.includes(needle))) {
      matched = prof;
      break;
    }
  }
  if (!matched) {
    if (cores <= 2 || memoryGb <= 2) matched = profiles[0];
    else if (cores <= 4 && (!gpuText || /intel|llvmpipe|swiftshader/.test(gpuText))) matched = profiles[1];
    else if (cores <= 6) matched = profiles[2];
    else matched = profiles[3];
  }

  if (overridePreset) {
    const map = { potato: 'potato', low: 'low', medium: 'medium', high: 'high', ultra: 'high' };
    const id = map[overridePreset] || overridePreset;
    const forced = profiles.find((p) => p.id === id);
    if (forced) matched = { ...forced, forcedByUrl: true };
  }

  const result = {
    profile: matched,
    gpu: { renderer: gpu.renderer || 'Unknown', vendor: gpu.vendor || 'Unknown' },
    cores,
    memoryGb,
    tickRateHz: matched.tickRateHz,
    detectedAt: Date.now(),
  };
  if (!overridePreset) cachedDetection = result;
  return result;
}

export function getGovernorConfig() {
  return { ...governor, tickRateSteps: [...tickRateSteps] };
}

// Adaptive governor: keeps a rolling window of frame times, computes p95, applies hysteresis.
export class AdaptiveGovernor {
  constructor({ initialProfile = null, onChange = () => {} } = {}) {
    const p = initialProfile || detectHardware().profile;
    this.profile = p;
    this.onChange = onChange;
    this.window = [];
    this.windowSize = governor.sampleWindow || 45;
    this.renderScale = p.renderScale ?? 0.85;
    this.minScale = governor.minRenderScale ?? 0.5;
    this.maxScale = Math.min(governor.maxRenderScale ?? 1.0, p.renderScale ?? 1.0);
    this.tickRateHz = p.tickRateHz ?? 96;
    this.lastChangeAt = 0;
    this.fallbackActive = false;
    this.p95Ms = 16.6;
    this.avgFps = 60;
  }

  _computeP95() {
    if (this.window.length === 0) return 16.6;
    const sorted = [...this.window].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    return sorted[idx];
  }

  sample(dtMs, now = performance.now()) {
    if (!Number.isFinite(dtMs) || dtMs <= 0 || dtMs > 1000) return null;
    this.window.push(dtMs);
    if (this.window.length > this.windowSize) this.window.shift();
    if (this.window.length < Math.min(20, this.windowSize)) return null;

    const p95 = this._computeP95();
    const avg = this.window.reduce((a, b) => a + b, 0) / this.window.length;
    this.p95Ms = p95;
    this.avgFps = avg > 0 ? Math.min(240, 1000 / avg) : 60;
    const changed = [];

    if (now - this.lastChangeAt < (governor.hysteresisMs || 3000)) return null;

    // Degrade render scale if p95 frame time exceeds threshold
    if (p95 > (governor.degradeP95Ms || 22) && this.renderScale > this.minScale) {
      this.renderScale = Math.max(this.minScale, +(this.renderScale - (governor.scaleStep || 0.08)).toFixed(2));
      this.lastChangeAt = now;
      changed.push('renderScale');
    } else if (p95 > (governor.degradeP95Ms || 22)) {
      // Scale already at minimum: step tick rate down
      const idx = tickRateSteps.indexOf(this.tickRateHz);
      if (idx > 0) {
        this.tickRateHz = tickRateSteps[idx - 1];
        this.lastChangeAt = now;
        changed.push('tickRateHz');
      }
      if (this.avgFps < (governor.fallbackNoticeFps || 30) && !this.fallbackActive) {
        this.fallbackActive = true;
        changed.push('fallbackNotice');
      }
    } else if (p95 < (governor.upgradeP95Ms || 11.5) && this.window.length >= this.windowSize) {
      if (this.renderScale < this.maxScale) {
        this.renderScale = Math.min(this.maxScale, +(this.renderScale + (governor.scaleStep || 0.08) / 2).toFixed(2));
        this.lastChangeAt = now;
        changed.push('renderScale');
      } else {
        const idx = tickRateSteps.indexOf(this.tickRateHz);
        if (idx >= 0 && idx < tickRateSteps.length - 1) {
          this.tickRateHz = tickRateSteps[idx + 1];
          this.lastChangeAt = now;
          changed.push('tickRateHz');
        }
      }
      if (this.fallbackActive && this.avgFps >= 35) {
        this.fallbackActive = false;
        changed.push('fallbackNotice');
      }
    }

    if (changed.length > 0) {
      try { this.onChange({ changed, renderScale: this.renderScale, tickRateHz: this.tickRateHz, p95Ms: p95, avgFps: this.avgFps, fallbackActive: this.fallbackActive }); } catch { /* ignore */ }
    }
    return { changed, renderScale: this.renderScale, tickRateHz: this.tickRateHz, p95Ms: p95, avgFps: this.avgFps, fallbackActive: this.fallbackActive };
  }

  downgradeTickRate() {
    const idx = tickRateSteps.indexOf(this.tickRateHz);
    if (idx > 0) {
      this.tickRateHz = tickRateSteps[idx - 1];
      this.lastChangeAt = performance.now();
      return this.tickRateHz;
    }
    return this.tickRateHz;
  }
}

export function getHardwareCatalog() {
  return { profiles, governor, tickRateSteps };
}
