import { Color, CylinderGeometry, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Scene, Vector3, type Object3D } from 'three';
import type { PlantKind } from '../sim/estate';
import { HARBOUR_RADIUS, type Land, type Port } from '../sim/land';
import type { WaveField } from '../sim/waves';
import type { World } from '../sim/world';
import { Builder } from './builder';
import { Forest, type Tree } from './forest';
import { AIR } from './glsl';
import { layWays } from './landUse';
import { Flags, HarbourView } from './harbourView';
import { flash, type Lamp } from './lamps';
import { modelMaterial, newWear, outdoors } from './material';
import { PAINTS } from './paints';
import { WIND } from './weatherView';
import { Terrain, groundHeight, shoreMap } from './terrain';
import { LIGHT, layTown, planTown, posts, type Ground, type TownPlan } from './town';
import type { Smoke } from './yards';

const BUOYS = 10;
const LAMPLIGHT = new Color(1, 0.66, 0.34);
const BEACON = new Color(1, 0.86, 0.62);
/** A town is drawn in every detail within this distance of its quay. */
const CLOSE = 2600;
/** Triangles in one piece of a detailed town. Smaller pieces spread the work over more frames. */
const PIECE = 24000;
/** Milliseconds a frame may spend on building. */
const WORK = 2;

interface Town {
  port: Port;
  plan: TownPlan;
  ground: Ground;
  /** From the town's own frame, x out to sea and z along the shore, to the world. */
  frame: Matrix4;
  simple: Mesh;
  plants: string;
  lamps: Lamp[];
  smoke: Smoke[];
}

/** Ground, trees, towns, factories, quays and harbour buoys. Built from the simulation's terrain, and again where it changes. */
export class LandView {
  private readonly buoys = new InstancedMesh(
    new CylinderGeometry(0.5, 2, 6, 8).translate(0, 2, 0), outdoors(new MeshLambertMaterial({ color: 0xc8402a })), BUOYS);

  private readonly land: Land;
  readonly forest: Forest;
  /** Whether the nearest town is drawn in every detail. */
  detailed = true;
  readonly flags = new Flags(WIND);
  private readonly harbour = new HarbourView();
  private readonly terrain: Terrain;
  private readonly material = modelMaterial(newWear(0.35));
  private readonly towns: Town[] = [];
  /** The town that is, or is being, drawn in detail. */
  private near: { town: Town; pieces: Mesh[]; work: Generator<void> | null; builder: Builder } | null = null;
  private drawn: number;
  private laid: number;
  private seen: Vector3 | null = null;

  constructor(private readonly scene: Scene, private readonly world: World) {
    this.land = world.land!;
    this.terrain = new Terrain(this.land, layWays(this.land));
    this.forest = new Forest(this.land);
    for (const port of this.land.ports) this.lay(port);
    this.forest.plant(this.townTrees());
    this.buoys.frustumCulled = false;
    scene.add(this.terrain.group, this.forest.group, this.buoys, this.harbour.group, this.flags.mesh);
    this.drawn = world.estate!.revision;
    this.laid = this.size;
  }

  private get size(): number { return 100 * this.land.islands.length + this.land.ports.length; }
  /** Lamps along every quay, and the lighthouse, which flashes. */
  get lamps(): Lamp[] {
    // No two lighthouses flash together.
    for (const t of this.towns) Object.assign(t.lamps.at(-1)!, { power: 50 + 260 * flash(AIR.uClock.value + 2.6 * t.port.id) });
    return this.towns.flatMap((t) => t.lamps);
  }
  /** Chimneys of the town nearest to the viewer, in the world. */
  get chimneys(): readonly Smoke[] { return this.near?.town.smoke ?? []; }
  /** Things that do not show in the sea. */
  get unmirrored(): Object3D[] { return [this.flags.mesh]; }

