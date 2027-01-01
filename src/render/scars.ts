import { BufferAttribute, BufferGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3, type Group } from 'three';
import { Rng } from '../sim/math';
import type { Ship } from '../sim/ship';
import type { Hull } from './hull';
import { MAX_SCARS, MAX_SECTIONS, outdoors, type Wear } from './material';

/** Plates torn open round a hole: a ring of bent, pointed strips that lean outwards. */
function torn(): BufferGeometry {
  const rng = new Rng(3);
  const n = 13;
  const points: number[] = [];
  const ring = (i: number, r: number, out: number): Vector3 => {
    const a = (i / n) * 2 * Math.PI;
    return new Vector3(Math.cos(a) * r, Math.sin(a) * r, out);
  };
  for (let i = 0; i < n; i++) {
    const a = ring(i, 1.1, -0.04);
    const b = ring(i + 1, 1.1, -0.04);
    const reach = rng.range(0.45, 0.95);
    const m = ring(i + rng.range(0.2, 0.8), reach, rng.range(0.15, 0.55));
    for (const p of [a, b, m, b, a, m]) points.push(p.x, p.y, p.z);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  g.computeVertexNormals();
  return g;
}
let plates: BufferGeometry | null = null;

/** Keeps the marks of battle on one ship: holes while they are open, soot until a harbour has repaired the ship. */
export class Scars {
  private readonly marks = new Map<string, { x: number; y: number; z: number; r: number; open: boolean }>();
  private mesh: InstancedMesh | null = null;
  private state = '';

  constructor(private readonly ship: Ship, private readonly root: Group, private readonly hull: Hull | null, private readonly wear: Wear) {}

  update(shown: boolean): void {
    const { damage } = this.ship;
    if (this.mesh) this.mesh.visible = shown;
    for (let i = 0; i < Math.min(MAX_SECTIONS, damage.wreck.length); i++) this.wear.uSoot.value[i] = Math.max(damage.wreck[i]!, Math.min(1, damage.fire[i]! * 0.8));
    if (!damage.holes.length && !this.marks.size) return;
    // Cheap to work out, and tells whether anything has changed.
    const state = damage.holes.map((h) => `${h.x.toFixed(1)},${h.y.toFixed(1)},${h.z.toFixed(1)}`).join(' ');
    const mended = !damage.holes.length && damage.wreck.every((w) => w < 0.01);
    if (mended) this.marks.clear();
    else if (state === this.state) return;
    this.state = state;
    for (const m of this.marks.values()) m.open = false;
    for (const h of damage.holes) {
      const key = `${h.x.toFixed(1)},${h.y.toFixed(1)},${h.z.toFixed(1)}`;
      const r = this.marks.get(key)?.r ?? 0.45 + Math.sqrt(h.area) * 0.6;
      this.marks.delete(key); // newest last
      // The drawn sides lean out further than the simulated ones. Hits on the deckhouses stay where they are.
      const wide = this.hull && h.y < this.ship.spec.freeboard ? this.hull.widthAt(h.x, h.y) : 0;
      const z = Math.abs(h.z) > wide * 0.5 && wide ? Math.sign(h.z) * wide : h.z;
      this.marks.set(key, { x: h.x, y: h.y, z, r, open: true });
    }
    while (this.marks.size > MAX_SCARS) {
      const old = [...this.marks].find(([, m]) => !m.open) ?? [...this.marks][0]!;
      this.marks.delete(old[0]);
    }
    this.draw();
  }

  private draw(): void {
    const marks = [...this.marks.values()];
    marks.forEach((m, i) => this.wear.uScars.value[i]!.set(m.x, m.y, m.z, m.open ? m.r : -m.r));
    this.wear.uScarCount.value = marks.length;
    const open = marks.filter((m) => m.open);
    if (!this.mesh) {
      if (!open.length) return;
      this.mesh = new InstancedMesh(plates ??= torn(), outdoors(new MeshStandardMaterial({ color: 0x4a4643, roughness: 0.55, metalness: 0.6 })), MAX_SCARS);
      this.mesh.frustumCulled = false;
      this.root.add(this.mesh);
    }
    this.mesh.count = open.length;
    const facing = new Quaternion();
    open.forEach((m, i) => {
      facing.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(0, 0, Math.sign(m.z) || 1));
      if (m.z < 0) facing.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
      this.mesh!.setMatrixAt(i, new Matrix4().compose(new Vector3(m.x, m.y, m.z + Math.sign(m.z) * 0.04), facing, new Vector3(m.r, m.r, m.r)));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void { (this.mesh?.material as MeshStandardMaterial | undefined)?.dispose(); }
}
