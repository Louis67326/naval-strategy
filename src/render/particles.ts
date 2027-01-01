import {
  BufferGeometry, CustomBlending, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, BufferAttribute, DynamicDrawUsage,
  Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Vector3, type DataTexture,
} from 'three';
import { Rng } from '../sim/math';
import { AIR, COMMON_GLSL } from './glsl';
import { tile, valueNoise } from './noise';

/** Most particles in the air at once. */
export const CAPACITY = 9000;
/** Numbers kept for each. */
const STRIDE = 20;
/** The clock starts again after this many seconds, to keep it exact. */
const CLOCK = 8192;

export const SMOKE = 0;
export const SPRAY = 1;
export const FIRE = 2;
export const SPARK = 3;
export const DEBRIS = 4;

export interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number;
  /** Diameter in metres at first, and how much it gains each second. */
  size: number; grow: number;
  r: number; g: number; b: number;
  alpha: number;
  gravity: number;
  /** How quickly the air slows it down. */
  slow: number;
  /** How much the wind carries it, 0 to 1. */
  windage: number;
  kind: number;
  /** Lives in game time, like the ship it belongs to, and was given off this many seconds of game time ago. */
  ago: number;
}

/** One soft round puff. R and G: which way its surface faces. B: thickness. A: a cloud of drops. */
function puffTexture(): DataTexture {
  const size = 128;
  const rng = new Rng(8);
  const fields = [4, 8, 16, 32].map((n) => valueNoise(rng, n));
  const thick = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size;
    const v = (y + 0.5) / size;
    const r = Math.hypot(u - 0.5, v - 0.5) * 2;
    const n = fields.reduce((a, f, i) => a + f(u, v) * 0.5 ** i, 0) / 1.875;
    const t = Math.min(1, Math.max(0, (1.02 - r - (n - 0.35) * 0.75) * 1.9));
    thick[y * size + x] = t * t * (3 - 2 * t);
  }
  const at = (x: number, y: number): number => thick[Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))]!;
  const data = new Uint8Array(size * size * 4);
  const drops = Array.from({ length: 90 }, () => {
    const a = rng.range(0, 6.3);
    const d = Math.sqrt(rng.next()) * 0.45;
    return [0.5 + Math.cos(a) * d, 0.5 + Math.sin(a) * d, rng.range(0.008, 0.03)] as const;
  });
  for (let y = 0, o = 0; y < size; y++) for (let x = 0; x < size; x++, o += 4) {
    const u = (x + 0.5) / size;
    const v = (y + 0.5) / size;
    let wet = 0;
    for (const [dx, dy, r] of drops) wet = Math.max(wet, 1 - Math.hypot(u - dx, v - dy) / r);
    data[o] = 127.5 + 127.5 * Math.max(-1, Math.min(1, (u - 0.5) * 1.5 + (at(x - 2, y) - at(x + 2, y)) * 1.8));
    data[o + 1] = 127.5 + 127.5 * Math.max(-1, Math.min(1, (v - 0.5) * 1.5 + (at(x, y - 2) - at(x, y + 2)) * 1.8));
    data[o + 2] = 255 * at(x, y);
    data[o + 3] = 255 * Math.min(1, Math.max(0, wet) * 1.6);
  }
  return tile(size, data);
}

/** Smoke, spray, fire, sparks and splinters. Each is described once, when it starts; the graphics chip works out the rest. */
export class Particles {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private share = 1;
  /** Share of the full number to make; 0 also hides those in the air. */
  get density(): number { return this.share; }
  set density(n: number) {
    this.share = n;
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = n ? CAPACITY : 0;
  }
  private readonly data = new Float32Array(CAPACITY * STRIDE);
  private readonly buffer = new InstancedInterleavedBuffer(this.data, STRIDE, 1);
  private next = 0;
  private from = 0;
  private fresh = 0;
  /** Everything has to be sent again. */
  private stale = false;
  /** Seconds as the player lives them, and as the ships do: the game can run faster. */
  private readonly clocks = [0, 0];
  /** Until when anything is in the air, by each clock. */
  private readonly busy = [0, 0];
  private readonly uniforms = { ...AIR, uNow: { value: [0, 0] }, uPuff: { value: puffTexture() }, uWind: { value: new Vector3() } };

