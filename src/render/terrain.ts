import { BufferAttribute, BufferGeometry, DataTexture, Group, HalfFloatType, DataUtils, LinearFilter, Mesh, MeshLambertMaterial, RedFormat, type Vector3 } from 'three';
import type { Land } from '../sim/land';
import { clamp } from '../sim/math';
import { SHORE_SPAN } from './glsl';
import { outdoors } from './material';
import { groundTexture } from './noise';

/** The largest tiles, and how often one may be halved on the way to the viewer. */
const ROOT = 3200;
const DEPTH = 4;
const GRID = 32;
const SPLIT = 1.15;
const SEEN = 13500;
const KEEP = 260;

const smooth = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function hash(x: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  return (hash(xi, zi) * (1 - u) + hash(xi + 1, zi) * u) * (1 - v) + (hash(xi, zi + 1) * (1 - u) + hash(xi + 1, zi + 1) * u) * v;
}

/**
 * Ground as it is drawn: the simulation's hills with crags and low cliffs on top. The coastline itself and the
 * neighbourhood of harbours are left exactly as the simulation has them.
 */
export function groundHeight(land: Land, x: number, z: number): number {
  const h = land.height(x, z);
  if (h < 4) return h;
  let wild = 1;
  for (const p of land.ports) wild = Math.min(wild, smooth(450, 1100, Math.hypot(x - p.quay.x, z - p.quay.z)));
  if (wild === 0) return h;
  const inland = -land.shoreDistance(x, z);
  const ridge = (s: number): number => 1 - Math.abs(2 * noise(x / s, z / s) - 1);
  const high = smooth(15, 120, h);
  const crags = (ridge(170) ** 2 * 26 + ridge(64) ** 2 * 9 + ridge(23) * 2.6) * (0.18 + 0.82 * high) * smooth(70, 260, inland);
  const cliffs = smooth(0.5, 0.68, noise(x / 540 + 9, z / 540)) * smooth(28, 62, inland + 14 * noise(x / 37, z / 37)) * (14 + 12 * noise(x / 90, z / 90));
  return h + wild * (crags + cliffs);
}

/** Distance to the coast over the whole map, for surf, shallows and wet sand. Without land it is far away everywhere. */
export function shoreMap(land: Land | null): DataTexture {
  const size = land ? 560 : 1;
  const data = new Uint16Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const d = !land ? 500 : land.shoreDistance(((i + 0.5) / size - 0.5) * SHORE_SPAN, ((j + 0.5) / size - 0.5) * SHORE_SPAN);
      data[j * size + i] = DataUtils.toHalfFloat(clamp(d, -500, 500));
    }
  }
  const t = new DataTexture(data, size, size, RedFormat, HalfFloatType);
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