  private place(mesh: Mesh, frame: Matrix4): Mesh {
    mesh.applyMatrix4(frame);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }
  private lay(port: Port): void {
    const old = this.towns[port.id];
    const kinds: PlantKind[] = this.world.estate!.plantsAt(port.id).map((p) => p.kind);
    const plants = `${kinds.join()} ${port.maxLength}`;
    if (old?.plants === plants) return;
    if (old) { this.scene.remove(old.simple); old.simple.geometry.dispose(); }
    if (this.near?.town === old) this.forget();
    const { seaward, quay } = port;
    const frame = new Matrix4().makeBasis(new Vector3(seaward.x, 0, seaward.z), new Vector3(0, 1, 0), new Vector3(-seaward.z, 0, seaward.x)).setPosition(quay.x, 0, quay.z);
    const ground: Ground = (x, z) => groundHeight(this.land, quay.x + seaward.x * x - seaward.z * z, quay.z + seaward.z * x + seaward.x * z);
    const plan = planTown(port, kinds, ground);
    const b = new Builder(false);
    const smoke: Smoke[] = [];
    for (const _ of layTown(b, port, plan, ground, smoke));
    const world = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z).applyMatrix4(frame);
    const lamps: Lamp[] = posts(plan.length).map((z) => ({ at: world(20, 19, z), colour: LAMPLIGHT, power: 130 }));
    lamps.push({ at: world(LIGHT.x, LIGHT.y, LIGHT.z), colour: BEACON, power: 110, haze: 3 });
    this.towns[port.id] = {
      port, plan, ground, frame, plants, lamps, simple: this.place(new Mesh(b.geometry(), this.material), frame),
      smoke: smoke.map((s) => ({ ...world(s.x, s.y, s.z), strength: s.strength })),
    };
  }

  private townTrees(): Tree[] {
    const p = new Vector3();
    return this.towns.flatMap((t) => t.plan.trees.map(({ x, z, size }) => { p.set(x, 0, z).applyMatrix4(t.frame); return { x: p.x, z: p.z, size }; }));
  }

  private forget(): void {
    if (!this.near) return;
    for (const m of this.near.pieces) { this.scene.remove(m); m.geometry.dispose(); }
    this.near.town.simple.visible = true;
    this.near = null;
  }

  /** Builds the nearest town in detail, a little in every frame, and shows it once it is whole. */
  private attend(port: Port, away: number): void {
    const town = this.towns[port.id]!;
    if (this.near && (this.near.town !== town || !this.detailed || away > CLOSE * 1.3)) this.forget();
    this.harbour.group.visible = away < CLOSE * 1.3;
    if (this.harbour.group.visible && this.settled !== town) { this.settled = town; this.harbour.settle(port, town.plan, town.ground, town.frame); }
    if (!this.near) {
      if (!this.detailed || away > CLOSE) return;
      const builder = new Builder(true);
      this.near = { town, pieces: [], builder, work: layTown(builder, port, town.plan, town.ground, []) };
    }
    const { near } = this;
    const { work } = near;
    if (!work) return;
    const until = performance.now() + WORK;
    const finish = (): void => {
      const mesh = this.place(new Mesh(near.builder.take(), this.material), town.frame);
      // The quays and piers, where ships lie. Shadows further inland are not seen.
      mesh.castShadow = near.pieces.length < 5;
      mesh.visible = false;
      near.pieces.push(mesh);
    };
    while (performance.now() < until) {
      const done = work.next().done;
      if (done) near.work = null;
      if (!done && near.builder.triangles < PIECE) continue;
      finish();
      if (!done) return;
      for (const m of near.pieces) m.visible = true;
      town.simple.visible = false;
      return;
    }
  }
  private settled: Town | null = null;

  /** Simple towns will do for a reflection. */
  simplify(on: boolean): void {
    if (!this.near || this.near.work) return;
    for (const m of this.near.pieces) m.visible = !on;
    this.near.town.simple.visible = on;
  }

  /** Catch up with what has been built. */
  private rebuild(): void {
    this.drawn = this.world.estate!.revision;
    for (const port of this.land.ports) this.lay(port);
    if (this.laid === this.size) return;
    // New islands, or a new town that levels the ground around it.
    this.laid = this.size;
    AIR.uShore.value!.dispose();
    AIR.uShore.value = shoreMap(this.land);
    this.terrain.reset(layWays(this.land));
    this.seen = null;
    this.forest.plant(this.townTrees());
  }

  /** One ring of buoys serves every port: it marks the nearest harbour. */
  update(waves: WaveField, time: number, viewer: Vector3, dt: number): void {
    if (this.drawn !== this.world.estate!.revision) this.rebuild();
    // All at once at the start and after a long jump, when there is nothing to disturb; otherwise bit by bit.
    const jump = !this.seen || this.seen.distanceTo(viewer) > 1500;
    this.terrain.update(viewer, jump ? 1e6 : 1);
    this.seen = viewer.clone();
    this.forest.update(viewer, jump);
    const away = (p: Port): number => Math.hypot(p.centre.x - viewer.x, p.centre.z - viewer.z);
    const port = this.land.ports.reduce((a, b) => (away(b) < away(a) ? b : a));
    this.attend(port, away(port));
    this.harbour.update(this.world, dt, time);
    if (this.harbour.group.visible && this.world.estate!.ownsHarbour(port.id)) {
      const colour = new Color(PAINTS[this.world.mine[0]?.paint ?? 0]?.colour ?? 0x1f3f66);
      const { frame } = this.towns[port.id]!;
      for (const z of [-60, 0, 60]) this.flags.fly(new Vector3(31, 20, z).applyMatrix4(frame), 3.4, colour);
    }
    const near = away(port) < 6000;
    this.buoys.visible = near;
    if (!near) return;
    const m = new Matrix4();
    for (let i = 0; i < BUOYS; i++) {
      const a = (i / BUOYS) * 2 * Math.PI;
      const x = port.centre.x + Math.cos(a) * HARBOUR_RADIUS;
      const z = port.centre.z + Math.sin(a) * HARBOUR_RADIUS;
      this.buoys.setMatrixAt(i, m.makeTranslation(x, waves.sample(x, z, time).height, z));
    }
    this.buoys.instanceMatrix.needsUpdate = true;
  }
}
