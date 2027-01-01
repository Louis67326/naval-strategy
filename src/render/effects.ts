import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial,
  Points, Quaternion, Scene, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import type { Shell } from '../sim/gunnery';
import type { Munition } from '../sim/ordnance';
import type { Vec3 } from '../sim/math';
import type { SimEvent } from '../sim/world';
import { AIR } from './glsl';

const MAX_PARTICLES = 900;
const MAX_SHELLS = 16;
const MAX_MUNITIONS = 32;

interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; life: number;
  size: number; grow: number;
  r: number; g: number; b: number;
  alpha: number; gravity: number; slow: number;
}

/** Smoke, spray, fire and shells. Purely visual, so plain Math.random is fine here. */
export class Effects {
  private particles: Particle[] = [];
  private readonly position = new Float32Array(MAX_PARTICLES * 3);
  private readonly colour = new Float32Array(MAX_PARTICLES * 4);
  private readonly size = new Float32Array(MAX_PARTICLES);
  private readonly geometry = new BufferGeometry();
  private readonly uniforms = { uScale: { value: 1 }, uFog: AIR.uHaze, uFogDensity: AIR.uFogDensity, uLevel: AIR.uLevel };
  private readonly shells: InstancedMesh;
  private readonly munitions: InstancedMesh;
  private trail = 0;
  readonly points: Points;

