import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three';
import { Rng } from '../sim/math';

type Field = (u: number, v: number) => number;

/** Smooth random values on a grid that joins up at the edges. */
export function valueNoise(rng: Rng, cells: number): Field {
  const grid = Float32Array.from({ length: cells * cells }, () => rng.next());
  return (u, v) => {
    const x = u * cells;
    const y = v * cells;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const x0 = xi % cells;
    const x1 = (xi + 1) % cells;
    const y0 = (yi % cells) * cells;
    const y1 = ((yi + 1) % cells) * cells;
    return (grid[y0 + x0]! * (1 - sx) + grid[y0 + x1]! * sx) * (1 - sy) + (grid[y1 + x0]! * (1 - sx) + grid[y1 + x1]! * sx) * sy;
  };
}
/** Distance to the nearest of a scatter of points: round lumps when turned upside down. */
function cells(rng: Rng, n: number): Field {
  const px = Float32Array.from({ length: n * n }, () => rng.next());
  const py = Float32Array.from({ length: n * n }, () => rng.next());
  return (u, v) => {
    const x = u * n;
    const y = v * n;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let best = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const c = ((yi + j + n) % n) * n + ((xi + i + n) % n);
      best = Math.min(best, (xi + i + px[c]! - x) ** 2 + (yi + j + py[c]! - y) ** 2);
    }
    return Math.sqrt(best);
  };
}
const layers = (fields: Field[]): Field => {
  const total = fields.reduce((a, _, i) => a + 0.5 ** i, 0);
  return (u, v) => fields.reduce((a, f, i) => a + f(u, v) * 0.5 ** i, 0) / total;
};

export function tile(size: number, data: Uint8Array): DataTexture {
  const t = new DataTexture(data, size, size);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** R: broad cloud masses. G: billows along their edges. */
export function cloudTexture(): DataTexture {
  const size = 256;
  const rng = new Rng(31);
  const broad = layers([valueNoise(rng, 5), valueNoise(rng, 10), valueNoise(rng, 20), valueNoise(rng, 40)]);
  const puff = layers([cells(rng, 7), cells(rng, 15), cells(rng, 31)]);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0, o = 0; y < size; y++) for (let x = 0; x < size; x++, o += 4) {
    const u = x / size;
    const v = y / size;
    data[o] = 255 * Math.min(1, Math.max(0, (broad(u, v) - 0.5) * 1.75 + 0.5));
    data[o + 1] = 255 * Math.min(1, Math.max(0, 1.05 - 1.15 * puff(u, v)));
    data[o + 3] = 255;
  }
  return tile(size, data);
}

/** Ground surface. R and G: slopes. B: patches of colour. A: height, highest along ridges. */
let ground: DataTexture | null = null;
/** One texture serves rock, soil, steel and rust. */
export const groundTexture = (): DataTexture => (ground ??= makeGround());
function makeGround(): DataTexture {
  const size = 512;
  const rng = new Rng(57);
  const rough = [8, 16, 32, 64, 128].map((n) => valueNoise(rng, n));
  const patch = layers([valueNoise(rng, 6), valueNoise(rng, 13), valueNoise(rng, 45), valueNoise(rng, 170)]);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let h = 0;
    let weight = 1;
    rough.forEach((f, i) => {
      const r = 1 - Math.abs(2 * f(x / size, y / size) - 1);
      h += r * r * weight * 0.55 ** i;
      weight = 0.35 + 0.65 * r; // smaller ridges grow on larger ones
    });
    height[y * size + x] = h / 1.9;
  }
  const at = (x: number, y: number): number => height[((y + size) % size) * size + ((x + size) % size)]!;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0, o = 0; y < size; y++) for (let x = 0; x < size; x++, o += 4) {
    data[o] = 127.5 + 127.5 * Math.tanh((at(x + 1, y) - at(x - 1, y)) * 7);
    data[o + 1] = 127.5 + 127.5 * Math.tanh((at(x, y + 1) - at(x, y - 1)) * 7);
    data[o + 2] = 255 * patch(x / size, y / size);
    data[o + 3] = 255 * Math.min(1, at(x, y));
  }
  return tile(size, data);
}
