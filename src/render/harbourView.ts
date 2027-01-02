import {
  BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshLambertMaterial, PlaneGeometry, Quaternion, Vector3, type Material,
} from 'three';
import { BERTHS, BREAKWATER, PIERS, PIER_HALF, berthSpot, fromSea } from '../sim/harbour';
import type { Port } from '../sim/land';
import { Rng, vec } from '../sim/math';
import type { Ship } from '../sim/ship';
import * as S from '../sim/shipSpec';
import * as N from '../sim/newMerchants';
import type { World } from '../sim/world';
import { CARS, car } from './buildings';
import { Builder, GLASS } from './builder';
import { lightCone } from './lamps';
import { AIR } from './glsl';
import { CONTAINER, LAMP, SOFT, modelMaterial, newWear, outdoors } from './material';
import { CONTAINERS } from './shipParts';
import { DECK_HEIGHT, type Ground, type TownPlan } from './town';

/** Painted in the harbour's own colour. */
const ORANGE = 0xffffff;
const PAINTWORK = [0xd07a26, 0x2f6fb0, 0xb83a2a, 0x3a7f6c, 0xd9a92e];
const HINGE = 37;
const BOOM = 50;
const ROPE_PARTS = 8;
const RAISED = 1.25;
const MOST = { cranes: 12, cars: 26, boats: 16, gulls: 26, ropes: 7 * 4 * ROPE_PARTS, flags: 24 };
/** Ships that cranes with hooks have nothing to do for. */
const NO_CRANE = new Set<S.ShipSpec>([S.TANKER, S.SUPERTANKER, S.GAS_CARRIER, S.CAR_CARRIER, N.CHEMICAL_TANKER, N.FUEL_TANKER, N.CEMENT_CARRIER, N.GIANT_GAS_CARRIER, N.LIVESTOCK_CARRIER, N.FERRY, N.FAST_FERRY, N.CRUISE_SHIP, N.OCEAN_LINER, N.TRAWLER]);

