import { defineConfig } from 'vite';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const rawBase = process.env.VITE_BASE_PATH || './';
const base = rawBase === './' || rawBase.endsWith('/') ? rawBase : rawBase + '/';
const EXCLUDED_DIST_EXTS = new Set(['.glb', '.gltf', '.wav', '.psk', '.psa', '.uasset', '.uexp', '.pak', '.tga']);

function pruneExcluded(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      pruneExcluded(full);
    } else if (EXCLUDED_DIST_EXTS.has(path.extname(name).toLowerCase())) {
      rmSync(full, { force: true });
    }
  }
}

function spaFallbackPlugin() {
  return {
    name: 'vc-spa-fallback',
    closeBundle() {
      const outDir = path.resolve(process.cwd(), 'dist');
      pruneExcluded(outDir);
      const indexHtml = path.join(outDir, 'index.html');
      const fallbackHtml = path.join(outDir, '404.html');
      if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
      if (existsSync(indexHtml)) {
        copyFileSync(indexHtml, fallbackHtml);
      } else {
        writeFileSync(fallbackHtml, '<!doctype html><meta http-equiv="refresh" content="0;url=./">');
      }
      // Also write .nojekyll so GitHub Pages serves underscored files cleanly.
      writeFileSync(path.join(outDir, '.nojekyll'), '');
    },
  };
}

export default defineConfig({
  base,
  plugins: [spaFallbackPlugin()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    target: 'es2022',
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
        manualChunks(id) {
          if (id.includes('node_modules/three/examples')) return 'three-addons';
          if (id.includes('node_modules/three')) return 'three-core';
          if (id.includes('/src/data/')) return 'game-data';
          return undefined;
        },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
});