function soil(): MeshLambertMaterial {
  return outdoors(new MeshLambertMaterial(), {
    key: 'soil',
    uniforms: { uGround: { value: groundTexture() } },
    fragmentPars: /* glsl */ `
      uniform sampler2D uGround;
      vec3 bump;
      vec3 mixOf(vec3 a, vec3 b, float t) { return mix(a, b, clamp(t, 0.0, 1.0)); }`,
    colour: /* glsl */ `
      vec3 n0 = normalize(inverseTransformDirection(normalize(vNormal), viewMatrix));
      float away = length(vAir - cameraPosition);
      float near = exp(-away / 900.0);
      vec4 wide = texture2D(uGround, vAir.xz / 1100.0);
      vec4 mid = texture2D(uGround, vAir.xz / 170.0);
      vec4 fine = texture2D(uGround, vAir.xz / 23.0);
      // Cliffs are textured from the side, so the pattern does not smear down them.
      vec2 side = abs(n0.x) > abs(n0.z) ? vAir.zy : vAir.xy;
      vec4 wall = texture2D(uGround, side / vec2(95.0, 46.0));
      vec4 chip = texture2D(uGround, side / 13.0);
      float steep = 1.0 - n0.y + (mid.a - 0.45) * 0.10;
      float rock = smoothstep(0.16, 0.30, steep) + smoothstep(230.0, 330.0, vAir.y + mid.b * 90.0);
      rock = clamp(rock, 0.0, 1.0) * smoothstep(3.0, 9.0, vAir.y);
      float shore = -shoreAt(vAir.xz);

      vec3 sand = mix(vec3(0.50, 0.41, 0.26), vec3(0.62, 0.53, 0.36), fine.b) * (0.86 + 0.28 * mid.b);
      sand *= mix(0.42, 1.0, smoothstep(0.5, 9.0, shore + 5.0 * mid.b)); // wet where the waves reach
      vec3 grass = mix(vec3(0.085, 0.135, 0.030), vec3(0.20, 0.215, 0.070), clamp(wide.b * 1.5 - 0.3 + (fine.b - 0.5) * 0.5, 0.0, 1.0));
      vec3 wood = mix(vec3(0.030, 0.062, 0.020), vec3(0.060, 0.098, 0.030), mid.b) * (0.7 + 0.5 * fine.a);
      vec3 stone = mix(vec3(0.15, 0.135, 0.12), vec3(0.36, 0.335, 0.30), wall.a * 0.75 + chip.a * 0.35);
      stone = mixOf(stone, vec3(0.13, 0.15, 0.07), (mid.b - 0.5) * 1.6 * n0.y);

      float turf = smoothstep(2.6, 5.2, vAir.y + (mid.b - 0.5) * 2.5);
      float trees = smoothstep(12.0, 45.0, vAir.y + (wide.b - 0.5) * 70.0) * (1.0 - smoothstep(190.0, 290.0, vAir.y + mid.b * 60.0)) * smoothstep(0.30, 0.52, wide.b * 0.6 + mid.b * 0.5);
      vec3 ground = mix(sand, mix(grass, wood, trees * 0.85), turf);
      diffuseColor.rgb = mix(ground * (0.82 + 0.36 * mix(0.5, fine.a, near)), stone, rock);

      vec2 s1 = (mid.rg - 0.5) * 0.55 + (fine.rg - 0.5) * 0.75 * near + (wide.rg - 0.5) * 0.35;
      bump = vec3(-s1.x, 0.0, -s1.y) * mix(turf, 0.5, rock);
      vec2 s2 = (wall.rg - 0.5) * 1.5 + (chip.rg - 0.5) * 0.9 * near;
      bump += rock * (abs(n0.x) > abs(n0.z) ? vec3(0.0, -s2.y, -s2.x) : vec3(-s2.x, -s2.y, 0.0));`,
    normal: 'normal = normalize(normal + mat3(viewMatrix) * bump);',
  });
}

interface Tile { mesh: Mesh | null; used: number }

/** Islands in square tiles that are halved again and again towards the viewer, and made a few per frame. */
export class Terrain {
  readonly group = new Group();
  private readonly tiles = new Map<string, Tile>();
  private readonly material = soil();
  private readonly index: BufferAttribute;
  private clock = 0;
  private budget = 0;
  private roots: [number, number][] = [];

  constructor(private readonly land: Land) {
    const n = GRID + 3; // one extra row all round hangs down and hides cracks between tiles
    const index: number[] = [];
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
    this.index = new BufferAttribute(new Uint16Array(index), 1);
    this.survey();
  }

  private survey(): void {
    const near = new Set<string>();
    for (const i of this.land.islands) {
      for (let x = Math.floor((i.x - 1.3 * i.rx) / ROOT); x * ROOT < i.x + 1.3 * i.rx; x++) {
        for (let z = Math.floor((i.z - 1.3 * i.rz) / ROOT); z * ROOT < i.z + 1.3 * i.rz; z++) near.add(`${x},${z}`);
      }
    }
    this.roots = [...near].map((k) => k.split(',').map(Number) as [number, number]);
  }

