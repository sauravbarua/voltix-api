import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

const SIZE = 480;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const frame = Buffer.alloc(8);
  frame.writeUInt32BE(data.length, 0);
  frame.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([frame, data, crc]);
}

/** HSL (hue in degrees, 0..1 saturation and lightness) to 0..255 RGB. */
function hsl(hue: number, saturation: number, lightness: number): [number, number, number] {
  const k = (n: number) => (n + hue / 30) % 12;
  const a = saturation * Math.min(lightness, 1 - lightness);
  const channel = (n: number) =>
    Math.round(255 * (lightness - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return [channel(0), channel(8), channel(4)];
}

/**
 * A placeholder picture made from nothing but the seed: a gradient from two hues taken from the
 * hash of `seed`, with a lighter disc and soft diagonal stripes. Same seed, same bytes. No photo.
 */
export function placeholderPng(seed: string): Buffer {
  const digest = createHash('sha256').update(seed).digest();
  const hue = (digest[0] * 360) / 256;
  const top = hsl(hue, 0.55, 0.32);
  const bottom = hsl((hue + 40 + (digest[1] % 40)) % 360, 0.6, 0.55);
  const disc = hsl((hue + 180) % 360, 0.5, 0.82);
  const radius = SIZE * (0.22 + (digest[2] % 8) / 100);
  const centre = SIZE / 2;

  const rows = Buffer.alloc((SIZE * 3 + 1) * SIZE);
  for (let y = 0; y < SIZE; y += 1) {
    const row = y * (SIZE * 3 + 1);
    rows[row] = 0; // filter type: none
    const mix = y / (SIZE - 1);
    for (let x = 0; x < SIZE; x += 1) {
      const inside = (x - centre) ** 2 + (y - centre) ** 2 <= radius ** 2;
      const stripe = (x + y) % 48 < 6 ? 0.08 : 0;
      for (let c = 0; c < 3; c += 1) {
        const base = inside ? disc[c] : top[c] + (bottom[c] - top[c]) * mix;
        rows[row + 1 + x * 3 + c] = Math.round(base + (255 - base) * stripe);
      }
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB, default compression, filter and interlace
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
