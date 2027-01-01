import { BufferAttribute, BufferGeometry, DataTexture, Group, HalfFloatType, DataUtils, LinearFilter, Mesh, MeshLambertMaterial, RedFormat, Vector3 } from 'three';
import type { Land } from '../sim/land';
import { clamp } from '../sim/math';
import { SHORE_SPAN } from './glsl';
import { outdoors } from './material';
import { groundTexture } from './noise';
import { WAY_REACH, landMaps, type Way } from './landUse';

/** The largest tiles, and how often one may be halved on the way to the viewer. */
const ROOT = 3200;
const DEPTH = 4;
const GRID = 32;
const SPLIT = 1.15;
const SEEN = 13500;
const KEEP = 260;

export const smooth = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function hash(x: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise(x: number, z: number): number {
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

type Maps = ReturnType<typeof landMaps>;
interface SoilUniforms { uUse: { value: DataTexture }; uTint: { value: DataTexture }; uWays: { value: DataTexture }; uEye: { value: Vector3 } }

function soil(own: SoilUniforms): MeshLambertMaterial {
  return outdoors(new MeshLambertMaterial(), {
    key: 'soil',
    uniforms: { uGround: { value: groundTexture() }, ...own },
    // Far from the viewer a tile takes the shape of the coarser one it stands in for, so that nobody sees them change places.
    vertexPars: /* glsl */ `
      attribute vec4 parent;
      uniform vec3 uEye;
      float likeParent() { return smoothstep(1.55, 2.25, length(position.xz - uEye.xz) / parent.w); }`,
    bend: /* glsl */ `
      vec3 coarse = vec3(parent.y, sqrt(max(0.0, 1.0 - dot(parent.yz, parent.yz))), parent.z);
      objectNormal = normalize(mix(objectNormal, coarse, likeParent()));`,
    shape: 'transformed.y = mix(transformed.y, parent.x, likeParent());',
    fragmentPars: /* glsl */ `
      uniform sampler2D uGround, uUse, uTint, uWays;
      float lineAt(float off, float half_, float soft) { return 1.0 - smoothstep(half_, half_ + soft, abs(off)); }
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

      vec2 onMap = vAir.xz / ${SHORE_SPAN.toFixed(1)} + 0.5;
      vec4 use = texture2D(uUse, onMap); // farm, wood, town, rock
      vec4 tint = texture2D(uTint, onMap);
      vec4 ways = texture2D(uWays, onMap);
      float blur = max(fwidth(vAir.x), fwidth(vAir.z));
      rock = clamp(rock + use.a * smoothstep(0.58, 0.72, wide.b * 0.45 + mid.b * 0.55 + 0.25 * steep) * smoothstep(4.0, 12.0, vAir.y), 0.0, 1.0);

      float turf = smoothstep(2.6, 5.2, vAir.y + (mid.b - 0.5) * 2.5);
      turf = max(turf, use.b * smoothstep(1.2, 2.2, vAir.y));
      grass *= tint.rgb * 2.0;
      // Heather and dry patches
      grass = mix(grass, grass.brg * vec3(1.5, 0.9, 2.2), 0.45 * use.a * smoothstep(0.5, 0.7, mid.b));
      // Lawns and yards between the houses
      grass = mix(grass, mix(vec3(0.10, 0.15, 0.045), vec3(0.27, 0.26, 0.235), smoothstep(0.50, 0.62, mid.b)), use.b);

      // Fields: squares of a bent grid, each with its own crop, and hedges between them
      vec2 f = vAir.xz + 46.0 * (texture2D(uGround, vAir.xz / 2600.0).rg - 0.5) + 14.0 * (wide.rg - 0.5);
      float c = 0.87, s = 0.49;
      f = mat2(c, -s, s, c) * f / vec2(150.0, 104.0);
      f.x += 0.37 * floor(f.y);
      vec2 cell = floor(f);
      vec2 inCell = fract(f);
      float crop = hash12(cell);
      vec3 field = crop < 0.22 ? vec3(0.27, 0.215, 0.095) : crop < 0.33 ? vec3(0.135, 0.10, 0.068) : crop < 0.62 ? vec3(0.105, 0.155, 0.050) : crop < 0.72 ? vec3(0.215, 0.215, 0.075) : vec3(0.150, 0.175, 0.068);
      float rows = crop < 0.72 ? sin((hash12(cell + 7.0) < 0.5 ? inCell.x * 150.0 : inCell.y * 104.0) * 2.4) : 0.0;
      field *= (1.0 + 0.16 * rows * (1.0 - smoothstep(0.25, 1.0, blur))) * (0.72 + 0.56 * mid.b) * (0.9 + 0.2 * hash12(cell + 3.0));
      vec2 border = min(inCell, 1.0 - inCell) * vec2(150.0, 104.0);
      float hedge = 1.0 - smoothstep(1.6 + 1.6 * fine.b, 3.2 + 1.6 * fine.b + blur, min(border.x, border.y));
      field = mix(field, vec3(0.030, 0.055, 0.018) * (0.7 + 0.8 * fine.a), hedge * 0.9);
      float farm = smoothstep(0.42, 0.50, use.r + (fine.b - 0.5) * 0.05);
      grass = mix(grass, field, farm);

      float trees = smoothstep(0.25, 0.75, use.g + (fine.b - 0.5) * 0.35);
      vec3 ground = mix(sand, mix(grass, wood, trees * 0.88), turf);

      // Streams with stony banks, white where they fall, and roads over everything
      float streamOff = (ways.g - 0.5) * 2.0 * ${WAY_REACH.toFixed(1)} + (fine.b - 0.5) * 3.0;
      float hasStream = step(ways.a, 0.72);
      float banks = hasStream * lineAt(streamOff, 3.2, 1.6 + blur * 0.7) * step(0.3, vAir.y);
      ground = mix(ground, vec3(0.24, 0.22, 0.19) * (0.6 + 0.8 * fine.a), banks * 0.8);
      float water = hasStream * lineAt(streamOff, 1.5, 0.7 + blur * 0.5) * step(0.3, vAir.y);
      float foamy = smoothstep(0.10, 0.30, 1.0 - n0.y) * (0.45 + 0.55 * step(0.45, fract(fine.b * 3.0 + vAir.y * 0.35 + uClock * 0.9)));
      float roadOff = (ways.r - 0.5) * 2.0 * ${WAY_REACH.toFixed(1)};
      float road = step(ways.b, 0.72) * lineAt(roadOff, 2.7, 0.7 + blur * 0.7) * step(1.5, vAir.y) * (1.0 - use.b);
      float verge = step(ways.b, 0.72) * lineAt(roadOff, 4.2, 1.5 + blur) * step(1.5, vAir.y) * (1.0 - use.b);
      float snow = tint.a * smoothstep(0.0, 26.0, vAir.y - 225.0 + 90.0 * (mid.b - 0.5)) * smoothstep(0.62, 0.80, n0.y + 0.12 * (fine.b - 0.5));

      diffuseColor.rgb = mix(ground * (0.82 + 0.36 * mix(0.5, fine.a, near)), stone, rock);
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.03, 0.065, 0.075), vec3(0.62, 0.68, 0.70), foamy), water * 0.92);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.21, 0.19, 0.15), verge * 0.55);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.113, 0.11) * (0.85 + 0.3 * fine.b), road);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.85, 0.90), snow);
      rock *= 1.0 - max(snow, road);

      vec2 s1 = (mid.rg - 0.5) * 0.55 + (fine.rg - 0.5) * 0.75 * near + (wide.rg - 0.5) * 0.35;
      bump = vec3(-s1.x, 0.0, -s1.y) * mix(turf * (1.0 - 0.6 * farm) * (1.0 - 0.9 * max(road, water)), 0.5, rock);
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
  private readonly own: SoilUniforms;
  private readonly material: MeshLambertMaterial;
  private readonly index: BufferAttribute;
  private clock = 0;
  private budget = 0;
  private roots: [number, number][] = [];

  constructor(private readonly land: Land, ways: readonly Way[]) {
    const maps = landMaps(land, ways);
    this.own = { uUse: { value: maps.use }, uTint: { value: maps.tint }, uWays: { value: maps.ways }, uEye: { value: new Vector3() } };
    this.material = soil(this.own);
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
  reset(ways: readonly Way[]): void {
    const { uUse, uTint, uWays } = this.own;
    for (const u of [uUse, uTint, uWays]) u.value.dispose();
    const maps: Maps = landMaps(this.land, ways);
    uUse.value = maps.use; uTint.value = maps.tint; uWays.value = maps.ways;
    for (const t of this.tiles.values()) this.drop(t);
    this.tiles.clear();
    this.survey();
  }
  private drop(t: Tile): void { if (t.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); } }

  private build(x0: number, z0: number, size: number): Mesh | null {
    const cell = size / GRID;
    const n = GRID + 3;
    const wide = GRID + 5; // two more all round, for the slopes of the coarser tile
    const heights = new Float32Array(wide * wide);
    let top = -Infinity;
    for (let j = 0; j < wide; j++) for (let i = 0; i < wide; i++) {
      const h = groundHeight(this.land, x0 + (i - 2) * cell, z0 + (j - 2) * cell);
      heights[j * wide + i] = h;
      top = Math.max(top, h);
    }
    if (top < -6) return null; // sea bed deep enough not to be seen
    const position = new Float32Array(n * n * 3);
    const normal = new Float32Array(n * n * 3);
    const parent = new Float32Array(n * n * 4);
    const at = (i: number, j: number): number => heights[(j + 1) * wide + i + 1]!;
    /** Corners that the coarser tile has too, counted from the first corner of this one. */
    const shared = (i: number): readonly [number, number] => ((i - 1) % 2 ? [i - 1, i + 1] : [i, i]);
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
      const [i0, i1] = shared(a);
      const [j0, j1] = shared(b);
      // Halfway between two corners; in the middle of a square, on the edge between its two triangles.
      const h = (at(i0, j1) + at(i1, j0)) / 2;
      const slope = (p: number, q: number): [number, number] => [(at(p + 2, q) - at(p - 2, q)) / (4 * cell), (at(p, q + 2) - at(p, q - 2)) / (4 * cell)];
      const [s0, s1] = [slope(clamp(i0, 1, n - 2), clamp(j1, 1, n - 2)), slope(clamp(i1, 1, n - 2), clamp(j0, 1, n - 2))];
      const [px, pz] = [(s0[0] + s1[0]) / 2, (s0[1] + s1[1]) / 2];
      const m = Math.hypot(px, 1, pz);
      parent.set([(size === ROOT ? at(a, b) : h) - (edge ? cell * 0.7 : 0), -px / m, -pz / m, size], (o / 3) * 4);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(position, 3));
    g.setAttribute('normal', new BufferAttribute(normal, 3));
    g.setAttribute('parent', new BufferAttribute(parent, 4));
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
    this.own.uEye.value.copy(eye);
    for (const t of this.tiles.values()) if (t.mesh) t.mesh.visible = false;
    const away = ([x, z]: [number, number]): number => Math.hypot((x + 0.5) * ROOT - eye.x, (z + 0.5) * ROOT - eye.z);
    for (const [x, z] of this.roots.sort((a, b) => away(a) - away(b))) this.show(x, z, 0, eye);
    if (this.tiles.size > KEEP + this.roots.length) {
      const old = [...this.tiles].filter(([k, t]) => t.used < this.clock - 300 && !k.startsWith('0,')).sort((a, b) => a[1].used - b[1].used);
      for (const [key, t] of old.slice(0, this.tiles.size - KEEP)) { this.drop(t); this.tiles.delete(key); }
    }
  }
}
