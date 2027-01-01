import { Color, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Scene, SphereGeometry, Vector3 } from 'three';
import type { Shell } from '../sim/gunnery';
import type { Munition } from '../sim/ordnance';
import type { Vec3 } from '../sim/math';
import type { SimEvent } from '../sim/world';
import { Builder } from './builder';
import { outdoors } from './material';
import { strew, type Plume } from './plume';
import { DEBRIS, FIRE, Particles, SPARK, SPRAY } from './particles';

const MAX_SHELLS = 16;
const MAX_MUNITIONS = 32;
const WATER = { r: 0.84, g: 0.91, b: 0.95, kind: SPRAY };
const SOOT = { r: 0.04, g: 0.041, b: 0.043, windage: 1 };
const FLAME = { r: 5, g: 1.9, b: 0.4, kind: FIRE };
const rand = (s: number): number => (Math.random() - 0.5) * 2 * s;

/** Short bright light from a gun or an explosion. */
export interface Flash { x: number; y: number; z: number; power: number; left: number; life: number }

/** Smoke, spray, fire, shells and missiles. Purely visual, so plain Math.random is fine here. */
export class Effects {
  readonly particles = new Particles();
  readonly flashes: Flash[] = [];
  private readonly shells: InstancedMesh;
  private readonly munitions: InstancedMesh;
  private trail = 0;

