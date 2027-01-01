import {
  BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, InstancedMesh, Matrix4, Mesh,
  MeshLambertMaterial, Quaternion, Scene, Vector3, type Material,
} from 'three';
import type { PlantKind } from '../sim/estate';
import { HARBOUR_RADIUS, type Land, type Port } from '../sim/land';
import { Rng } from '../sim/math';
import type { WaveField } from '../sim/waves';
import type { World } from '../sim/world';
import { Builder } from './shipModel';

const CELL = 75;
const BUOYS = 10;

const SAND = new Color(0xc2ad7f);
const GRASS = new Color(0x6d8a45);
const FOREST = new Color(0x3c5c34);
const ROCK = new Color(0x77736a);

/** Ground, trees, towns, factories, quays and harbour buoys. Built from the simulation's terrain, and again where it changes. */
export class LandView {
  private readonly buoys = new InstancedMesh(
    new CylinderGeometry(0.5, 2, 6, 8).translate(0, 2, 0), new MeshLambertMaterial({ color: 0xc8402a }), BUOYS);

  private readonly land: Land;
  private readonly grounds: Mesh[] = [];
  private readonly towns: { mesh: Mesh; plants: string }[] = [];
  private trees: InstancedMesh;
  private readonly soil = new MeshLambertMaterial({ vertexColors: true });
  private drawn: number;

  constructor(private readonly scene: Scene, private readonly world: World) {
    this.land = world.land!;
    this.land.islands.forEach((_, i) => this.layGround(i));
    for (const port of this.land.ports) this.layTown(port);
    this.trees = this.forest();
    this.buoys.frustumCulled = false;
    scene.add(this.trees, this.buoys);
    this.drawn = world.estate!.revision;
  }

  private layGround(index: number): void {
    const old = this.grounds[index];
    if (old) { this.scene.remove(old); old.geometry.dispose(); }
    const mesh = new Mesh(this.terrain(this.land.islands[index]!), this.soil);
    mesh.matrixAutoUpdate = false;
    this.grounds[index] = mesh;
    this.scene.add(mesh);
  }
  private plantsAt(port: Port): PlantKind[] { return this.world.estate!.plantsAt(port.id).map((p) => p.kind); }
  private layTown(port: Port): void {
    const old = this.towns[port.id];
    const plants = this.plantsAt(port).join();
    if (old?.plants === plants) return;
    if (old) { this.scene.remove(old.mesh); old.mesh.geometry.dispose(); (old.mesh.material as Material).dispose(); }
    const mesh = this.town(port);
    this.towns[port.id] = { mesh, plants };
    this.scene.add(mesh);
  }

  /** Catch up with what has been built. */
  private rebuild(): void {
    this.drawn = this.world.estate!.revision;
    const islands = this.grounds.length;
    for (let i = islands; i < this.land.islands.length; i++) this.layGround(i);
    // A new town levels the ground around it.
    for (const port of this.land.ports.slice(this.towns.length)) if (port.island < islands) this.layGround(port.island);
    for (const port of this.land.ports) this.layTown(port);
    this.scene.remove(this.trees);
    this.trees.dispose();
    this.trees.geometry.dispose();
    this.trees = this.forest();
    this.scene.add(this.trees);
  }

