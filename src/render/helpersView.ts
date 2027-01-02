import { BoxGeometry, BufferGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type Scene } from 'three';
import { vec } from '../sim/math';
import type { Ship } from '../sim/ship';
import type { ShipSpec } from '../sim/shipSpec';
import type { World } from '../sim/world';
import { Builder, GLASS } from './builder';
import { DECK, METAL, SOFT, modelMaterial, newWear } from './material';
import { DARK, GREY, LIGHT, YELLOW, slab } from './shipParts';
import { JET_PADS } from './newWarships';
import { HELIPADS } from './warships';

const HUNTER_PAD: readonly (readonly [number, number])[] = [[-48, 0]];
const padsOf = (spec: ShipSpec): typeof HELIPADS => (spec.jets ? JET_PADS : spec.helicopters === 1 ? HUNTER_PAD : HELIPADS);
const MOST_MINES = 24;
const ROPE_PARTS = 16;
const MOST_ROPES = 8;

function body(): BufferGeometry {
  const b = new Builder();
  b.ball(1.6, 1.9, 0, 3.6, 1.35, 1.25, LIGHT).box(0.4, 0.75, 0, 5.4, 2.3, 2.3, LIGHT, 0.86).ball(3.4, 1.9, 0, 1.95, 1.05, 1.08, GLASS);
  b.rod([-2, 2.3, 0], [-8.8, 2.9, 0], 0.42, LIGHT, 12).box(-9, 2.7, 0, 1.1, 2.6, 0.22, LIGHT, 0.8).box(-8.2, 2.7, 0, 1, 0.14, 3, GREY);
  b.box(-0.3, 3, 0, 3.6, 0.9, 1.5, GREY, 0.8).post(0, 3.8, 0, 0.7, 0.2, 0.16, DARK);
  for (const side of [-1, 1]) {
    b.box(-0.2, 1.3, side * 1.17, 1.9, 1.3, 0.1, DARK).box(0.2, 0.55, side * 1.5, 2.4, 0.3, 0.8, GREY);
    b.rod([1.9, 0.9, side * 0.9], [2, 0.25, side * 1.2], 0.09, DARK, 6).of(SOFT, () => b.ball(2, 0.25, side * 1.2, 0.27, 0.27, 0.14, 0x17191a).ball(-1.8, 0.25, side * 1.3, 0.27, 0.27, 0.14, 0x17191a));
    b.rod([-1.8, 1, side * 1], [-1.8, 0.25, side * 1.3], 0.09, DARK, 6);
  }
  b.lamp(-9.4, 5.2, 0, 0.12, 0xff2a1a).lamp(0.5, 0.6, 0, 0.12, 0xfff2d8);
  // Small rotor at the tail, always shown as a disc
  b.rod([-9.2, 4.6, 0.3], [-9.2, 4.6, 0.36], 1.1, 0x3a4147, 20);
  return b.geometry();
}
/** A grey strike jet, nose along +X, standing on its wheels at y = 0. */
function jet(): BufferGeometry {
  const b = new Builder();
  const grey = 0x8a949b;
  const pale = 0x9ea8ae;
  b.ball(4.2, 2, 0, 4.4, 0.72, 0.68, grey).box(-1.2, 1.35, 0, 9, 1.35, 2.3, grey, 0.8).ball(3.4, 2.65, 0, 1.7, 0.62, 0.5, GLASS);
  b.rod([8.3, 2, 0], [9.2, 2, 0], 0.07, DARK, 5);
  for (const s of [-1, 1]) {
    slab(b, s > 0 ? [[2.2, 1], [-1.6, 5.4], [-3.6, 5.4], [-3.4, 1]] : [[-3.4, -1], [-3.6, -5.4], [-1.6, -5.4], [2.2, -1]], 1.9, 2.05, pale, pale);
    slab(b, s > 0 ? [[-4.4, 0.9], [-6.4, 3], [-7.5, 3], [-6.6, 0.9]] : [[-6.6, -0.9], [-7.5, -3], [-6.4, -3], [-4.4, -0.9]], 1.95, 2.05, pale, pale);
    b.add(new BoxGeometry(2.1, 2.5, 0.14), grey, new Matrix4().makeRotationX(s * 0.35).setPosition(-5.2, 3.5, s * 1.25));
    b.of(METAL, () => b.rod([-5.4, 2, s * 0.55], [-7.1, 2, s * 0.55], 0.5, 0x2a2d2f, 14)).box(1.2, 1.35, s * 1.15, 2, 0.95, 0.5, DARK, 0.9);
    b.rod([-1, 1.4, s * 1.1], [-1.1, 0.35, s * 1.4], 0.09, DARK, 6).of(SOFT, () => b.ball(-1.1, 0.36, s * 1.4, 0.36, 0.36, 0.16, 0x17191a));
    b.rod([-3.8, 2, s * 5.45], [-1.2, 2, s * 5.45], 0.08, 0xd9dcd8, 6);
  }
  b.rod([4.6, 1.5, 0], [4.7, 0.3, 0], 0.08, DARK, 6).of(SOFT, () => b.ball(4.7, 0.3, 0, 0.3, 0.3, 0.14, 0x17191a));
  b.lamp(-1.8, 2, 5.5, 0.1, 0x1aff5a).lamp(-1.8, 2, -5.5, 0.1, 0xff2a1a);
  return b.geometry();
}
const jetLoad = (): BufferGeometry => new Builder().of(METAL, (b) => b.barrel(-1.9, 1.05, 0, 3.4, 0.2, 0xd9dcd8, 0.7).box(-1.6, 0.98, 0, 0.5, 0.14, 1, GREY)).geometry();
/** A round mine with horns, just awash. */
function mine(): BufferGeometry {
  const b = new Builder();
  b.of(SOFT, () => b.ball(0, 0, 0, 1, 1, 1, 0x3b4143));
  for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; b.rod([0.55 * Math.cos(a), 0.75, 0.55 * Math.sin(a)], [0.78 * Math.cos(a), 1.12, 0.78 * Math.sin(a)], 0.08, 0xb9412c, 5); }
  return b.geometry();
}
function torpedo(): BufferGeometry {
  return new Builder().of(METAL, (b) => b.barrel(-1.4, 0.55, 1.55, 2.9, 0.16, YELLOW, 1)).geometry();
}
function rotor(): BufferGeometry {
  const b = new Builder();
  b.post(0, -0.1, 0, 0.3, 0.35, 0.3, DARK);
  for (let i = 0; i < 4; i++) b.of(SOFT, () => b.add(new CylinderGeometry(0.05, 0.05, 0.1, 3), DARK).rod([0, 0, 0], [6.6 * Math.cos((i * Math.PI) / 2), 0.05, 6.6 * Math.sin((i * Math.PI) / 2)], 0.13, 0x2b3033, 4));
  return b.geometry();
}
/** One piece of rope, a metre long and a metre thick until it is fitted. */
const strand = (): BufferGeometry => new Builder().of(SOFT, (b) => b.rod([0, 0, 0], [0, 0, 1], 1, 0xc9b98e, 6)).geometry();
function buoy(): BufferGeometry {
  const b = new Builder();
  b.of(DECK, () => b.post(0, -1, 0, 2, 2.2, 2.2, 0xe0a030)).lattice([0, 1, 0], [0, 6, 0], 2, 0.8, 0xe0a030, 0.1).lamp(0, 6.6, 0, 0.45, 0xffd060)
    .rod([-0.9, 5.6, -0.9], [0.9, 7.6, 0.9], 0.13, DARK, 4).rod([-0.9, 7.6, -0.9], [0.9, 5.6, 0.9], 0.13, DARK, 4);
  return b.geometry();
}