function craneFrame(): BufferGeometry {
  const b = new Builder();
  for (const x of [-7, 7]) {
    for (const z of [-9.4, 9.4]) {
      b.box(x, 1.2, z, 1.5, HINGE - 1.2, 1.5, ORANGE).box(x, 0, z, 4.4, 1.2, 1.3, 0x3a4147);
      b.of(SOFT, () => b.rod([x - 1.2, 0.5, z - 0.3], [x - 1.2, 0.5, z + 0.3], 0.5, 0x17191a, 8).rod([x + 1.2, 0.5, z - 0.3], [x + 1.2, 0.5, z + 0.3], 0.5, 0x17191a, 8));
    }
    b.box(x, 15, 0, 1.2, 1.6, 19, ORANGE).box(x, HINGE - 2, 0, 1.5, 2, 20, ORANGE).rod([x, 16.5, -8.5], [x, HINGE - 2.5, 8.5], 0.4, ORANGE, 6).rod([x, HINGE - 0.5, 0], [0, HINGE + 17, 0], 0.55, ORANGE, 6);
  }
  for (const z of [-9.4, 9.4]) b.box(0, 15, z, 14, 1.4, 1, ORANGE).box(0, HINGE - 2, z, 15, 2, 1.4, ORANGE);
  b.box(0, HINGE, 0, 3, 1.4, 20, ORANGE).box(4.4, HINGE, 0, 6, 4, 9, 0xe5e2d8).box(4.4, HINGE + 4, 0, 6.4, 0.3, 9.4, 0x8d9294).box(0, HINGE + 16.6, 0, 1.6, 1, 2.4, ORANGE);
  b.ladder(-7.9, 1.5, 9.4, HINGE - 3).fence(0, HINGE + 1.4, 0, 3.4, 20, 0xe0b030);
  b.lamp(0, HINGE + 18, 0, 0.4, 0xff3a22);
  for (const z of [-9, 9]) b.lamp(0, HINGE - 2.4, z, 0.4, 0xffe2b0);
  return b.geometry();
}
/** Points along +Z from its hinge. */
function craneBoom(): BufferGeometry {
  const b = new Builder();
  for (const x of [-1.5, 1.5]) b.box(x, 0, BOOM / 2, 0.5, 1.5, BOOM, ORANGE);
  for (let z = 1; z < BOOM; z += 7) b.box(0, 1.1, z, 3, 0.3, 0.4, ORANGE);
  b.box(0, 0, BOOM, 4, 1.7, 0.7, ORANGE).lamp(0, 2.1, BOOM, 0.3, 0xff3a22);
  for (const z of [BOOM * 0.5, BOOM * 0.94]) b.rod([1.6, 1.4, z], [0.3, 17, -9.5], 0.13, 0x3a4147, 4).rod([-1.6, 1.4, z], [-0.3, 17, -9.5], 0.13, 0x3a4147, 4);
  return b.geometry();
}
/** Box that hangs from a crane, with the crab it hangs on `1` metre of rope above it. */
const load = (): BufferGeometry => new Builder().of(CONTAINER, (b) => b.box(0, -2.6, 0, 12.2, 2.55, 2.45, 0xffffff)).box(0, 0, 0, 12.2, 0.35, 2.3, 0xe0b030).geometry();
const ropes = (): BufferGeometry => {
  const b = new Builder(false);
  for (const x of [-1.2, 1.2]) for (const z of [-0.8, 0.8]) b.rod([x, 0, z], [x, 1, z], 0.05, 0x2b2f31, 3);
  return b.geometry();
};
const strand = (): BufferGeometry => new Builder(false).of(SOFT, (b) => b.rod([0, 0, 0], [0, 0, 1], 1, 0xc9b98e, 5)).geometry();
function boat(): BufferGeometry {
  const b = new Builder();
  b.box(-0.5, -0.5, 0, 7, 1.5, 2.8, 0xffffff, 1).face([new Vector3(3, 1, -1.4), new Vector3(3, 1, 1.4), new Vector3(5.4, 1.15, 0)], new Vector3(3, 0, 0), 0xcfc6b2)
    .face([new Vector3(3, 1, -1.4), new Vector3(5.4, 1.15, 0), new Vector3(3, -0.5, -0.9)], new Vector3(2, 0, 0), 0xffffff).face([new Vector3(3, 1, 1.4), new Vector3(5.4, 1.15, 0), new Vector3(3, -0.5, 0.9)], new Vector3(2, 0, 0), 0xffffff)
    .box(-0.6, 1, 0, 6.4, 0.08, 2.4, 0x8d6a48).box(0.6, 1, 0, 2, 1.8, 1.8, 0xe9e5da, 0.85).box(0.95, 1.8, 0, 1.5, 0.7, 1.86, GLASS, 0.9)
    .rod([-0.8, 1, 0], [-0.8, 5.2, 0], 0.07, 0x8d6a48, 5).rod([-0.8, 2, 0], [-3.4, 4.2, 0], 0.05, 0x8d6a48, 4);
  return b.geometry();
}
function gull(): BufferGeometry {
  const b = new Builder(false);
  const mid = new Vector3(0, -5, 0);
  b.of(SOFT, () => {
    b.ball(0, 0, 0, 0.42, 0.13, 0.13, 0xf2f2ee).ball(0.4, 0.06, 0, 0.13, 0.1, 0.09, 0xf2f2ee);
    for (const s of [-1, 1]) {
      const at = (x: number, z: number): Vector3 => new Vector3(x, 0.04, s * z);
      for (const inside of [mid, new Vector3(0, 5, 0)]) b.face([at(0.22, 0.08), at(-0.18, 0.08), at(-0.08, 0.75), at(0.2, 0.7)], inside, 0xaab2b6).face([at(0.2, 0.7), at(-0.08, 0.75), at(-0.22, 1.35)], inside, 0x59605f);
    }
  });
  return b.geometry();
}

