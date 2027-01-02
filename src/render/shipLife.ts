import { CanvasTexture, Color, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type BufferGeometry, type Scene, type Texture } from 'three';
import { vec, type Vec3 } from '../sim/math';
import type { Ship } from '../sim/ship';
import { armed, halfBreadth, type ShipSpec } from '../sim/shipSpec';
import { Builder } from './builder';
import { AIR } from './glsl';
import { SOFT, modelMaterial, newWear, type Wear } from './material';
import { HATCH, HATCH_PAINT } from './shipParts';
import { shapesOf } from './shipModel';

/** Name and number of a ship, painted on its sides. The name is the one shown above it. */
export class Sign {
  private texture: CanvasTexture | null = null;
  private said = '';
  constructor(private readonly ship: Ship, private readonly wear: Wear, private readonly none: Texture) {}

  /** Lettering is painted when a ship first comes close, and again if it is renamed or sold. */
  update(close: boolean): void {
    const { ship, wear } = this;
    if (!close) return;
    const said = ship.name;
    if (said === this.said) return;
    this.said = said;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#000';
    g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const write = (text: string, y: number, font: string): void => { g.font = font; g.fillText(text, 256, y, 496); };
    write(ship.name.toUpperCase(), 33, '600 42px "Helvetica Neue", Arial, sans-serif');
    // Warships carry their number below the name on the bow, others the name again in heavy letters amidships.
    write(armed(ship.spec) ? String(10 + ((ship.id * 37) % 89)) : ship.name.toUpperCase(), 97, '800 56px "Helvetica Neue", Arial, sans-serif');
    this.texture?.dispose();
    this.texture = new CanvasTexture(canvas);
    this.texture.anisotropy = 4;
    wear.uSign.value = this.texture;
    const { length, freeboard, beam } = ship.spec;
    // On a submarine the name stands on the fin.
    const fin = ship.spec.submarine ? ship.spec.superstructure[0]! : null;
    if (fin) wear.uSignAt.value.set((fin.min.x + fin.max.x) / 2 - 0.08 * (fin.max.x - fin.min.x), fin.min.y + 0.3 * (fin.max.y - fin.min.y), (fin.max.x - fin.min.x) * 0.85, 3);
    // The flight deck of a large carrier hangs out over its sides, so the name stands lower there.
    else wear.uSignAt.value.set(length / 2, freeboard * (ship.spec.jets ? 0.66 : 1), beam / 2, armed(ship.spec) ? 2 : 1);
  }
  dispose(): void { this.texture?.dispose(); this.wear.uSign.value = this.none; }
}

/** Screw with this many blades, one metre across, turning about X. */
function screw(blades: number): BufferGeometry {
  const b = new Builder();
  b.barrel(-0.2, 0, 0, 0.4, 0.13, 0xb08a3c, 0.6);
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * 2 * Math.PI;
    const at = (r: number, side: number, x: number): Vector3 => new Vector3(x, r * Math.cos(a) - side * Math.sin(a), r * Math.sin(a) + side * Math.cos(a));
    const points = [at(0.08, -0.06, -0.06), at(0.33, -0.17, -0.1), at(0.5, 0, 0), at(0.33, 0.17, 0.1), at(0.08, 0.06, 0.06)];
    for (const x of [-9, 9]) b.face(points, new Vector3(x, 0, 0), 0xb08a3c);
  }
  return b.geometry();
}
function sailor(): BufferGeometry {
  const b = new Builder(false);
  return b.of(SOFT, () => {
    for (const z of [-0.1, 0.1]) b.box(0, 0, z, 0.17, 0.85, 0.15, 0x26303a);
    b.box(0, 0.82, 0, 0.26, 0.62, 0.42, 0xffffff);
    for (const z of [-0.27, 0.27]) b.box(0.03, 0.8, z, 0.13, 0.58, 0.11, 0xffffff);
    b.ball(0, 1.58, 0, 0.12, 0.15, 0.11, 0x8a6248).box(0, 1.65, 0, 0.27, 0.13, 0.25, 0xf0c030);
  }).geometry();
}
/** A hatch hinged at its after edge, painted outside and bare inside. */
const lid = (): BufferGeometry => new Builder(false).box(HATCH / 2, 0, 0, HATCH, 0.1, HATCH, HATCH_PAINT).box(HATCH / 2, -0.05, 0, HATCH * 0.8, 0.05, HATCH * 0.8, 0x3a4044).geometry();
/** The tube below it, scorched by the missile that left. */
function mouth(): BufferGeometry {
  const b = new Builder(false);
  b.kind = SOFT;
  const r = HATCH / 2;
  b.box(0, 0, 0, HATCH * 0.84, 0.03, HATCH * 0.84, 0x030303);
  for (const s of [-1, 1]) b.box(s * r * 0.92, 0, 0, r * 0.16, 0.06, HATCH, 0x24282b).box(0, 0, s * r * 0.92, HATCH, 0.06, r * 0.16, 0x24282b);
  return b.geometry();
}

const CREW = 7;
const MOST_CREW = CREW * 7;
const MOST_LIDS = 24;
/** People are drawn on ships nearer than this. */
const CREW_SEEN = 420;
const OPEN = 3.5;

interface Hatch { ship: Ship; cell: number; x: number; y: number; z: number; left: number }

/** What moves on and under ships: crew at work, screws, and the hatches over missiles. */
export class ShipLife {
  private readonly material = modelMaterial(newWear(0.15));
  private readonly crew = new InstancedMesh(sailor(), this.material, MOST_CREW);
  private readonly lids = new InstancedMesh(lid(), this.material, MOST_LIDS);
  private readonly mouths = new InstancedMesh(mouth(), this.material, MOST_LIDS);
  private readonly blades = [screw(4), screw(7)];
  private readonly hatches: Hatch[] = [];
  private n = 0;

