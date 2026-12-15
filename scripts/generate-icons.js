// Builds compact, multi-size Windows icons without image dependencies.
import { deflateSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'packaging', 'icons');
const SIZES = [16, 24, 32, 48, 64, 128, 256];

function segmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function paint(x, y, size, updating) {
  const s = 256 / size;
  const px = x * s, py = y * s;
  const radius = 48;
  const qx = Math.max(radius - px, 0, px - (256 - radius));
  const qy = Math.max(radius - py, 0, py - (256 - radius));
  const rounded = qx * qx + qy * qy <= radius * radius;
  let color = rounded ? [26, 22, 19] : [0, 0, 0];
  if (!rounded) return color;

  const stroke = 18;
  const M = [[69, 190, 69, 66], [69, 66, 128, 137], [128, 137, 187, 66], [187, 66, 187, 190]];
  if (M.some(([ax, ay, bx, by]) => segmentDistance(px, py, ax, ay, bx, by) <= stroke / 2)) color = [18, 214, 197];

  if (updating) {
    const cx = 194, cy = 194, r = 49;
    const d = Math.hypot(px - cx, py - cy);
    if (d <= r) color = [255, 61, 139];
    // Small white circular arrow in the update badge.
    const angle = (Math.atan2(py - cy, px - cx) * 180 / Math.PI + 360) % 360;
    const arcDistance = Math.abs(d - 27);
    if (angle >= 35 && angle <= 310 && arcDistance <= 5.5) color = [255, 255, 255];
    const tip = [[217, 170, 227, 182], [217, 170, 201, 170]];
    if (tip.some(([ax, ay, bx, by]) => segmentDistance(px, py, ax, ay, bx, by) <= 5)) color = [255, 255, 255];
  }
  return color;
}

function png(size, updating) {
  const rows = Buffer.alloc((size * 4 + 1) * size);
  const samples = 4;
  for (let y = 0; y < size; y += 1) {
    const row = y * (size * 4 + 1);
    rows[row] = 0;
    for (let x = 0; x < size; x += 1) {
      const counts = new Map();
      for (let sy = 0; sy < samples; sy += 1) for (let sx = 0; sx < samples; sx += 1) {
        const c = paint(x + (sx + 0.5) / samples, y + (sy + 0.5) / samples, size, updating);
        const k = c.join(',');
        counts.set(k, (counts.get(k) || 0) + 1);
      }
      let best = [0, 0, 0], hits = 0;
      for (const [k, n] of counts) if (n > hits) { best = k.split(',').map(Number); hits = n; }
      const at = row + 1 + x * 4;
      rows[at] = best[0]; rows[at + 1] = best[1]; rows[at + 2] = best[2];
      rows[at + 3] = Math.round(hits * 255 / (samples * samples));
    }
  }
  const chunk = (name, data) => {
    const type = Buffer.from(name);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crcData = Buffer.concat([type, data]);
    let crc = 0xffffffff;
    for (const byte of crcData) {
      crc ^= byte;
      for (let k = 0; k < 8; k += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    const sum = Buffer.alloc(4); sum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([len, type, data, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4);
  header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

function ico(updating) {
  const images = SIZES.map((size) => png(size, updating));
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = head.length + images.length * 16;
  for (let i = 0; i < SIZES.length; i += 1) {
    const entry = Buffer.alloc(16);
    entry[0] = SIZES[i] === 256 ? 0 : SIZES[i]; entry[1] = entry[0];
    entry.writeUInt16LE(1, 4); entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(images[i].length, 8); entry.writeUInt32LE(offset, 12);
    entries.push(entry); offset += images[i].length;
  }
  return Buffer.concat([head, ...entries, ...images]);
}

await mkdir(OUT, { recursive: true });
await writeFile(path.join(OUT, 'marksm.ico'), ico(false));
await writeFile(path.join(OUT, 'marksm-update.ico'), ico(true));