interface Crane { pier: number; nth: number; home: number; out: number; raise: [number, number]; clock: number }

/** Flags, each at the top of a staff, blown by the wind. */
export class Flags {
  readonly mesh: InstancedMesh;
  private n = 0;
  constructor(wind: { x: number; z: number }) {
    const material = outdoors(new MeshLambertMaterial({ side: DoubleSide }), {
      key: 'flag', vertexPars: 'varying vec2 vCloth;', vertex: 'vCloth = uv;', fragmentPars: 'varying vec2 vCloth;',
      shape: /* glsl */ `
        float from = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z;
        transformed.z += uv.x * 0.24 * sin(uClock * 7.0 - uv.x * 7.0 + from) + uv.x * 0.1 * sin(uClock * 4.3 - uv.y * 4.0 + from);
        transformed.y -= uv.x * uv.x * 0.16;`,
      colour: 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.87, 0.83), step(abs(vCloth.y - 0.5), 0.13)) * (0.9 + 0.1 * sin(vCloth.x * 7.0));',
    });
    this.mesh = new InstancedMesh(new PlaneGeometry(1.6, 1, 14, 4).translate(0.8, -0.5, 0), material, MOST.flags);
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, new Color());
    this.turn.setFromUnitVectors(new Vector3(1, 0, 0), new Vector3(wind.x, 0, wind.z).normalize());
  }
  private readonly turn = new Quaternion();
  start(): void { this.n = 0; }
  /** `top` is the top of the staff, `size` the height of the cloth. */
  fly(top: Vector3, size: number, colour: Color): void {
    if (this.n >= MOST.flags) return;
    this.mesh.setMatrixAt(this.n, new Matrix4().compose(top, this.turn, new Vector3(size, size, size)));
    this.mesh.setColorAt(this.n++, colour);
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}

/** Everything that moves in the harbour nearest to the viewer: cranes, ropes, cars, boats, gulls and the beam of the lighthouse. */
export class HarbourView {
  readonly group = new Group();
  private readonly material: Material = modelMaterial(newWear(0.2));
  private readonly parts: Record<'frame' | 'boom' | 'load' | 'wire' | 'rope' | 'car' | 'boat' | 'gull', InstancedMesh>;
  private readonly beams = [lightCone(), lightCone()];
  private cranes: Crane[] = [];
  private paths: { points: Vector3[]; length: number[]; total: number }[] = [];
  private boats: { x: number; z: number; turn: number; size: number }[] = [];
  private port: Port | null = null;
  private top = 30;
  /** Smaller harbours have smaller cranes. */
  private scale = 1;

  constructor() {
    const flap = outdoors(new MeshLambertMaterial({ vertexColors: true }), {
      key: 'gull', shape: 'transformed.y += abs(position.z) * 0.55 * sin(uClock * 9.0 + instanceMatrix[3].y * 3.0) * step(0.0, sin(uClock * 0.9 + instanceMatrix[3].y));',
    });
    const many = (g: BufferGeometry, n: number, shadow = true, material = this.material): InstancedMesh => {
      const mesh = new InstancedMesh(g, material, n);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = shadow;
      this.group.add(mesh);
      return mesh;
    };
    const vehicle = new Builder();
    car(vehicle, 0, 0, 0, 0xffffff);
    vehicle.of(LAMP, () => vehicle.box(-0.6, 0.6, 2.1, 0.3, 0.2, 0.1, 0xfff2d8).box(0.6, 0.6, 2.1, 0.3, 0.2, 0.1, 0xfff2d8).box(-0.6, 0.6, -2.1, 0.3, 0.2, 0.1, 0xff2a1a).box(0.6, 0.6, -2.1, 0.3, 0.2, 0.1, 0xff2a1a));
    this.parts = {
      frame: many(craneFrame(), MOST.cranes), boom: many(craneBoom(), MOST.cranes * 2), load: many(load(), MOST.cranes * 2), wire: many(ropes(), MOST.cranes * 2, false),
      rope: many(strand(), MOST.ropes), car: many(vehicle.geometry(), MOST.cars, false), boat: many(boat(), MOST.boats, false), gull: many(gull(), MOST.gulls, false, flap as Material),
    };
    const colours = (mesh: InstancedMesh, list: readonly number[]): void => { for (let i = 0; i < mesh.instanceMatrix.count; i++) mesh.setColorAt(i, new Color(list[i % list.length]!)); };
    colours(this.parts.load, CONTAINERS);
    colours(this.parts.car, CARS);
    colours(this.parts.boat, [0xf0eee6, 0x2f5f8f, 0xb3361f, 0x3f6a58, 0xe0b030]);
    this.group.add(...this.beams);
    this.group.matrixAutoUpdate = false;
    this.group.visible = false;
  }
  /** Light that is not mirrored in the sea. */
  get glare(): readonly { visible: boolean }[] { return this.beams; }