  constructor(scene: Scene) {
    for (const mesh of [this.crew, this.lids, this.mouths]) { mesh.frustumCulled = false; mesh.castShadow = true; scene.add(mesh); }
    for (let i = 0; i < MOST_CREW; i++) this.crew.setColorAt(i, new Color([0xd8702a, 0x2f5f8f, 0xe0b030, 0xd8d9d6][i % 4]!));
  }

  /** The screw of one ship, below the stern. */
  fitScrew(spec: ShipSpec, root: Group): Mesh {
    const mesh = new Mesh(this.blades[spec.submarine ? 1 : 0]!, this.material);
    const size = spec.submarine ? spec.beam * 0.55 : Math.min(9, spec.draft * 0.62);
    mesh.scale.set(size, size, size);
    mesh.position.set(-spec.length * (spec.submarine ? 0.505 : 0.462), spec.submarine ? spec.freeboard - spec.beam / 2 : -spec.draft + size * 0.56, 0);
    root.add(mesh);
    return mesh;
  }

  /** A missile has left: opens the hatch over the next full tube and tells where in the world that is, if the ship has any. */
  launched(at: Vec3, ships: readonly Ship[]): Vec3 | null {
    const near = (s: Ship): number => Math.hypot(s.position.x - at.x, s.position.z - at.z);
    const ship = [...ships].sort((a, b) => near(a) - near(b))[0];
    if (!ship || near(ship) > ship.spec.length) return null;
    const p = ship.toDesign(at);
    const open = new Set(this.hatches.filter((h) => h.ship === ship).map((h) => h.cell));
    const last = this.hatches.filter((h) => h.ship === ship).at(-1)?.cell ?? -1;
    const cells = shapesOf(ship.spec).hatches.map(([x, y, z], cell) => ({ cell, x, y, z }));
    if (!cells.length) return null;
    // The group nearest to where it left, and in that the next tube in turn
    const group = cells.reduce((a, b) => (Math.abs(a.x - p.x) <= Math.abs(b.x - p.x) ? a : b));
    const here = cells.filter((c) => Math.abs(c.x - group.x) < 18 && !open.has(c.cell));
    const c = here.find((o) => o.cell > last) ?? here[0];
    if (!c) return null;
    this.hatches.push({ ship, ...c, left: OPEN });
    if (this.hatches.length > MOST_LIDS) this.hatches.shift();
    return ship.toWorld(vec(c.x, c.y + 1, c.z));
  }

  start(): void { this.n = 0; }
  /** Crew of one ship, walking up and down the deck on both sides. */
  walk(ship: Ship, group: Group, away: number): void {
    if (away > CREW_SEEN || ship.lost || ship.submerged || ship.spec.submarine) return;
    const c = ship.centreOfGravity;
    const { length, freeboard } = ship.spec;
    const clock = AIR.uClock.value;
    for (let i = 0; i < CREW && this.n < MOST_CREW; i++) {
      const side = i % 2 ? 1 : -1;
      const run = length * (0.1 + 0.05 * (i % 3));
      const middle = length * (-0.18 + 0.055 * i);
      const t = ((clock * (1.1 + 0.1 * i)) / run + i * 0.37) % 2;
      // Stops for a while at each end.
      const s = Math.max(0, Math.min(1, t < 1 ? t * 1.3 - 0.15 : (2 - t) * 1.3 - 0.15));
      const x = middle + (s - 0.5) * run;
      const walking = s > 0 && s < 1;
      const place = new Vector3(x - c.x, freeboard + 0.05 + (walking ? 0.04 * Math.abs(Math.sin(clock * 6 + i)) : 0) - c.y, side * (halfBreadth(ship.spec, x) - 1.1) - c.z);
      const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (t < 1 ? 0 : Math.PI) + (walking ? 0 : side * 1.4));
      const m = new Matrix4().compose(place, turn, new Vector3(1, 1, 1)).premultiply(group.matrix);
      this.crew.setMatrixAt(this.n++, m);
    }
  }

  end(gone: number, groupOf: (ship: Ship) => Group): void {
    this.crew.count = this.n;
    this.crew.visible = this.n > 0;
    this.crew.instanceMatrix.needsUpdate = true;
    for (const h of this.hatches) h.left -= gone;
    while (this.hatches.length && this.hatches[0]!.left <= 0) this.hatches.shift();
    this.hatches.forEach((h, i) => {
      const c = h.ship.centreOfGravity;
      const open = Math.max(0, Math.min(1, (OPEN - h.left) * 7 + 0.4, h.left * 1.3));
      const ship = groupOf(h.ship).matrix;
      const one = new Vector3(1, 1, 1);
      const place = (x: number, y: number): Vector3 => new Vector3(h.x + x - c.x, h.y + y - c.y, h.z - c.z);
      this.mouths.setMatrixAt(i, new Matrix4().compose(place(0, 0.14), new Quaternion(), one).premultiply(ship));
      this.lids.setMatrixAt(i, new Matrix4().compose(place(-HATCH / 2, 0.2), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), open * 1.85), one).premultiply(ship));
    });
    this.mouths.count = this.hatches.length;
    this.mouths.visible = this.hatches.length > 0;
    this.mouths.instanceMatrix.needsUpdate = true;
    this.lids.count = this.hatches.length;
    this.lids.visible = this.hatches.length > 0;
    this.lids.instanceMatrix.needsUpdate = true;
  }
}
