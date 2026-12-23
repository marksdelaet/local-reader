import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'public');
mkdirSync(outDir, { recursive: true });

const GREEN = [47, 74, 64];
const CREAM = [247, 241, 229];
const OCHRE = [216, 160, 92];
const INK = [47, 74, 64];

function inPolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function roundedRect(x, y, x0, y0, x1, y1, radius) {
  const cx = Math.max(x0 + radius, Math.min(x, x1 - radius));
  const cy = Math.max(y0 + radius, Math.min(y, y1 - radius));
  return Math.hypot(x - cx, y - cy) <= radius;
}

function line(x, y, x0, y0, x1, y1, width) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy)) <= width / 2;
}

// Shapes are described in a 0..1 square. `inset` shrinks the glyph for maskable icons.
function sample(u, v, shape, inset, rounded) {
  // Background.
  if (rounded && !roundedRect(u, v, 0, 0, 1, 1, 0.22)) return null;
  const bg = GREEN;
  const map = (p) => [0.5 + (p[0] - 0.5) * shape, 0.5 + (p[1] - 0.5) * shape];

  const leftPage = [
    map([0.185, 0.315]),
    map([0.475, 0.375]),
    map([0.475, 0.735]),
    map([0.185, 0.665]),
  ];
  const rightPage = [
    map([0.815, 0.315]),
    map([0.525, 0.375]),
    map([0.525, 0.735]),
    map([0.815, 0.665]),
  ];

  if (inPolygon(u, v, leftPage) || inPolygon(u, v, rightPage)) {
    // Bookmark ribbon on the right page.
    const ribbon = [map([0.665, 0.34]), map([0.735, 0.34]), map([0.735, 0.56]), map([0.7, 0.515]), map([0.665, 0.56])];
    if (inPolygon(u, v, ribbon)) return OCHRE;

    // Text lines.
    const lines = [
      [0.235, 0.42, 0.415, 0.455],
      [0.235, 0.49, 0.415, 0.525],
      [0.235, 0.56, 0.37, 0.585],
      [0.575, 0.455, 0.755, 0.42],
      [0.575, 0.525, 0.755, 0.49],
      [0.575, 0.595, 0.7, 0.568],
    ];
    const thickness = 0.024 * shape;
    for (const [x0, y0, x1, y1] of lines) {
      const a = map([x0, y0]);
      const b = map([x1, y1]);
      if (line(u, v, a[0], a[1], b[0], b[1], thickness)) return INK;
    }
    return CREAM;
  }

  // Subtle shadow/base line under the book.
  const a = map([0.3, 0.775]);
  const b = map([0.7, 0.775]);
  if (line(u, v, a[0], a[1], b[0], b[1], 0.012 * shape)) return [38, 61, 52];
  return bg;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc ^= buffer[i];
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function render(size, { rounded = true, shape = 0.95, fullBleed = false } = {}) {
  const ss = 2;
  const W = size * ss;
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (x * ss + sx + 0.5) / W;
          const v = (y * ss + sy + 0.5) / W;
          const color = sample(u, v, shape, 0, rounded && !fullBleed);
          if (color) {
            r += color[0];
            g += color[1];
            b += color[2];
            a += 255;
          }
        }
      }
      const n = ss * ss;
      const idx = (y * size + x) * 4;
      const alpha = a / n;
      rgba[idx] = Math.round(r / n);
      rgba[idx + 1] = Math.round(g / n);
      rgba[idx + 2] = Math.round(b / n);
      rgba[idx + 3] = Math.round(alpha);
      if (alpha > 0 && alpha < 255) {
        // Un-premultiply coverage so edges stay clean.
        rgba[idx] = Math.round((r / n) * (255 / alpha));
        rgba[idx + 1] = Math.round((g / n) * (255 / alpha));
        rgba[idx + 2] = Math.round((b / n) * (255 / alpha));
      }
    }
  }
  return encodePng(size, size, rgba);
}

const icons = [
  ['pwa-192x192.png', render(192, { rounded: true, shape: 0.94 })],
  ['pwa-512x512.png', render(512, { rounded: true, shape: 0.94 })],
  ['pwa-maskable-512x512.png', render(512, { rounded: false, fullBleed: true, shape: 0.72 })],
  ['apple-touch-icon.png', render(180, { rounded: false, fullBleed: true, shape: 0.9 })],
];

for (const [name, data] of icons) {
  writeFileSync(resolve(outDir, name), data);
}
console.log('Icons generated');