  /** Moves house to another harbour. */
  settle(port: Port, plan: TownPlan, ground: Ground, frame: Matrix4): void {
    this.port = port;
    this.group.matrix.copy(frame);
    this.group.matrixWorldNeedsUpdate = true;
    const rng = new Rng(900 + port.id);
    this.scale = plan.big ? 1 : 0.72;
    this.cranes = (plan.big ? [3, 2, 2, 1] : [2, 1, 1, 0]).flatMap((n, pier) => Array.from({ length: n }, (_, nth) => {
      const home = 540 - nth * 66 - pier * 9;
      return { pier, nth, home, out: home, raise: [RAISED, RAISED] as [number, number], clock: rng.range(0, 60) };
    }));
    const paint = new Color(PAINTWORK[port.id % PAINTWORK.length]!);
    for (const mesh of [this.parts.frame, this.parts.boom]) {
      for (let i = 0; i < mesh.instanceMatrix.count; i++) mesh.setColorAt(i, paint);
      mesh.instanceColor!.needsUpdate = true;
    }
    this.paths = plan.roads.filter((r) => r.points.length > 5).map((r) => {
      const points = r.points.map((p) => new Vector3(p.x, ground(p.x, p.z) + 0.35, p.z));
      const length = [0];
      for (let i = 1; i < points.length; i++) length.push(length[i - 1]! + points[i]!.distanceTo(points[i - 1]!));
      return { points, length, total: length.at(-1)! };
    });
    this.boats = Array.from({ length: MOST.boats }, (_, i) => {
      const side = i % 2 ? 1 : -1;
      const pier = PIERS[i % 4]!;
      return { x: 62 + 11 * (i >> 2) + rng.range(-1, 1), z: pier + side * (PIER_HALF + 3.2), turn: rng.range(-0.06, 0.06) + (rng.next() < 0.5 ? Math.PI : 0), size: rng.range(0.8, 1.25) };
    });
    this.top = 3 + 1.5 + 24 + 1.6;
  }