  private terrain(island: Land['islands'][number]): BufferGeometry {
    const reach = 1.32;
    const nx = Math.ceil((2 * reach * island.rx) / CELL);
    const nz = Math.ceil((2 * reach * island.rz) / CELL);
    const positions = new Float32Array((nx + 1) * (nz + 1) * 3);
    const colors = new Float32Array(positions.length);
    const c = new Color();
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const x = island.x + (i - nx / 2) * CELL;
        const z = island.z + (j - nz / 2) * CELL;
        const h = this.land.height(x, z);
        const e = 12;
        const steep = Math.hypot(this.land.height(x + e, z) - h, this.land.height(x, z + e) - h) / e;
        const mottle = Math.sin(x * 0.013 + Math.sin(z * 0.011) * 2) * 0.5 + 0.5;
        c.copy(SAND).lerp(GRASS, Math.min(1, Math.max(0, (h - 3.2) / 2)))
          .lerp(FOREST, Math.min(1, Math.max(0, (h - 20) / 50)) * (0.55 + 0.45 * mottle))
          .lerp(ROCK, Math.min(1, Math.max(0, (steep - 0.42) * 4, (h - 260) / 90)));
        const o = (j * (nx + 1) + i) * 3;
        positions.set([x, h, z], o);
        colors.set([c.r, c.g, c.b], o);
      }
    }
    const index: number[] = [];
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i;
        const quad = [a, a + 1, a + nx + 1, a + nx + 2];
        // Sea bed well below the waves is never seen.
        if (quad.every((v) => positions[v * 3 + 1]! < -9)) continue;
        index.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(positions, 3));
    g.setAttribute('color', new BufferAttribute(colors, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  }

  private forest(): InstancedMesh {
    const rng = new Rng(21);
    const places: Matrix4[] = [];
    const up = new Vector3(0, 1, 0);
    for (let n = 0; n < 16000 && places.length < 3500; n++) {
      const island = this.land.islands[Math.floor(rng.next() * this.land.islands.length)]!;
      const x = island.x + rng.range(-1, 1) * island.rx;
      const z = island.z + rng.range(-1, 1) * island.rz;
      // Near the coast only: that is where a ship can see single trees.
      const shore = -this.land.shoreDistance(x, z);
      const h = this.land.height(x, z);
      if (shore < 90 || shore > 900 || h < 8 || h > 230) continue;
      const s = rng.range(0.8, 1.7);
      places.push(new Matrix4().compose(new Vector3(x, h - 1, z),
        new Quaternion().setFromAxisAngle(up, rng.range(0, 6.3)), new Vector3(s, s * rng.range(0.9, 1.3), s)));
    }
    const mesh = new InstancedMesh(new ConeGeometry(6, 19, 6, 1, true).translate(0, 9.5, 0),
      new MeshLambertMaterial({ color: 0x3f6138 }), places.length);
    places.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.computeBoundingSphere();
    return mesh;
  }

  /** Built with +X out to sea and +Z along the shore, then turned into place. */
  private town(port: Port): Mesh {
    const rng = new Rng(100 + port.id);
    const b = new Builder();
    const { seaward, quay } = port;
    const groundAt = (x: number, z: number): number =>
      this.land.height(quay.x + seaward.x * x - seaward.z * z, quay.z + seaward.z * x + seaward.x * z);
    const big = port.maxLength > 250;
    const length = big ? 460 : port.maxLength > 150 ? 320 : 200;
    b.box(0, -14, 0, 70, 18, length, 0x8f8d86).box(0, 3.9, 0, 66, 0.25, length - 6, 0x6b6c69);
    // Cranes on the quay
    const cranes = big ? 4 : 2;
    for (let i = 0; i < cranes; i++) {
      const z = (i - (cranes - 1) / 2) * (length / (cranes + 0.5));
      const colour = 0xd07a26;
      for (const dz of [-9, 9]) for (const x of [6, 26]) b.box(x, 4, z + dz, 1.6, 30, 1.6, colour);
      b.box(18, 34, z, 64, 2.6, 4, colour).box(8, 36, z, 9, 5, 7, 0xe5e2d8).box(16, 46, z, 1.4, 1, 1.4, colour)
        .post(14, 36, z, 14, 0.8, 0.5, colour);
    }
    // Warehouses, and storage tanks where oil is handled
    for (let i = 0; i < (big ? 7 : 4); i++) {
      const z = -length / 2 + 35 + (i * (length - 70)) / (big ? 6 : 3);
      b.box(-22, 4, z, 24, 10, 38, [0x9aa5a8, 0x8a5a48, 0xa79f8c][i % 3]!, 1).box(-22, 14, z, 25, 1.2, 39, 0x59605f, 0.9);
    }
    if (port.makes.includes('oil') || port.needs.includes('oil')) {
      for (let i = 0; i < 6; i++) {
        const x = -75 - (i % 2) * 48;
        const z = length / 2 - 20 - Math.floor(i / 2) * 50;
        b.post(x, groundAt(x, z) - 2, z, 18, 19, 19, 0xdedbd0);
      }
    }
    const works = this.plantsAt(port).map((kind, i) => ({ kind, ...this.factorySite(i, length, groundAt) }));
    const walls = [0xd8cfbd, 0xc9b79c, 0xb9a48c, 0xe2ddd2, 0xa8b0b4];
    const roofs = [0x9c4a36, 0x7f3f31, 0x6a6f73];
    for (let i = 0; i < (big ? 130 : 60); i++) {
      const x = -70 - rng.next() ** 1.4 * 430;
      const z = rng.range(-1, 1) * (length * 0.55 + 150);
      const y = groundAt(x, z);
      if (y < 2 || y > 60 || works.some((w) => Math.abs(w.x - x) < 75 && Math.abs(w.z - z) < 80)) continue;
      const central = Math.hypot(x + 130, z) < 130 && big;
      const height = central && rng.next() < 0.45 ? rng.range(22, 58) : rng.range(6, 12);
      const w = rng.range(11, 20);
      const wall = walls[Math.floor(rng.next() * walls.length)]!;
      b.box(x, y - 3, z, w, height + 3, w * rng.range(0.8, 1.4), wall);
      if (height < 15) b.box(x, y + height, z, w * 1.1, 3.5, w * 1.2, roofs[Math.floor(rng.next() * 3)]!, 0.3);
    }
    for (const w of works) this.factory(b, w.kind, w.x, w.z, groundAt(w.x, w.z));
    const mesh = b.build();
    mesh.castShadow = false;
    mesh.applyMatrix4(new Matrix4().makeBasis(
      new Vector3(seaward.x, 0, seaward.z), new Vector3(0, 1, 0), new Vector3(-seaward.z, 0, seaward.x),
    ).setPosition(quay.x, 0, quay.z));
    return mesh;
  }

  /** Industry stands along the shore on either side of the town, as near the water as the ground allows. */
  private factorySite(place: number, length: number, groundAt: (x: number, z: number) => number): { x: number; z: number } {
    const z = (place % 2 ? -1 : 1) * (length / 2 + 85 + 150 * (place >> 1));
    let x = -110;
    while (x > -700 && Math.min(groundAt(x + 45, z), groundAt(x, z - 45), groundAt(x, z + 45)) < 2.5) x -= 20;
    return { x, z };
  }
  /** Each kind can be told from the sea. */
  private factory(b: Builder, kind: PlantKind, x: number, z: number, y: number): void {
    const block = (dx: number, dz: number, sx: number, sy: number, sz: number, colour: number, taper = 1): void => {
      b.box(x + dx, y - 4, z + dz, sx, sy + 4, sz, colour, taper);
    };
    const stack = (dx: number, dz: number, height: number, colour = 0x9a8f86): void => { b.post(x + dx, y - 2, z + dz, height, 3.2, 2.2, colour); };
    if (kind === 'farm') {
      for (let i = 0; i < 4; i++) block(-15 + 30 * (i % 2), -28 + 56 * (i >> 1), 28, 1.2, 52, [0xc9a94b, 0x8fa04a, 0xb8923c, 0x7f9a45][i]!);
      for (const dz of [-8, 8]) b.post(x + 40, y - 2, z + dz, 26, 6.5, 6.5, 0xd9d5c8);
      block(40, 30, 16, 9, 24, 0x9c3f2e, 0.8);
    } else if (kind === 'mine') {
      b.add(new ConeGeometry(34, 30, 9).translate(x - 25, y + 12, z - 20), 0x2c2b2b);
      for (const d of [-7, 7]) { block(20, 15 + d, 2, 44, 2, 0x6a5040); block(20 + d, 15, 2, 44, 2, 0x6a5040); }
      block(20, 15, 18, 48, 4, 0x7d5d48, 0.5);
      block(20, 45, 20, 12, 26, 0x8a5a48);
    } else if (kind === 'oilfield') {
      for (const [dx, dz] of [[-30, -40], [20, 0], [-25, 42]] as const) {
        b.post(x + dx, y - 2, z + dz, 52, 8, 1.2, 0x494f55);
        block(dx, dz, 15, 5, 15, 0x6b6c69);
      }
      b.post(x + 32, y - 2, z - 42, 15, 14, 14, 0xdedbd0);
    } else if (kind === 'munitions') {
      // Low bunkers behind earth banks, well apart.
      for (let i = 0; i < 4; i++) { block(-18 + 36 * (i % 2), -28 + 56 * (i >> 1), 24, 9, 34, 0x5f6b4a, 0.7); }
      block(0, 0, 12, 20, 12, 0x8d9183);
      stack(0, 8, 34, 0xb3361f);
    } else if (kind === 'shipyard') {
      block(-5, 0, 80, 30, 46, 0x7f8f9a);
      block(-5, 0, 82, 4, 48, 0x3f6f9a);
      for (const dx of [-30, 40]) for (const dz of [-48, 48]) block(dx, dz, 3, 52, 3, 0x2f6fb0);
      for (const dx of [-30, 40]) b.box(x + dx, y + 48, z, 4, 5, 104, 0x2f6fb0);
    } else {
      const wall = { steelworks: 0x6d5a50, carworks: 0xa9b2b5, machineworks: 0x8b7a5c, electronics: 0xdfe5e6 }[kind];
      block(0, 0, 54, kind === 'electronics' ? 20 : 15, 88, wall);
      // Saw-tooth roof
      if (kind !== 'electronics') for (let i = 0; i < 5; i++) b.box(x, y + 14, z - 34 + i * 17, 54, 6, 9, 0x4c5558, 0.9);
      const stacks = { steelworks: 4, carworks: 1, machineworks: 2, electronics: 0 }[kind];
      for (let i = 0; i < stacks; i++) stack(-34, -30 + i * 20, kind === 'steelworks' ? 62 : 42);
      if (kind === 'steelworks') b.post(x + 36, y - 2, z + 20, 34, 11, 8, 0x4a3a34);
    }
  }

  /** One ring of buoys serves every port: it marks the nearest harbour. */
  update(waves: WaveField, time: number, viewer: Vector3): void {
    if (this.drawn !== this.world.estate!.revision) this.rebuild();
    const away = (p: Port): number => Math.hypot(p.centre.x - viewer.x, p.centre.z - viewer.z);
    const port = this.land.ports.reduce((a, b) => (away(b) < away(a) ? b : a));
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