  constructor(scene: Scene) {
    this.geometry.setAttribute('position', new BufferAttribute(this.position, 3).setUsage(DynamicDrawUsage));
    this.geometry.setAttribute('tint', new BufferAttribute(this.colour, 4).setUsage(DynamicDrawUsage));
    this.geometry.setAttribute('size', new BufferAttribute(this.size, 1).setUsage(DynamicDrawUsage));
    const points = this.points = new Points(this.geometry, new ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        uniform float uScale, uFogDensity;
        attribute vec4 tint;
        attribute float size;
        varying vec4 vTint;
        varying float vFog;
        void main() {
          vTint = tint;
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          float f = length(p.xyz) * uFogDensity;
          vFog = 1.0 - exp(-f * f);
          gl_Position = projectionMatrix * p;
          gl_PointSize = clamp(size * uScale / max(-p.z, 1.0), 0.0, 500.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uFog;
        uniform float uLevel;
        varying vec4 vTint;
        varying float vFog;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float a = vTint.a * smoothstep(1.0, 0.25, r);
          if (a < 0.01) discard;
          // Fire shines by itself; smoke and spray are as bright as the day.
          vec3 c = max(vTint.r, vTint.g) > 1.5 ? vTint.rgb : vTint.rgb * uLevel;
          gl_FragColor = vec4(mix(c, uFog, vFog), a);
        }`,
    }));
    points.frustumCulled = false;
    points.renderOrder = 3;
    this.shells = new InstancedMesh(
      new SphereGeometry(1, 8, 6), new MeshBasicMaterial({ color: new Color(6, 3, 1) }), MAX_SHELLS);
    this.shells.frustumCulled = false;
    this.munitions = new InstancedMesh(new SphereGeometry(1, 8, 6), new MeshBasicMaterial({ color: new Color(0.75, 0.78, 0.8) }), MAX_MUNITIONS);
    this.munitions.frustumCulled = false;
    scene.add(points, this.shells, this.munitions);
  }

  private emit(p: Partial<Particle> & { x: number; y: number; z: number }): void {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push({
      vx: 0, vy: 0, vz: 0, age: 0, life: 1, size: 1, grow: 0,
      r: 1, g: 1, b: 1, alpha: 1, gravity: 0, slow: 0, ...p,
    });
  }

  handle(event: SimEvent): void {
    if (!('position' in event)) return;
    const rand = (s: number): number => (Math.random() - 0.5) * 2 * s;
    const { x, y, z } = event.position;
    if (event.type === 'fired') {
      const d = event.direction;
      for (let i = 0; i < 6; i++) {
        this.emit({ x: x + d.x * i, y: y + d.y * i, z: z + d.z * i, size: 6 - i * 0.6, life: 0.1, r: 5, g: 2.6, b: 0.8 });
      }
      for (let i = 0; i < 18; i++) {
        const s = 5 + Math.random() * 38;
        this.emit({
          x, y, z, vx: d.x * s + rand(3), vy: d.y * s + rand(3), vz: d.z * s + rand(3),
          size: 3, grow: 5, life: 1.2 + Math.random() * 1.6, r: 0.5, g: 0.48, b: 0.45, alpha: 0.4, slow: 2.5,
        });
      }
    } else if (event.type === 'splash') {
      for (let i = 0; i < 34; i++) {
        const up = Math.random();
        this.emit({
          x: x + rand(1.5), y, z: z + rand(1.5), vx: rand(3.5), vy: 7 + up * 24, vz: rand(3.5),
          size: 3.5, grow: 2.2, life: 1.4 + up * 1.7, r: 0.82, g: 0.9, b: 0.95, alpha: 0.6, gravity: 11,
        });
      }
    } else if (event.type === 'launched') {
      if (event.kind === 'torpedo') {
        for (let i = 0; i < 14; i++) this.emit({ x: x + rand(3), y: 0, z: z + rand(3), vy: 3 + Math.random() * 6, vx: rand(3), vz: rand(3), size: 3, grow: 2, life: 1, r: 0.82, g: 0.9, b: 0.95, alpha: 0.5, gravity: 9 });
        return;
      }
      for (let i = 0; i < 20; i++) {
        this.emit({ x: x + rand(2), y: y - 2, z: z + rand(2), vx: rand(7), vy: rand(2), vz: rand(7), size: 4, grow: 5, life: 1.5 + Math.random() * 2, r: 0.75, g: 0.74, b: 0.72, alpha: 0.5, slow: 1 });
      }
    } else if (event.type === 'tracer') {
      const to = event.to;
      for (let i = 0; i < 9; i++) {
        const f = Math.random();
        this.emit({ x: x + (to.x - x) * f + rand(2), y: y + (to.y - y) * f + rand(2), z: z + (to.z - z) * f + rand(2), size: 1.3, life: 0.09, r: 6, g: 3.6, b: 1 });
      }
    } else if (event.type === 'decoy') {
      if (event.kind === 'noise') {
        for (let i = 0; i < 12; i++) this.emit({ x: x + rand(4), y: 0.5, z: z + rand(4), size: 3, grow: 0.6, life: 6 + Math.random() * 6, r: 0.82, g: 0.9, b: 0.95, alpha: 0.5 });
        return;
      }
      for (let i = 0; i < 40; i++) {
        this.emit({ x: x + rand(14), y: y + rand(9), z: z + rand(14), vx: rand(5), vy: rand(3), vz: rand(5), size: 1.5 + Math.random() * 3, grow: 0.5, life: 8 + Math.random() * 14, r: 1.1, g: 1.1, b: 1.05, alpha: 0.45, slow: 0.7, gravity: 0.15 });
      }
    } else if (event.type === 'explosion' && event.kind === 'torpedo') {
      for (let i = 0; i < 90; i++) {
        const up = Math.random();
        this.emit({ x: x + rand(8), y: 0, z: z + rand(8), vx: rand(9), vy: 12 + up * 42, vz: rand(9), size: 7, grow: 6, life: 2.4 + up * 2.6, r: 0.8, g: 0.87, b: 0.92, alpha: 0.65, gravity: 13 });
      }
    } else if (event.type === 'explosion') {
      for (let i = 0; i < 34; i++) this.emit({ x, y, z, vx: rand(26), vy: rand(18) + 8, vz: rand(26), size: 10, grow: 20, life: 0.3 + Math.random() * 0.5, r: 6, g: 2.3, b: 0.5, slow: 2 });
      for (let i = 0; i < 60; i++) this.emit({ x, y, z, vx: rand(13), vy: 4 + Math.random() * 17, vz: rand(13), size: 9, grow: 6, life: 3 + Math.random() * 6, r: 0.05, g: 0.047, b: 0.045, alpha: 0.65, slow: 0.9 });
    } else if (event.type === 'landfall') {
      for (let i = 0; i < 24; i++) {
        this.emit({
          x, y, z, vx: rand(6), vy: 5 + Math.random() * 14, vz: rand(6), size: 4, grow: 5,
          life: 1.5 + Math.random() * 2, r: 0.3, g: 0.25, b: 0.18, alpha: 0.6, gravity: 5, slow: 0.6,
        });
      }
    } else {
      for (let i = 0; i < 12; i++) {
        this.emit({
          x, y, z, vx: rand(9), vy: rand(9), vz: rand(9), size: 6, grow: 10, life: 0.18 + Math.random() * 0.3,
          r: 5, g: 1.9, b: 0.4,
        });
      }
      for (let i = 0; i < 26; i++) {
        this.emit({
          x, y, z, vx: rand(7), vy: 2 + Math.random() * 9, vz: rand(7), size: 5, grow: 4,
          life: 2 + Math.random() * 3.5, r: 0.06, g: 0.055, b: 0.05, alpha: 0.6, slow: 1,
        });
      }
    }
  }

  funnelSmoke(at: Vec3, power: number): void {
    this.emit({
      x: at.x, y: at.y, z: at.z, vx: 1.5, vy: 3 + Math.random(), vz: 1, size: 2.5, grow: 1.8,
      life: 4, r: 0.22, g: 0.22, b: 0.23, alpha: 0.05 + 0.12 * power, slow: 0.4,
    });
  }

  blaze(at: Vec3, strength: number): void {
    const wide = (Math.random() - 0.5) * 4;
    this.emit({
      x: at.x, y: at.y, z: at.z, vx: wide * 0.3, vy: 5 + 5 * strength, size: 3 + 4 * strength, grow: 2,
      life: 0.5 + 0.5 * Math.random(), r: 4, g: 1.4, b: 0.25, alpha: 0.7,
    });
    if (Math.random() < 0.6) {
      this.emit({
        x: at.x, y: at.y + 4, z: at.z, vx: 2.5 + wide * 0.4, vy: 6 + 3 * Math.random(), vz: 1.5, size: 5 + 4 * strength, grow: 4,
        life: 5 + 3 * Math.random(), r: 0.035, g: 0.033, b: 0.032, alpha: 0.45, slow: 0.25,
      });
    }
  }

  /** `viewportScale` converts metres at 1 m distance to pixels. */
  update(dt: number, shells: readonly Shell[], munitions: readonly Munition[], alpha: number, viewportScale: number): void {
    this.uniforms.uScale.value = viewportScale;
    this.particles = this.particles.filter((p) => (p.age += dt) < p.life);
    this.particles.forEach((p, i) => {
      const drag = Math.exp(-p.slow * dt);
      p.vx *= drag; p.vz *= drag;
      p.vy = p.vy * drag - p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      this.position[i * 3] = p.x; this.position[i * 3 + 1] = p.y; this.position[i * 3 + 2] = p.z;
      const fade = 1 - p.age / p.life;
      this.colour[i * 4] = p.r; this.colour[i * 4 + 1] = p.g; this.colour[i * 4 + 2] = p.b;
      this.colour[i * 4 + 3] = p.alpha * fade;
      this.size[i] = p.size + p.grow * p.age;
    });
    this.geometry.setDrawRange(0, this.particles.length);
    for (const name of ['position', 'tint', 'size']) this.geometry.attributes[name]!.needsUpdate = true;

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

    this.trail += dt * 24;
    const puffs = Math.min(3, Math.floor(this.trail));
    this.trail %= 1;
    this.munitions.count = Math.min(MAX_MUNITIONS, munitions.length);
    for (let i = 0; i < this.munitions.count; i++) {
      const s = munitions[i]!;
      const at = new Vector3().lerpVectors(s.prevPosition as Vector3, s.position as Vector3, alpha);
      q.setFromUnitVectors(ahead, new Vector3(s.velocity.x, s.velocity.y, s.velocity.z).normalize());
      const size = s.kind === 'missile' ? 1 : s.kind === 'torpedo' ? 0.9 : 0.55;
      this.munitions.setMatrixAt(i, m.compose(at, q, new Vector3(4.5 * size, 0.7 * size, 0.7 * size)));
      for (let n = 0; n < puffs; n++) {
        const back = (n + Math.random()) / 24;
        const x = at.x - s.velocity.x * back;
        const z = at.z - s.velocity.z * back;
        if (s.kind === 'torpedo') {
          // A line of bubbles is all there is to see from above.
          if (s.position.y > -25) this.emit({ x, y: 0.4, z, vx: (Math.random() - 0.5), vz: (Math.random() - 0.5), size: 1.6, grow: 0.5, life: 5, r: 0.8, g: 0.9, b: 0.95, alpha: 0.45 });
        } else {
          const y = at.y - s.velocity.y * back;
          this.emit({ x, y, z, size: 1.8 * size, life: 0.12, r: 5, g: 2.8, b: 1 });
          this.emit({ x, y, z, size: 1.6, grow: 2, life: 1.6, r: 0.8, g: 0.8, b: 0.8, alpha: 0.22 });
        }
      }
    }
    this.munitions.instanceMatrix.needsUpdate = true;
  }
}
