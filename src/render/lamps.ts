import { Group, Mesh, Vector3, type BufferGeometry, type Color } from 'three';
import { armed, type ShipSpec } from '../sim/shipSpec';
import { Builder } from './builder';
import { AIR, MAX_LAMPS } from './glsl';
import { LAMP, modelMaterial, newWear } from './material';
import { DARK, GREY } from './shipParts';
import { shapeOf } from './shipModel';

export interface Lamp {
  at: Vector3;
  colour: Color;
  /** Reach: 100 lights the ground about 100 m round. */
  power: number;
  /** How much the air round the lamp glows, 1 if not given. None for light that comes from somewhere else. */
  haze?: number;
}

/** Passes the lamps nearest the viewer to every material. */
export function shineLamps(lamps: readonly Lamp[], viewer: Vector3): void {
  const away = (l: Lamp): number => l.at.distanceTo(viewer) - l.power; // strong lamps matter from further off
  const near = AIR.uNight.value > 0.01 ? [...lamps].sort((a, b) => away(a) - away(b)).slice(0, MAX_LAMPS) : [];
  near.forEach((l, i) => {
    AIR.uLamps.value[i]!.set(l.at.x, l.at.y, l.at.z, l.power);
    AIR.uLampColors.value[i]!.set(l.colour.r, l.colour.g, l.colour.b);
    AIR.uLampHaze.value[i] = l.haze ?? 1;
  });
  AIR.uLampCount.value = near.length;
}

/** Brightness of a lighthouse from 0 to 1: two flashes every nine seconds. */
export function flash(seconds: number): number {
  const t = ((seconds % 9) + 9) % 9;
  const blink = (at: number): number => Math.exp(-(((t - at) / 0.42) ** 2));
  return Math.max(blink(2), blink(4.2));
}

/** Top of whatever stands at this spot of a shape, or -Infinity. */
function topAt(shape: BufferGeometry, x: number, z: number): number {
  const p = shape.getAttribute('position');
  const index = shape.getIndex();
  let top = -Infinity;
  for (let i = 0, n = index ? index.count : p.count; i < n; i += 3) {
    const [a, b, c] = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
    const [ax, az, bx, bz, cx, cz] = [p.getX(a), p.getZ(a), p.getX(b), p.getZ(b), p.getX(c), p.getZ(c)];
    if (x < Math.min(ax, bx, cx) || x > Math.max(ax, bx, cx) || z < Math.min(az, bz, cz) || z > Math.max(az, bz, cz)) continue;
    const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(area) < 1e-9) continue;
    const u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area;
    const v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
    if (u >= 0 && v >= 0 && u + v <= 1) top = Math.max(top, p.getY(a) + u * (p.getY(b) - p.getY(a)) + v * (p.getY(c) - p.getY(a)));
  }
  return top;
}

const spots = new Map<ShipSpec, Vector3 | null>();
/** Where the searchlight of a warship stands: on a flat piece of roof, high up and well forward, but below the masts. Ship's own space. */
export function searchlightSpot(spec: ShipSpec): Vector3 | null {
  let best = spots.get(spec);
  if (best !== undefined) return best;
  best = null;
  if (armed(spec) && !spec.submarine) {
    const { shape, funnel, radar } = shapeOf(spec);
    let most = -Infinity;
    for (let x = -0.12 * spec.length; x < 0.32 * spec.length; x += 1) for (let z = 0; z < 0.45 * spec.beam; z += 1) {
      const y = topAt(shape, x, z);
      const worth = y + 0.06 * x - 0.15 * z;
      if (worth <= most || y < spec.freeboard - 1 || y > Math.max(funnel[1] + 4.5, spec.freeboard + 6.5)) continue;
      if (radar && Math.hypot(x - radar[0], z - radar[2]) < 4) continue;
      if (![[1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]].every(([dx, dz]) => Math.abs(topAt(shape, x + dx!, z + dz!) - y) < 0.12)) continue;
      most = worth;
      best = new Vector3(x, y, z);
    }
  }
  spots.set(spec, best);
  return best;
}

/** The searchlight of the ship being steered: a lamp on a stand that turns to the target. */
export class Searchlight {
  private readonly stand = new Group();
  private readonly head = new Group();
  /** Height of the lamp above what it stands on. */
  static readonly HEIGHT = 1.9;

  constructor() {
    const material = modelMaterial(newWear(0.1));
    const part = (b: Builder, to: Group): void => { const m = new Mesh(b.geometry(), material); m.castShadow = true; to.add(m); };
    part(new Builder().post(0, 0, 0, 1.1, 0.5, 0.35, GREY).box(0, 1, 0, 0.5, 0.25, 1.9, DARK), this.stand);
    const head = new Builder().rod([-0.55, 0, 0], [0.6, 0, 0], 0.72, GREY, 14);
    head.of(LAMP, () => head.rod([0.6, 0, 0], [0.66, 0, 0], 0.62, 0xf2f6ff, 14));
    part(head, this.head);
    for (const s of [-1, 1]) part(new Builder().box(0, -0.8, s * 0.85, 0.4, 1.1, 0.16, DARK), this.head);
    this.head.position.y = Searchlight.HEIGHT;
    this.stand.add(this.head);
  }

  /** Puts it on a ship and turns it to a place in the world, or fore and aft. Returns where its light leaves. */
  fit(root: Group, spec: ShipSpec, target: Vector3 | null): Vector3 | null {
    const spot = searchlightSpot(spec);
    if (!spot) { this.stand.removeFromParent(); return null; }
    if (this.stand.parent !== root) root.add(this.stand);
    this.stand.position.copy(spot);
    this.stand.rotation.y = 0;
    this.stand.updateWorldMatrix(true, false);
    const way = target ? this.stand.worldToLocal(target.clone()) : new Vector3(1, 0, 0);
    this.stand.rotation.y = Math.atan2(-way.z, way.x);
    this.head.rotation.z = Math.atan2(way.y - Searchlight.HEIGHT, Math.hypot(way.x, way.z));
    this.stand.updateWorldMatrix(true, true);
    return this.head.localToWorld(new Vector3(0.9, 0, 0));
  }
}
