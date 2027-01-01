// Global error boundary + browser capability checks (WebGL2 mandatory, WebGPU optional).
let boundaryMounted = false;
const errorLog = [];

export function checkBrowserCapabilities() {
  const hasWebGL2 = (() => {
    try {
      if (typeof document === 'undefined') return false;
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2');
      if (!gl) return false;
      try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* ignore */ }
      return true;
    } catch {
      return false;
    }
  })();

  return {
    webgl2: hasWebGL2,
    webgpu: typeof navigator !== 'undefined' && 'gpu' in navigator,
    pointerLock: typeof document !== 'undefined' && 'pointerLockElement' in document,
    gamepad: typeof navigator !== 'undefined' && 'getGamepads' in navigator,
    serviceWorker: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
    storageEstimate: typeof navigator !== 'undefined' && 'storage' in navigator && typeof navigator.storage.estimate === 'function',
    coarsePointer: typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches,
  };
}

function showFatalBanner(title, detail) {
  if (typeof document === 'undefined') return;
  let el = document.getElementById('fatal-boundary');
  if (!el) {
    el = document.createElement('div');
    el.id = 'fatal-boundary';
    el.setAttribute('role', 'alert');
    el.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(8,12,18,0.96);color:#e2e8f0;font-family:system-ui,sans-serif;padding:24px;text-align:center';
    document.body.appendChild(el);
  }
  el.innerHTML = '';
  const box = document.createElement('div');
  box.style.cssText = 'max-width:520px;background:#111927;border:1px solid #2d3b52;border-radius:14px;padding:28px 24px';
  const h = document.createElement('div');
  h.textContent = title;
  h.style.cssText = 'font-size:20px;font-weight:800;letter-spacing:0.04em;color:#ff4655;margin-bottom:12px';
  const p = document.createElement('p');
  p.textContent = detail;
  p.style.cssText = 'font-size:14px;line-height:1.6;color:#94a3b8;margin:0 0 18px';
  const btn = document.createElement('button');
  btn.textContent = 'RELOAD';
  btn.style.cssText = 'background:#ff4655;color:#fff;border:0;border-radius:8px;padding:10px 22px;font-weight:700;cursor:pointer';
  btn.addEventListener('click', () => window.location.reload());
  box.append(h, p, btn);
  el.appendChild(box);
}

export function mountErrorBoundary() {
  if (boundaryMounted || typeof window === 'undefined') return;
  boundaryMounted = true;

  window.addEventListener('error', (ev) => {
    errorLog.push({ type: 'error', message: String(ev.message || 'Unknown error'), time: Date.now() });
    if (errorLog.length > 50) errorLog.shift();
  });

  window.addEventListener('unhandledrejection', (ev) => {
    errorLog.push({ type: 'unhandledrejection', message: String(ev.reason?.message || ev.reason || 'Unhandled rejection'), time: Date.now() });
    if (errorLog.length > 50) errorLog.shift();
  });

  const caps = checkBrowserCapabilities();
  if (!caps.webgl2) {
    showFatalBanner(
      'WEBGL2 IS REQUIRED',
      'Your browser or GPU does not provide WebGL2. Enable hardware acceleration or use a current Chromium, Firefox, or Safari browser to run VALOR//CLONE.'
    );
    window.__vcCaps = caps;
  }
  window.__vcErrors = () => [...errorLog];
  return caps;
}

export function getSafeErrorMessage(err) {
  if (!err) return 'Unexpected error';
  if (typeof err === 'string') return err;
  return err.message || String(err);
}
