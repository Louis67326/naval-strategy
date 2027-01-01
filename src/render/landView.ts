import {
  BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, InstancedMesh, Matrix4, Mesh,
  MeshLambertMaterial, Quaternion, Scene, Vector3,
} from 'three';
import { HARBOUR_RADIUS, type Land, type Port } from '../sim/land';
import { PORT_TRADE } from '../sim/market';
import { Rng } from '../sim/math';
import type { WaveField } from '../sim/waves';
import { Builder } from './shipModel';

const CELL = 75;
const BUOYS = 10;

const SAND = new Color(0xc2ad7f);
const GRASS = new Color(0x6d8a45);
const FOREST = new Color(0x3c5c34);
const ROCK = new Color(0x77736a);

/** Ground, trees, towns, quays and harbour buoys. Built once from the simulation's terrain. */
export class LandView {
  private readonly buoys = new InstancedMesh(
    new CylinderGeometry(0.5, 2, 6, 8).translate(0, 2, 0), new MeshLambertMaterial({ color: 0xc8402a }), BUOYS);

  constructor(scene: Scene, private readonly land: Land) {
    const ground = new MeshLambertMaterial({ vertexColors: true });
    for (const island of land.islands) {
      const mesh = new Mesh(this.terrain(island), ground);
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
    }
    for (const port of land.ports) scene.add(this.town(port));
    scene.add(this.forest());
    this.buoys.frustumCulled = false;
    scene.add(this.buoys);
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
    const trade = PORT_TRADE[port.id]!;
    if (trade.makes.includes('oil') || trade.needs.includes('oil')) {
      for (let i = 0; i < 6; i++) {
        const x = -75 - (i % 2) * 48;
        const z = length / 2 - 20 - Math.floor(i / 2) * 50;
        b.post(x, groundAt(x, z) - 2, z, 18, 19, 19, 0xdedbd0);
      }
    }
    const walls = [0xd8cfbd, 0xc9b79c, 0xb9a48c, 0xe2ddd2, 0xa8b0b4];
    const roofs = [0x9c4a36, 0x7f3f31, 0x6a6f73];
    for (let i = 0; i < (big ? 130 : 60); i++) {
      const x = -70 - rng.next() ** 1.4 * 430;
      const z = rng.range(-1, 1) * (length * 0.55 + 150);
      const y = groundAt(x, z);
      if (y < 2 || y > 60) continue;
      const central = Math.hypot(x + 130, z) < 130 && big;
      const height = central && rng.next() < 0.45 ? rng.range(22, 58) : rng.range(6, 12);
      const w = rng.range(11, 20);
      const wall = walls[Math.floor(rng.next() * walls.length)]!;
      b.box(x, y - 3, z, w, height + 3, w * rng.range(0.8, 1.4), wall);
      if (height < 15) b.box(x, y + height, z, w * 1.1, 3.5, w * 1.2, roofs[Math.floor(rng.next() * 3)]!, 0.3);
    }
    const mesh = b.build();
    mesh.castShadow = false;
    mesh.applyMatrix4(new Matrix4().makeBasis(
      new Vector3(seaward.x, 0, seaward.z), new Vector3(0, 1, 0), new Vector3(-seaward.z, 0, seaward.x),
    ).setPosition(quay.x, 0, quay.z));
    return mesh;
  }

  /** One ring of buoys serves every port: it marks the nearest harbour. */
  update(waves: WaveField, time: number, viewer: Vector3): void {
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