  /** `dt` is real time, `time` the clock of the game. */
  update(world: World, dt: number, time: number): void {
    const { port, parts } = this;
    if (!port || !this.group.visible) return;
    const m = new Matrix4();
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    const one = new Vector3(1, 1, 1);
    const docked = world.ships.filter((s) => s.dockedAt === port.id && !s.lost && !s.submerged);
    const lying = docked.map((ship) => {
      const spot = berthSpot(ship.berth ?? 0, ship.spec.beam);
      const at = fromSea(port, ship.position.x, ship.position.z);
      return { ship, spot, at, moored: Math.hypot(at.out - spot.out, at.along - spot.along) < 4 };
    }).filter((l) => l.moored && BERTHS.includes(l.ship.berth ?? 99));

    // ---- Cranes -----------------------------------------------------------------------
    let booms = 0;
    let loads = 0;
    const pace = Math.min(1, dt * 0.6);
    const { scale } = this;
    const size = new Vector3(1, scale, 1);
    const hinge = DECK_HEIGHT + HINGE * scale;
    this.cranes.forEach((crane, i) => {
      const { nth } = crane;
      const mine = lying.filter((l) => l.spot.pier === crane.pier && worth(l.ship)).sort((a, b) => b.ship.spec.length - a.ship.spec.length);
      const long = mine[0]?.ship.spec.length ?? 0;
      const goal = long ? Math.min(553 - nth * 19, 500 + long * [0.3, 0.14, -0.04][nth]!) : crane.home;
      const step = goal - crane.out;
      crane.out += Math.sign(step) * Math.min(Math.abs(step), dt * 4);
      const still = Math.abs(step) < 1;
      parts.frame.setMatrixAt(i, m.compose(new Vector3(crane.out, DECK_HEIGHT, PIERS[crane.pier]!), q.identity(), size));
      [-1, 1].forEach((side, k) => {
        const work = mine.find((l) => l.spot.side === side);
        // Small ships have no room under more than one crane.
        const busy = work !== undefined && still && (nth === 0 || work.ship.spec.length > 70 * nth);
        crane.raise[k]! += ((busy ? 0 : RAISED) - crane.raise[k]!) * pace;
        const lift = crane.raise[k]!;
        q.setFromAxisAngle(up, side > 0 ? 0 : Math.PI).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -lift));
        parts.boom.setMatrixAt(booms++, m.compose(new Vector3(crane.out, hinge, PIERS[crane.pier]! + side * 9.5), q, new Vector3(1, 1, scale)));
        if (!busy || lift > 0.05) return;
        crane.clock += dt;
        // Down on the pier, up, across, down into the ship, and back.
        const t = ((crane.clock + 13 * k) % 36) / 36;
        const ease = (a: number, b: number): number => { const s = Math.max(0, Math.min(1, (t - a) / (b - a))); return s * s * (3 - 2 * s); };
        const over = ease(0.18, 0.38) - ease(0.68, 0.88);
        const low = 1 - ease(0.06, 0.2) + ease(0.36, 0.52) - ease(0.56, 0.7) + ease(0.88, 1);
        const { beam, freeboard } = work.ship.spec;
        const reach = PIER_HALF + 2.5 + beam * (0.3 + 0.4 * ((Math.floor(crane.clock / 36) * 0.37) % 1));
        const floor = over > 0.5 ? work.ship.position.y + freeboard + (long > 250 ? 22 : long > 120 ? 13 : 5) - 2 : 3;
        const high = hinge - 4;
        const y = high - low * Math.max(0, high - floor);
        const z = PIERS[crane.pier]! + side * (5.5 + (reach - 5.5) * over);
        const full = t < 0.55;
        parts.wire.setMatrixAt(loads, m.compose(new Vector3(crane.out, y, z), q.identity(), new Vector3(1, hinge - y, 1)));
        parts.load.setMatrixAt(loads++, m.compose(new Vector3(crane.out, y, z), q, full ? one : new Vector3(1, 0.13, 1)));
      });
    });
    parts.frame.count = this.cranes.length;
    parts.boom.count = booms;
    parts.load.count = parts.wire.count = loads;

    // ---- Mooring ropes ----------------------------------------------------------------
    let n = 0;
    const inverse = this.group.matrix.clone().invert();
    for (const { ship, spot } of lying) {
      const { length, beam, freeboard } = ship.spec;
      for (const end of [-1, 1]) for (const [x, run] of [[0.455, 14], [0.4, -22]] as const) {
        const aboard = ship.toWorld(vec(end * x * length, ship.spec.submarine ? 2 : freeboard + 0.3, -spot.side * beam * (end > 0 ? 0.1 : 0.34)));
        const from = new Vector3(aboard.x, aboard.y, aboard.z).applyMatrix4(inverse);
        const to = new Vector3(Math.min(561, from.x + end * run), DECK_HEIGHT + 0.5, PIERS[spot.pier]! + spot.side * (PIER_HALF - 0.9));
        const sag = 0.03 * from.distanceTo(to);
        const at = (t: number): Vector3 => new Vector3().lerpVectors(from, to, t).setY(from.y + (to.y - from.y) * t - 4 * sag * t * (1 - t));
        for (let i = 0; i < ROPE_PARTS && n < MOST.ropes; i++) {
          const [a, b] = [at(i / ROPE_PARTS), at((i + 1) / ROPE_PARTS)];
          const l = a.distanceTo(b);
          parts.rope.setMatrixAt(n++, m.compose(a, q.setFromUnitVectors(new Vector3(0, 0, 1), b.sub(a).normalize()), new Vector3(0.09, 0.09, l * 1.02)));
        }
      }
    }
    parts.rope.count = n;

    // ---- Cars, boats and gulls ----------------------------------------------------------
    const clock = AIR.uClock.value;
    let cars = 0;
    for (let i = 0; i < MOST.cars && this.paths.length; i++) {
      const path = this.paths[i % this.paths.length]!;
      const way = (clock * (8 + (i % 5)) + i * 97) % (2 * path.total);
      const back = way > path.total;
      const s = back ? 2 * path.total - way : way;
      let k = 1;
      while (k < path.length.length - 1 && path.length[k]! < s) k++;
      const [a, b] = [path.points[k - 1]!, path.points[k]!];
      const along = b.clone().sub(a).normalize().multiplyScalar(back ? -1 : 1);
      const p = new Vector3().lerpVectors(a, b, (s - path.length[k - 1]!) / (path.length[k]! - path.length[k - 1]!));
      p.x -= along.z * 1.7;
      p.z += along.x * 1.7;
      parts.car.setMatrixAt(cars++, m.compose(p, q.setFromUnitVectors(new Vector3(0, 0, 1), along), one));
    }
    parts.car.count = cars;
    this.boats.forEach((b, i) => {
      const y = 0.25 * Math.sin(time * 1.1 + i * 2) + 0.1;
      q.setFromAxisAngle(up, b.turn).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.06 * Math.sin(time * 1.5 + i)));
      parts.boat.setMatrixAt(i, m.compose(new Vector3(b.x, y, b.z), q, new Vector3(b.size, b.size, b.size)));
    });
    for (let i = 0; i < MOST.gulls; i++) {
      // Wide slow circles over the piers, some low over the water
      const r = 26 + ((i * 37) % 60);
      const a = (clock * 9) / r + i * 2.4;
      const [cx, cz] = [180 + ((i * 131) % 380), -330 + ((i * 197) % 660)];
      const heading = -a - Math.PI / 2;
      q.setFromAxisAngle(up, heading).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.35));
      parts.gull.setMatrixAt(i, m.compose(new Vector3(cx + r * Math.cos(a), 16 + ((i * 53) % 40) + 4 * Math.sin(clock * 0.3 + i), cz + r * Math.sin(a)), q, new Vector3(1.25, 1.25, 1.25)));
    }
    parts.gull.visible = AIR.uNight.value < 0.7 && AIR.uWet.value < 0.5;
    for (const mesh of Object.values(parts)) mesh.instanceMatrix.needsUpdate = true;

    const end = BREAKWATER.at(-1)!;
    const turn = clock * 0.5;
    this.beams.forEach((beam, i) => {
      beam.visible = AIR.uNight.value > 0.05;
      const a = turn + i * Math.PI;
      beam.position.set(end.out, this.top, end.along);
      beam.quaternion.setFromUnitVectors(up, new Vector3(Math.cos(a), 0.01, Math.sin(a)).normalize());
      beam.scale.set(16, 420, 16);
    });
  }
}
const worth = (ship: Ship): boolean => !S.armed(ship.spec) && !ship.spec.submarine && !ship.spec.work && !NO_CRANE.has(ship.spec);