  constructor(scene: Scene) {
    this.shells = new InstancedMesh(new SphereGeometry(1, 8, 6), new MeshBasicMaterial({ color: new Color(6, 3, 1) }), MAX_SHELLS);
    this.shells.frustumCulled = false;
    const body = new Builder().barrel(-1, 0, 0, 1.5, 0.5, 0xc9ced0, 1).barrel(0.5, 0, 0, 0.5, 0.5, 0x8d9498, 0.05)
      .box(-0.75, -1, 0, 0.35, 2, 0.06, 0x6d7579).box(-0.75, -0.03, 0, 0.35, 0.06, 2, 0x6d7579).box(0, -0.8, 0, 0.3, 1.6, 0.05, 0x6d7579).geometry();
    this.munitions = new InstancedMesh(body, outdoors(new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1 })), MAX_MUNITIONS);
    this.munitions.frustumCulled = false;
    scene.add(this.particles.mesh, this.shells, this.munitions);
  }

  private flash(at: Vec3, power: number, life: number): void {
    this.flashes.push({ x: at.x, y: at.y, z: at.z, power, left: life, life });
    if (this.flashes.length > 12) this.flashes.shift();
  }

  private sparks(at: Vec3, n: number, speed: number): void {
    const { x, y, z } = at;
    this.particles.burst(n, () => this.particles.emit({
      x, y, z, vx: rand(speed), vy: Math.random() * speed, vz: rand(speed), life: 0.5 + Math.random() * 1.3, size: 0.16, r: 9, g: 4.5, b: 1.2, gravity: 9.8, slow: 0.5, kind: SPARK,
    }));
  }
  private debris(at: Vec3, n: number, speed: number): void {
    const { x, y, z } = at;
    this.particles.burst(n, () => this.particles.emit({
      x, y, z, vx: rand(speed), vy: (0.3 + Math.random()) * speed, vz: rand(speed), life: 2 + Math.random() * 2.5, size: 0.3 + Math.random() * 0.9, r: 0.09, g: 0.085, b: 0.08, gravity: 9.8, slow: 0.12, kind: DEBRIS,
    }));
  }
  /** Column of water: a tall core, a skirt and mist that the wind takes away. */
  private column(x: number, y: number, z: number, scale: number): void {
    const p = this.particles;
    p.burst(46 * scale, () => {
      const up = Math.random();
      p.emit({ ...WATER, x: x + rand(1.2 * scale), y, z: z + rand(1.2 * scale), vx: rand(2.6) * scale, vy: (6 + up * 25) * Math.sqrt(scale), vz: rand(2.6) * scale,
        size: 2.6 * scale, grow: 1.8 * scale, life: 1.5 + up * 2, alpha: 0.75, gravity: 10.5, slow: 0.12 });
    });
    p.burst(22 * scale, () => p.emit({ ...WATER, x, y, z, vx: rand(9) * scale, vy: 3 + Math.random() * 6, vz: rand(9) * scale, size: 2 * scale, grow: 2.5 * scale, life: 1.1 + Math.random(), alpha: 0.6, gravity: 9 }));
    p.burst(10 * scale, () => p.emit({ x: x + rand(3 * scale), y: y + 3 + Math.random() * 14 * scale, z: z + rand(3 * scale), vy: 1, size: 6 * scale, grow: 3 * scale, life: 3 + Math.random() * 3, r: 0.84, g: 0.9, b: 0.94, alpha: 0.16, windage: 0.8 }));
  }

  handle(event: SimEvent): void {
    if (!('position' in event)) return;
    const p = this.particles;
    const { x, y, z } = event.position;
    if (event.type === 'fired') {
      const d = event.direction;
      const k = event.calibre > 200 ? 2.6 : event.calibre > 100 ? 1 : 0.7;
      this.flash(event.position, 500 * k, 0.12 * k);
      for (let i = 0; i < 7; i++) p.emit({ ...FLAME, x: x + d.x * i * k, y: y + d.y * i * k, z: z + d.z * i * k, size: (6.5 - i * 0.6) * k, life: 0.13 * k, r: 7, g: 3.6, b: 1.1 });
      this.particles.burst(14 * k, () => {
        const s = 40 + Math.random() * 90;
        p.emit({ x, y, z, vx: d.x * s + rand(9), vy: d.y * s + rand(9), vz: d.z * s + rand(9), life: 0.25 + Math.random() * 0.3, size: 0.14 * k, r: 9, g: 5, b: 1.5, slow: 2, kind: SPARK });
      });
      p.burst(30 * k, () => {
        const s = (4 + Math.random() * 44) * k;
        p.emit({ x, y, z, vx: d.x * s + rand(3 * k), vy: d.y * s + rand(3 * k), vz: d.z * s + rand(3 * k), size: 2.6 * k, grow: 3.4 * k, life: 2 + Math.random() * 3.5 * k, r: 0.55, g: 0.53, b: 0.5, alpha: 0.34, slow: 2.3, windage: 1 });
      });
    } else if (event.type === 'splash') {
      this.column(x, y, z, (event.calibre ?? 0) > 200 ? 2.2 : 1);
    } else if (event.type === 'launched') {
      if (event.kind === 'torpedo') {
        p.burst(24, () => p.emit({ ...WATER, x: x + rand(3), y: 0, z: z + rand(3), vy: 3 + Math.random() * 6, vx: rand(3), vz: rand(3), size: 2, grow: 2, life: 1.2, alpha: 0.6, gravity: 9 }));
        return;
      }
      this.flash(event.position, 300, 0.5);
      for (let i = 0; i < 6; i++) p.emit({ ...FLAME, x: x + rand(1), y: y + rand(1), z: z + rand(1), size: 4, grow: 8, life: 0.25 });
      p.burst(46, () => p.emit({ x: x + rand(2), y: y - 2, z: z + rand(2), vx: rand(9), vy: rand(2) + 1, vz: rand(9), size: 3, grow: 3.6, life: 3 + Math.random() * 4, r: 0.78, g: 0.77, b: 0.75, alpha: 0.42, slow: 1, windage: 1 }));
    } else if (event.type === 'tracer') {
      const { to } = event;
      for (let i = 0; i < 9; i++) {
        const f = Math.random();
        p.emit({ x: x + (to.x - x) * f, y: y + (to.y - y) * f, z: z + (to.z - z) * f, vx: (to.x - x) * 0.8, vy: (to.y - y) * 0.8, vz: (to.z - z) * 0.8, size: 0.35, life: 0.09, r: 9, g: 5.4, b: 1.5, kind: SPARK });
      }
      p.emit({ ...FLAME, x, y, z, size: 1.6, life: 0.06 });
    } else if (event.type === 'decoy') {
      if (event.kind === 'noise') {
        p.burst(18, () => p.emit({ ...WATER, x: x + rand(4), y: 0.5, z: z + rand(4), size: 2.4, grow: 0.6, life: 6 + Math.random() * 6, alpha: 0.5 }));
        return;
      }
      this.sparks(event.position, 16, 14);
      p.burst(70, () => p.emit({ x: x + rand(14), y: y + rand(9), z: z + rand(14), vx: rand(5), vy: rand(3), vz: rand(5), size: 1.5 + Math.random() * 3, grow: 0.5, life: 8 + Math.random() * 14, r: 1.1, g: 1.1, b: 1.05, alpha: 0.4, slow: 0.7, gravity: 0.15, windage: 0.6 }));
    } else if (event.type === 'explosion' && event.kind === 'torpedo') {
      this.column(x, 0, z, 2.3);
      p.burst(30, () => p.emit({ ...SOOT, x: x + rand(6), y: 2, z: z + rand(6), vx: rand(6), vy: 6 + Math.random() * 16, vz: rand(6), size: 7, grow: 4, life: 5 + Math.random() * 6, alpha: 0.5, slow: 0.7 }));
      this.debris(event.position, 30, 17);
    } else if (event.type === 'explosion') {
      this.flash(event.position, 1200, 0.9);
      p.burst(46, () => p.emit({ ...FLAME, x, y, z, vx: rand(24), vy: rand(16) + 8, vz: rand(24), size: 7, grow: 13, life: 0.4 + Math.random() * 0.9, slow: 2, r: 6, g: 2.4, b: 0.5 }));
      p.burst(90, () => p.emit({ ...SOOT, x, y, z, vx: rand(13), vy: 4 + Math.random() * 17, vz: rand(13), size: 7, grow: 4.5, life: 5 + Math.random() * 10, alpha: 0.6, slow: 0.8 }));
      this.sparks(event.position, 70, 42);
      this.debris(event.position, 45, 24);
    } else if (event.type === 'landfall') {
      p.burst(34, () => p.emit({ x, y, z, vx: rand(6), vy: 5 + Math.random() * 14, vz: rand(6), size: 3, grow: 3.5, life: 2 + Math.random() * 3, r: 0.3, g: 0.25, b: 0.18, alpha: 0.6, gravity: 3, slow: 0.6, windage: 0.6 }));
      this.debris(event.position, 14, 13);
    } else {
      this.flash(event.position, 350, 0.35);
      p.burst(16, () => p.emit({ ...FLAME, x, y, z, vx: rand(9), vy: rand(9), vz: rand(9), size: 4.5, grow: 8, life: 0.22 + Math.random() * 0.4 }));
      p.burst(38, () => p.emit({ ...SOOT, x, y, z, vx: rand(7), vy: 2 + Math.random() * 9, vz: rand(7), size: 4, grow: 2.8, life: 3 + Math.random() * 6, alpha: 0.5, slow: 1 }));
      this.sparks(event.position, 34, 26);
      this.debris(event.position, 18, 15);
    }
  }

  /** `ago`, here and below: seconds of game time since it left the ship. */
  funnelSmoke(at: Vec3, power: number, { life, grow }: Plume, ago: number): void {
    const shade = 0.34 - 0.2 * power;
    this.particles.emit({
      x: at.x, y: at.y, z: at.z, vx: rand(0.4), vy: 3.5 + 3 * power, vz: rand(0.4), size: 1.5, grow: grow * (0.8 + 0.4 * Math.random()),
      life: life * (0.55 + 0.45 * Math.random()), ago, r: shade, g: shade, b: shade, alpha: 0.05 + 0.13 * power, slow: 0.55, gravity: -0.35, windage: 1,
    });
  }

  blaze(at: Vec3, strength: number, ago: number): void {
    const { x, y, z } = at;
    const p = this.particles;
    for (let i = 0; i < 2; i++) p.emit({ ...FLAME, ago, x: x + rand(1.4), y, z: z + rand(1.4), vx: rand(0.8), vy: 4 + 5 * strength, size: 2 + 3 * strength, grow: 1.2, life: 0.55 + 0.7 * Math.random(), r: 4.5, g: 1.55, b: 0.28, alpha: 0.8, windage: 0.3 });
    if (Math.random() < 0.8) p.emit({ ...SOOT, ago, x, y: y + 4, z, vx: rand(1), vy: 6 + 3 * Math.random(), vz: rand(1), size: 4 + 3 * strength, grow: 2.4, life: 10 + 8 * Math.random(), alpha: 0.42, slow: 0.35, gravity: -0.9 });
    if (Math.random() < 0.35 * strength) p.emit({ ago, x, y: y + 1, z, vx: rand(2.5), vy: 7 + Math.random() * 7, vz: rand(2.5), size: 0.12, life: 1.5 + Math.random() * 2.5, r: 8, g: 3, b: 0.6, slow: 0.6, gravity: -0.6, windage: 1, kind: SPARK });
  }

  /** Water thrown aside by the bow: `out` points away from the ship. */
  bowSpray(at: Vec3, out: { x: number; z: number }, ahead: { x: number; z: number }, force: number, ago: number): void {
    const s = (0.4 + 0.6 * Math.random()) * force;
    this.particles.emit({
      ...WATER, ago, x: at.x + rand(0.8), y: at.y + 0.3, z: at.z + rand(0.8), vx: out.x * 6 * s + ahead.x * 4 * s, vy: 2.5 + 5 * s, vz: out.z * 6 * s + ahead.z * 4 * s,
      size: 1 + 0.9 * force, grow: 1.9, life: 0.9 + 0.7 * Math.random() + 0.3 * force, alpha: 0.6, gravity: 9.5, slow: 0.35, windage: 0.5,
    });
  }

  update(dt: number, gameDt: number, shells: readonly Shell[], munitions: readonly Munition[], alpha: number): void {
    for (const f of this.flashes) f.left -= dt;
    while (this.flashes.length && this.flashes[0]!.left <= 0) this.flashes.shift();

    const m = new Matrix4();
    const q = new Quaternion();
    const ahead = new Vector3(1, 0, 0);
    this.shells.count = Math.min(MAX_SHELLS, shells.length);
    for (let i = 0; i < this.shells.count; i++) {
      const s = shells[i]!;
      const at = new Vector3().lerpVectors(s.prevPosition as Vector3, s.position as Vector3, alpha);
      q.setFromUnitVectors(ahead, new Vector3(s.velocity.x, s.velocity.y, s.velocity.z).normalize());
      this.shells.setMatrixAt(i, m.compose(at, q, new Vector3(7, 0.45, 0.45)));
    }
    this.shells.instanceMatrix.needsUpdate = true;

    const shares: number[] = [];
    this.trail = strew(this.trail, 40, gameDt, (share) => shares.push(share), 30);
    this.munitions.count = Math.min(MAX_MUNITIONS, munitions.length);
    for (let i = 0; i < this.munitions.count; i++) {
      const s = munitions[i]!;
      const at = new Vector3().lerpVectors(s.prevPosition as Vector3, s.position as Vector3, alpha);
      q.setFromUnitVectors(ahead, new Vector3(s.velocity.x, s.velocity.y, s.velocity.z).normalize());
      const size = s.kind === 'missile' ? 1 : s.kind === 'torpedo' ? 0.9 : 0.55;
      this.munitions.setMatrixAt(i, m.compose(at, q, new Vector3(3 * size, 0.75 * size, 0.75 * size)));
      for (const share of shares) {
        const back = (1 - share) * gameDt;
        const x = at.x - s.velocity.x * back;
        const z = at.z - s.velocity.z * back;
        if (s.kind === 'torpedo') {
          // A line of bubbles is all there is to see from above.
          if (s.position.y > -25) this.particles.emit({ ...WATER, ago: back, x, y: 0.4, z, vx: rand(0.5), vz: rand(0.5), size: 1.4, grow: 0.5, life: 5, alpha: 0.45 });
        } else {
          const y = at.y - s.velocity.y * back;
          this.particles.emit({ ...FLAME, ago: back, x, y, z, size: 1.8 * size, life: 0.14, r: 7, g: 3.6, b: 1.2 });
          this.particles.emit({ ago: back, x, y, z, size: 1.3, grow: 1.3, life: 3.5, r: 0.82, g: 0.82, b: 0.82, alpha: 0.2, windage: 1, slow: 0.5 });
        }
      }
    }
    this.munitions.instanceMatrix.needsUpdate = true;
    this.particles.update(dt);
  }
}