interface Machine { group: Group; body: Mesh; rotor: Mesh; load: Mesh }

/** Helicopters, tow ropes and supply hoses, and the buoys over wrecks. */
export class HelpersView {
  private readonly shapes = { body: body(), rotor: rotor(), torpedo: torpedo(), buoy: buoy(), jet: jet(), jetLoad: jetLoad() };
  private readonly material = modelMaterial(newWear(0.15));
  private readonly machines: Machine[] = [];
  private readonly ropes: InstancedMesh;
  private readonly buoys: Mesh[] = [];
  private readonly mines: InstancedMesh;

  constructor(private readonly scene: Scene, private readonly world: World) {
    this.ropes = new InstancedMesh(strand(), this.material, ROPE_PARTS * MOST_ROPES);
    this.ropes.frustumCulled = false;
    this.mines = new InstancedMesh(mine(), this.material, MOST_MINES);
    this.mines.frustumCulled = false;
    scene.add(this.ropes, this.mines);
  }

  private mesh(geometry: BufferGeometry, to: Group | Scene): Mesh {
    const mesh = new Mesh(geometry, this.material);
    mesh.castShadow = mesh.receiveShadow = true;
    to.add(mesh);
    return mesh;
  }
  private machine(i: number, jets: boolean): Machine {
    let m = this.machines[i];
    if (!m) {
      const group = new Group();
      const fuselage = this.mesh(this.shapes.body, group);
      const spinning = this.mesh(this.shapes.rotor, group);
      spinning.position.y = 4.5;
      this.machines.push(m = { group, body: fuselage, rotor: spinning, load: this.mesh(this.shapes.torpedo, group) });
      this.scene.add(group);
    }
    m.group.visible = true;
    m.body.geometry = jets ? this.shapes.jet : this.shapes.body;
    m.load.geometry = jets ? this.shapes.jetLoad : this.shapes.torpedo;
    m.rotor.visible = !jets;
    return m;
  }