  /** The ground has changed: make everything again. */
  reset(): void {
    for (const t of this.tiles.values()) this.drop(t);
    this.tiles.clear();
    this.survey();
  }
  private drop(t: Tile): void { if (t.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); } }

  private build(x0: number, z0: number, size: number): Mesh | null {
    const cell = size / GRID;
    const n = GRID + 3;
    const heights = new Float32Array(n * n);
    let top = -Infinity;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const h = groundHeight(this.land, x0 + (i - 1) * cell, z0 + (j - 1) * cell);
      heights[j * n + i] = h;
      top = Math.max(top, h);
    }
    if (top < -6) return null; // sea bed deep enough not to be seen
    const position = new Float32Array(n * n * 3);
    const normal = new Float32Array(n * n * 3);
    const at = (i: number, j: number): number => heights[clamp(j, 0, n - 1) * n + clamp(i, 0, n - 1)]!;
    for (let j = 0, o = 0; j < n; j++) for (let i = 0; i < n; i++, o += 3) {
      const a = clamp(i, 1, n - 2);
      const b = clamp(j, 1, n - 2);
      const edge = a !== i || b !== j;
      position[o] = x0 + (a - 1) * cell;
      position[o + 1] = at(a, b) - (edge ? cell * 0.7 : 0);
      position[o + 2] = z0 + (b - 1) * cell;
      const dx = (at(a + 1, b) - at(a - 1, b)) / (2 * cell);
      const dz = (at(a, b + 1) - at(a, b - 1)) / (2 * cell);
      const l = Math.hypot(dx, 1, dz);
      normal[o] = -dx / l; normal[o + 1] = 1 / l; normal[o + 2] = -dz / l;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(position, 3));
    g.setAttribute('normal', new BufferAttribute(normal, 3));
    g.setIndex(this.index);
    const mesh = new Mesh(g, this.material);
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    this.group.add(mesh);
    return mesh;
  }

  private tile(x: number, z: number, level: number): Tile | null {
    const key = `${level},${x},${z}`;
    let t = this.tiles.get(key);
    if (!t) {
      if (this.budget <= 0) return null;
      this.budget--;
      const size = ROOT / 2 ** level;
      t = { mesh: this.build(x * size, z * size, size), used: 0 };
      this.tiles.set(key, t);
    }
    t.used = this.clock;
    return t;
  }

  /** Shows this square as finely as its distance calls for. Returns false if nothing is ready to show yet. */
  private show(x: number, z: number, level: number, eye: Vector3): boolean {
    const own = this.tile(x, z, level);
    if (!own) return false;
    if (!own.mesh) return true;
    const size = ROOT / 2 ** level;
    const dx = Math.max(0, Math.abs(eye.x - (x + 0.5) * size) - size / 2);
    const dz = Math.max(0, Math.abs(eye.z - (z + 0.5) * size) - size / 2);
    const away = Math.hypot(dx, dz, eye.y * 0.5);
    if (away > SEEN) return true;
    if (level < DEPTH && away < size * SPLIT) {
      const four = [0, 1, 2, 3].map((k) => [2 * x + (k & 1), 2 * z + (k >> 1)] as const);
      if (four.map(([a, b]) => this.tile(a, b, level + 1)).every((t) => t)) {
        // A finer tile with nothing above water may still be needed where the coarse one shows some.
        for (const [a, b] of four) this.show(a, b, level + 1, eye);
        return true;
      }
    }
    own.mesh.visible = true;
    return true;
  }

  /** `budget` tiles may be made at most; each takes a millisecond or two. */
  update(eye: Vector3, budget = 1): void {
    this.clock++;
    this.budget = budget;
    for (const t of this.tiles.values()) if (t.mesh) t.mesh.visible = false;
    const away = ([x, z]: [number, number]): number => Math.hypot((x + 0.5) * ROOT - eye.x, (z + 0.5) * ROOT - eye.z);
    for (const [x, z] of this.roots.sort((a, b) => away(a) - away(b))) this.show(x, z, 0, eye);
    if (this.tiles.size > KEEP + this.roots.length) {
      const old = [...this.tiles].filter(([k, t]) => t.used < this.clock - 300 && !k.startsWith('0,')).sort((a, b) => a[1].used - b[1].used);
      for (const [key, t] of old.slice(0, this.tiles.size - KEEP)) { this.drop(t); this.tiles.delete(key); }
    }
  }
}