  constructor() {
    for (let i = 0; i < CAPACITY; i++) this.data[i * STRIDE + 3] = -1e6;
    this.buffer.setUsage(DynamicDrawUsage);
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    ['aStart', 'aSpeed', 'aTint', 'aForm', 'aKind'].forEach((name, i) => g.setAttribute(name, new InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    g.instanceCount = CAPACITY;
    this.mesh = new Mesh(g as BufferGeometry, new ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      // Brightness already includes how solid it is, so fire can add light where smoke covers.
      blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        ${COMMON_GLSL}
        uniform float uNow[2];
        uniform vec3 uWind;
        attribute vec4 aStart, aSpeed, aTint, aForm, aKind; // place+birth, velocity+life, colour+alpha, size+growth+gravity+drag, kind+seed+windage+clock
        varying vec2 vUv, vTurn;
        varying vec4 vTint;
        varying vec3 vLight;
        varying float vFog, vAge, vKind;
        void main() {
          float age = (aKind.w > 0.5 ? uNow[1] : uNow[0]) - aStart.w;
          float t = age / aSpeed.w;
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          if (t < 0.0 || t >= 1.0) return;
          // Falling and drifting with drag has an exact answer, so no step depends on the one before.
          float k = max(aForm.w, 0.02);
          float slowed = (1.0 - exp(-k * age)) / k;
          vec3 steady = uWind * aKind.z - vec3(0.0, aForm.z / k, 0.0);
          vec3 p = aStart.xyz + steady * age + (aSpeed.xyz - steady) * slowed;
          float size = aForm.x + aForm.y * age;
          vec4 eye = viewMatrix * vec4(p, 1.0);
          float turn = aKind.y * 6.2832 + age * (aKind.y - 0.5) * (aKind.x > 3.5 ? 16.0 : 0.5);
          vec2 cs = vec2(cos(turn), sin(turn));
          vec2 corner = position.xy;
          vec2 off = mat2(cs.x, cs.y, -cs.y, cs.x) * corner * size * 0.5;
          if (aKind.x > 2.5 && aKind.x < 3.5) {
            vec3 speed = mat3(viewMatrix) * ((aSpeed.xyz - steady) * exp(-k * age) + steady);
            vec2 along = normalize(speed.xy + 1e-4);
            off = along * corner.x * (size + length(speed.xy) * 0.035) + vec2(-along.y, along.x) * corner.y * size;
          }
          eye.xy += off;
          float dist = length(eye.xyz);
          vUv = corner * 0.5 + 0.5;
          vTurn = cs;
          vKind = aKind.x;
          vAge = t;
          vTint = aTint;
          // Nothing may fill the whole screen with soft layers.
          vTint.a *= smoothstep(size * 0.3, size * 1.1 + 1.0, -eye.z);
          vFog = fogAmount(dist);
          vLight = aKind.x < 1.5 || aKind.x > 3.5 ? lampLight(p, vec3(0.0, 1.0, 0.0)) * (aKind.x < 0.5 ? 0.22 : 1.3) * clamp(1.1 - uLevel, 0.08, 1.0) : vec3(0.0);
          gl_Position = projectionMatrix * eye;
          // Counts as a little nearer than it is, so that no hull or wave cuts a puff along a hard line.
          vec4 nearer = projectionMatrix * vec4(eye.xy, min(eye.z + size * 0.6, -1.0), 1.0);
          gl_Position.z = nearer.z / nearer.w * gl_Position.w;
        }`,
      fragmentShader: /* glsl */ `
        ${COMMON_GLSL}
        uniform sampler2D uPuff;
        varying vec2 vUv, vTurn;
        varying vec4 vTint;
        varying vec3 vLight;
        varying float vFog, vAge, vKind;
        void main() {
          vec4 puff = texture2D(uPuff, vUv);
          float fade = min(1.0, (1.0 - vAge) * 1.6);
          if (vKind > 2.5 && vKind < 3.5) {
            vec2 q = abs(vUv - 0.5) * 2.0;
            float a = (1.0 - q.x) * (1.0 - q.y * q.y) * fade;
            gl_FragColor = vec4(vTint.rgb * a * (1.0 - vFog), a * 0.4);
            return;
          }
          if (vKind > 3.5) {
            vec2 q = abs(vUv - 0.5) * 2.0;
            if (q.x + q.y * 0.7 > 0.9) discard;
            vec3 c = vTint.rgb * (uLevel * 0.7 + SUN_COLOR * 0.4 + vLight);
            gl_FragColor = vec4(mix(c, uHaze, vFog), 1.0);
            return;
          }
          if (vKind > 1.5) {
            // Flames: white-hot at first, then orange, then torn apart.
            float body = smoothstep(vAge * 0.75, vAge * 0.75 + 0.45, puff.b);
            vec3 c = vTint.rgb * mix(vec3(1.5, 1.5, 1.6), vec3(0.7, 0.45, 0.3), min(1.0, vAge * 1.6)) * body;
            gl_FragColor = vec4(c * vTint.a * fade * (1.0 - vFog), body * vTint.a * fade * 0.35);
            return;
          }
          float body = vKind > 0.5 ? max(puff.a * 0.7, puff.b * 0.5) * smoothstep(1.0, 0.45, length(vUv - 0.5) * 2.0) : smoothstep(vAge * 0.7, vAge * 0.7 + 0.5, puff.b);
          float a = body * vTint.a * fade * smoothstep(0.0, 0.04, vAge);
          if (a < 0.004) discard;
          vec2 n = puff.rg * 2.0 - 1.0;
          n = mat2(vTurn.x, vTurn.y, -vTurn.y, vTurn.x) * n;
          vec3 to = mat3(viewMatrix) * uLightDir;
          float facing = dot(vec3(n, sqrt(max(0.0, 1.0 - dot(n, n)))), to);
          float through = vKind > 0.5 ? 0.35 : 0.1; // light shines through spray
          // Many layers of smoke even out the colour of the light.
          vec3 sun = mix(SUN_COLOR, vec3(dot(SUN_COLOR, vec3(0.33))), 0.9);
          vec3 c = vTint.rgb * (uLevel * 0.55 + sun * 0.62 * mix(max(facing * 0.5 + 0.5, 0.0) * 1.2, 1.0, through) + vLight);
          gl_FragColor = vec4(mix(c, uHaze, vFog) * a, a);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  set wind(v: { x: number; z: number }) { this.uniforms.uWind.value.set(v.x, 0, v.z); }

  emit(p: Partial<Particle> & { x: number; y: number; z: number }): void {
    const at = this.next * STRIDE;
    const life = p.life ?? 1;
    const own = p.ago === undefined ? 0 : 1;
    const born = this.clocks[own]! - (p.ago ?? 0);
    this.data.set([
      p.x, p.y, p.z, born, p.vx ?? 0, p.vy ?? 0, p.vz ?? 0, life, p.r ?? 1, p.g ?? 1, p.b ?? 1, p.alpha ?? 1,
      p.size ?? 1, p.grow ?? 0, p.gravity ?? 0, p.slow ?? 0, p.kind ?? SMOKE, Math.random(), p.windage ?? 0, own,
    ], at);
    this.next = (this.next + 1) % CAPACITY;
    this.fresh++;
    this.busy[own] = Math.max(this.busy[own]!, born + life);
  }
  /** Calls `make` about `n` times, fewer on lower settings. */
  burst(n: number, make: (i: number) => void): void {
    const count = n * this.share;
    const whole = Math.floor(count) + (Math.random() < count % 1 ? 1 : 0);
    for (let i = 0; i < whole; i++) make(i);
  }

  /** The ships have moved on by this many seconds. To be called before anything is given off in the new frame. */
  advance(seconds: number): void { this.tick(1, seconds); }

  private tick(i: 0 | 1, seconds: number): void {
    this.clocks[i]! += seconds;
    if (this.clocks[i]! <= CLOCK) return;
    this.clocks[i]! -= CLOCK;
    this.busy[i]! -= CLOCK;
    for (let k = 0; k < CAPACITY; k++) if (this.data[k * STRIDE + 19] === i) this.data[k * STRIDE + 3]! -= CLOCK;
    this.stale = true;
  }

  update(dt: number): void {
    const b = this.buffer;
    if (this.fresh) {
      // Send only what is new. Three.js empties this list once it has sent it.
      const n = Math.min(this.fresh, CAPACITY);
      const head = Math.min(n, CAPACITY - this.from);
      if (n === CAPACITY) b.addUpdateRange(0, CAPACITY * STRIDE);
      else {
        b.addUpdateRange(this.from * STRIDE, head * STRIDE);
        if (n > head) b.addUpdateRange(0, (n - head) * STRIDE);
      }
      b.needsUpdate = true;
      this.from = this.next;
      this.fresh = 0;
    }
    this.tick(0, dt);
    if (this.stale) {
      this.stale = false;
      b.clearUpdateRanges();
      b.needsUpdate = true;
    }
    this.uniforms.uNow.value = [...this.clocks];
    this.mesh.visible = this.busy.some((until, i) => until > this.clocks[i]!);
  }
}
