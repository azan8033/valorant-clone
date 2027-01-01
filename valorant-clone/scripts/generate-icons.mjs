#!/usr/bin/env node
// Pure Node PNG generator (no native dependencies) for PWA icons (192x192, 512x512).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

const OUT_DIR = join(process.cwd(), 'public', 'icons');
mkdirSync(OUT_DIR, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const name = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])), 0);
  return Buffer.concat([len, name, data, crc]);
}

function makeIcon(size) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  const cx = size / 2;
  const cy = size / 2;

  for (let y = 0; y < size; y++) {
    const row = y * stride;
    raw[row] = 0; // filter none
    const ny = (y / size) * 2 - 1;
    for (let x = 0; x < size; x++) {
      const nx = (x / size) * 2 - 1;
      const dist = Math.hypot(nx, ny);
      // Dark tactical slate background with subtle radial vignette
      let r = 15 + (1 - Math.min(1, dist)) * 12;
      let g = 25 + (1 - Math.min(1, dist)) * 16;
      let b = 35 + (1 - Math.min(1, dist)) * 18;

      // Rounded frame border
      const ax = Math.abs(nx);
      const ay = Math.abs(ny);
      if ((ax > 0.86 || ay > 0.86) && ax <= 0.91 && ay <= 0.91) {
        r = 255; g = 70; b = 85;
      }

      // Stylized angular "V" tactical chevron mark (original geometric emblem)
      const inLeftArm =
        ny > -0.48 && ny < 0.48 &&
        Math.abs((nx + 0.36) - (ny + 0.48) * 0.42) < 0.11;
      const inRightArm =
        ny > -0.48 && ny < 0.24 &&
        Math.abs((nx - 0.36) + (ny + 0.48) * 0.42) < 0.11;
      if (inLeftArm || inRightArm) {
        r = 255; g = 70; b = 85;
      }

      // Center diamond reticle pip
      if (Math.abs(x - cx) + Math.abs(y - cy + size * 0.04) < size * 0.055) {
        r = 248; g = 245; b = 240;
      }

      const idx = row + 1 + x * 4;
      raw[idx] = Math.max(0, Math.min(255, Math.round(r)));
      raw[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      raw[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [192, 512]) {
  const file = join(OUT_DIR, `icon-${size}.png`);
  writeFileSync(file, makeIcon(size));
  console.log(`Generated ${file}`);
}