  update(groupOf: (ship: Ship) => Group, alpha: number, dt: number, eye: Vector3, time: number): void {
    const { world } = this;
    for (const m of this.machines) m.group.visible = false;
    let n = 0;
    const local = new Matrix4();
    for (const h of world.air.aloft) {
      const at = new Vector3().lerpVectors(h.prevPosition as Vector3, h.position as Vector3, alpha);
      if (at.distanceTo(eye) > 7000) continue;
      const jets = world.ships.find((s) => s.id === h.homeId)?.spec.jets ?? false;
      const { group, rotor, load } = this.machine(n++, jets);
      group.position.copy(at);
      // Nose down when fast. The model points along +X, and a heading of 0 is north.
      group.rotation.set(0, Math.PI / 2 - h.heading, jets ? 0.05 : -0.0018 * h.speed, 'YXZ');
      rotor.rotation.y += dt * 27;
      load.visible = h.armed;
    }
    for (const ship of world.ships) {
      if (!ship.spec.helicopters || ship.lost) continue;
      const home = groupOf(ship);
      if (home.position.distanceTo(eye) > 2500) continue;
      const c = ship.centreOfGravity;
      const parked = ship.spec.helicopters - world.air.from(ship).length;
      for (let i = 0; i < parked; i++) {
        const [x, z] = padsOf(ship.spec)[i]!;
        const { group, rotor, load } = this.machine(n++, ship.spec.jets ?? false);
        home.updateMatrix();
        local.makeTranslation(x - c.x, ship.spec.freeboard + 0.5 - c.y, z - c.z).premultiply(home.matrix);
        local.decompose(group.position, group.quaternion, group.scale);
        rotor.rotation.y = 0.5;
        load.visible = false;
      }
    }

    let k = 0;
    const tie = (from: Vector3, to: Vector3, sag: number, thick: number): void => {
      if (k >= ROPE_PARTS * MOST_ROPES) return;
      const drop = 4 * sag * from.distanceTo(to);
      const at = (t: number): Vector3 => new Vector3().lerpVectors(from, to, t).setY(from.y + (to.y - from.y) * t - drop * t * (1 - t));
      for (let i = 0; i < ROPE_PARTS; i++) {
        const [a, b] = [at(i / ROPE_PARTS), at((i + 1) / ROPE_PARTS)];
        const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), b.clone().sub(a).normalize());
        this.ropes.setMatrixAt(k++, local.compose(a, turn, new Vector3(thick, thick, a.distanceTo(b) * 1.02)));
      }
    };
    for (const ship of world.mine) {
      if (ship.lost) continue;
      const other = world.mine.find((s) => s.id === (ship.tow?.by ?? ship.tendedBy));
      if (!other || groupOf(ship).position.distanceTo(eye) > 2500) continue;
      const place = (s: Ship, x: number, y: number, z: number): Vector3 => {
        const c = s.centreOfGravity;
        const g = groupOf(s);
        return new Vector3(x - c.x, y - c.y, z - c.z).applyQuaternion(g.quaternion).add(g.position);
      };
      if (!ship.tow && other.spec.work !== 'supply') {
        // Two lines between a helper and the ship it works on
        for (const x of [-0.12, 0.14]) { const from = place(other, x * other.spec.length, other.spec.freeboard + 2, 0); const to = place(ship, x * ship.spec.length, ship.spec.freeboard + 1, 0); if (from.distanceTo(to) < 330) tie(from, to, 0.04, 0.14); }
      } else if (ship.tow) tie(place(other, -10, other.spec.freeboard + 1.3, 0), place(ship, ship.spec.length * 0.47, ship.spec.freeboard + 0.8, 0), 0.035, 0.16);
      else {
        const right = { x: -other.forward.z, z: other.forward.x };
        const side = (ship.position.x - other.position.x) * right.x + (ship.position.z - other.position.z) * right.z > 0 ? 1 : -1;
        for (const x of [-4, 19]) {
          const from = place(other, x, other.spec.freeboard + 13.4, side * 13.8);
          const to = place(ship, clampTo(x, ship.spec.length * 0.2), ship.spec.freeboard + 1.5, (-side * ship.spec.beam) / 2.2);
          if (from.distanceTo(to) < 330) tie(from, to, 0.06, 0.14);
        }
      }
    }

    this.ropes.count = k;
    this.ropes.visible = k > 0;
    this.ropes.instanceMatrix.needsUpdate = true;

    const near = world.mines.list.filter((o) => Math.hypot(o.x - eye.x, o.z - eye.z) < 2500).slice(0, MOST_MINES);
    near.forEach((o, i) => this.mines.setMatrixAt(i, local.makeTranslation(o.x, world.waves.sample(o.x, o.z, time).height - 0.55, o.z)));
    this.mines.count = near.length;
    this.mines.visible = near.length > 0;
    this.mines.instanceMatrix.needsUpdate = true;

    const wrecks = (world.support?.wrecks ?? []).filter((w) => Math.hypot(w.x - eye.x, w.z - eye.z) < 5000);
    for (const b of this.buoys) b.visible = false;
    wrecks.forEach((w, i) => {
      const mesh = this.buoys[i] ?? (this.buoys[i] = this.mesh(this.shapes.buoy, this.scene));
      const wave = world.waves.sample(w.x, w.z, time);
      mesh.visible = true;
      mesh.position.copy(vec(w.x, wave.height, w.z) as Vector3);
      mesh.rotation.set(Math.sin(time * 1.3 + i) * 0.1, 0, Math.cos(time * 1.1) * 0.1);
    });
  }
}
const clampTo = (v: number, most: number): number => Math.max(-most, Math.min(most, v));
