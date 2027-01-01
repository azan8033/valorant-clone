#!/usr/bin/env node
import { readdirSync, statSync, readFileSync, existsSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { gzipSync } from 'node:zlib';

const DIST = join(process.cwd(), 'dist');
const MAX_ENTRY_GZIP_BYTES = 500 * 1024; // 500 KB gzip entry chunk budget
const MAX_TOTAL_GZIP_BYTES = 25 * 1024 * 1024; // 25 MB gzip total first-visit budget
const SKIP_EXTS = new Set(['.glb', '.wav', '.pak', '.uasset', '.uexp', '.psk', '.psa', '.tga']);

if (!existsSync(DIST)) {
  console.error('[budget] dist/ directory not found. Run npm run build first.');
  process.exit(1);
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, acc);
    else acc.push(full);
  }
  return acc;
}

const files = walk(DIST);
let totalRaw = 0;
let totalGzip = 0;
const entryChunks = [];
const forbidden = [];

const indexHtml = existsSync(join(DIST, 'index.html'))
  ? readFileSync(join(DIST, 'index.html'), 'utf8')
  : '';
const entryMatch = indexHtml.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/i);
const entryHint = entryMatch ? entryMatch[1].replace(/^\.\//, '').replace(/^\/+/, '').split('/').pop() : null;

const rows = [];
for (const file of files) {
  const rel = relative(DIST, file).replace(/\\/g, '/');
  const ext = extname(file).toLowerCase();
  if (SKIP_EXTS.has(ext)) {
    forbidden.push(rel);
    continue;
  }
  if (rel === '404.html') continue;
  const buf = readFileSync(file);
  const gz = gzipSync(buf, { level: 6 }).length;
  totalRaw += buf.length;
  totalGzip += gz;
  rows.push({ rel, raw: buf.length, gz });
  if (entryHint && rel.endsWith(entryHint)) {
    entryChunks.push({ rel, raw: buf.length, gz });
  }
}

rows.sort((a, b) => b.gz - a.gz);
const fmt = (n) => `${(n / 1024).toFixed(1)} KB`;
const fmtMb = (n) => `${(n / (1024 * 1024)).toFixed(2)} MB`;

console.log('[budget] Top 10 assets by gzip size:');
for (const r of rows.slice(0, 10)) {
  console.log(`  ${r.rel.padEnd(48)} raw ${fmt(r.raw).padStart(9)} | gz ${fmt(r.gz).padStart(9)}`);
}
console.log(`[budget] Total first-visit: raw ${fmtMb(totalRaw)} | gz ${fmtMb(totalGzip)} (limit 25.00 MB gz)`);

let failed = false;

if (forbidden.length > 0) {
  console.error(`[budget] FAIL: Forbidden donor/raw files found in dist/: ${forbidden.join(', ')}`);
  failed = true;
}

if (entryChunks.length === 0) {
  console.warn('[budget] WARN: Could not locate module entry chunk in index.html');
} else {
  for (const e of entryChunks) {
    console.log(`[budget] Entry chunk ${e.rel}: raw ${fmt(e.raw)} | gz ${fmt(e.gz)} (limit 500.0 KB gz)`);
    if (e.gz > MAX_ENTRY_GZIP_BYTES) {
      console.error(`[budget] FAIL: Entry chunk ${e.rel} exceeds 500 KB gzip budget.`);
      failed = true;
    }
  }
}

if (totalGzip > MAX_TOTAL_GZIP_BYTES) {
  console.error(`[budget] FAIL: Total gzip size ${fmtMb(totalGzip)} exceeds 25 MB budget.`);
  failed = true;
}

// Sanity check: no runtime external CDN URLs in bundled index.html / JS
const htmlExternal = indexHtml.match(/https?:\/\/(?!.*\.supabase\.co)[^"'\s>]+/gi) || [];
const cdnHits = htmlExternal.filter((u) => /cdn|unpkg|jsdelivr|fonts\.googleapis|cdnjs/i.test(u));
if (cdnHits.length > 0) {
  console.error(`[budget] FAIL: Runtime CDN reference found in dist/index.html: ${cdnHits.join(', ')}`);
  failed = true;
}

if (failed) process.exit(1);
console.log('[budget] PASS');
