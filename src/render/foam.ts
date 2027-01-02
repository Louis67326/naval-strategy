import {
  BufferAttribute, BufferGeometry, Camera, Color, CustomBlending, DoubleSide, DynamicDrawUsage,
  LinearFilter, Mesh, OneFactor, MaxEquation, Scene, ShaderMaterial, Vector2, WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import type { Ship } from '../sim/ship';
import { vec } from '../sim/math';

const SIZE = 1400;
const RESOLUTION = 1024;
const TRAIL_POINTS = 90;
/** Wakes drawn at once; only ships inside the map count. */
const MAX_TRAILS = 12;
const TRAIL_SPACING = 7;
const TRAIL_SECONDS = 75;
const MAX_RINGS = 24;
const RING_SECONDS = 9;
const MAX_OIL = 60;
const OIL_SECONDS = 420;

interface TrailPoint { x: number; z: number; time: number; strength: number }
interface Ring { x: number; z: number; time: number }

/** Top-down picture of wakes and splash foam around the camera, read by the ocean shader. */
export class FoamMap {
  readonly size = SIZE;
  readonly centre = new Vector2();
  readonly target = new WebGLRenderTarget(RESOLUTION, RESOLUTION, {
    depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter,
  });
  private readonly scene = new Scene();
  private readonly camera = new Camera();
  private readonly uniforms = { uHalf: { value: SIZE / 2 } };
  private readonly trails = new Map<Ship, TrailPoint[]>();
  private readonly rings: Ring[] = [];
  private readonly oil: (Ring & { size: number })[] = [];
  private readonly positions: Float32Array;
  private readonly data: Float32Array;
  private readonly geometry = new BufferGeometry();

  constructor(private readonly ships: readonly Ship[]) {
    const quads = MAX_TRAILS * TRAIL_POINTS + MAX_RINGS + MAX_OIL;
    this.positions = new Float32Array(quads * 4 * 3);
    this.data = new Float32Array(quads * 4 * 4);
    const index = new Uint32Array(quads * 6);
    for (let q = 0; q < quads; q++) index.set([0, 1, 2, 1, 3, 2].map((v) => v + q * 4), q * 6);
    this.geometry.setAttribute('position', new BufferAttribute(this.positions, 3).setUsage(DynamicDrawUsage));
    this.geometry.setAttribute('data', new BufferAttribute(this.data, 4).setUsage(DynamicDrawUsage));
    this.geometry.setIndex(new BufferAttribute(index, 1));
    const mesh = new Mesh(this.geometry, new ShaderMaterial({
      uniforms: this.uniforms,
      side: DoubleSide, depthTest: false, depthWrite: false, transparent: true,
      blending: CustomBlending, blendEquation: MaxEquation, blendSrc: OneFactor, blendDst: OneFactor,
      vertexShader: /* glsl */ `
        uniform float uHalf;
        attribute vec4 data; // u, v, strength, 1 for a ring or 2 for oil
        varying vec4 vData;
        void main() { vData = data; gl_Position = vec4(position.xz / uHalf, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec4 vData;
        void main() {
          float across = abs(vData.x);
          float wake = smoothstep(1.0, 0.8, across) * (0.45 + 0.55 * smoothstep(0.35, 0.85, across));
          float r = length(vData.xy);
          float ring = smoothstep(1.0, 0.6, r);
          if (vData.w > 1.5) { gl_FragColor = vec4(0.0, smoothstep(1.0, 0.1, r) * vData.z, 0.0, 1.0); return; }
          gl_FragColor = vec4(mix(wake, ring, vData.w) * vData.z, 0.0, 0.0, 1.0);
        }`,
    }));
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  addSplash(x: number, z: number, time: number): void {
    this.rings.push({ x, z, time });
    if (this.rings.length > MAX_RINGS) this.rings.shift();
  }

  addOil(x: number, z: number, time: number, size: number): void {
    this.oil.push({ x, z, time, size });
    if (this.oil.length > MAX_OIL) this.oil.shift();
  }

  /** Call once per simulation step batch. */
  record(time: number): void {
    for (const ship of this.trails.keys()) if (!this.ships.includes(ship)) this.trails.delete(ship);
    for (const ship of this.ships) {
      let trail = this.trails.get(ship);
      if (!trail) this.trails.set(ship, trail = []);
      const bow = ship.toWorld(vec(ship.spec.length * 0.47, 0, 0));
      const last = trail[trail.length - 1];
      // The sea closes over a sinking ship: its wake dies away in a few seconds and no new one forms.
      if (ship.lost) { for (const p of trail) p.strength *= 0.975; continue; }
      if (last && Math.hypot(bow.x - last.x, bow.z - last.z) < TRAIL_SPACING) continue;
      trail.push({ x: bow.x, z: bow.z, time, strength: ship.submerged ? 0 : Math.min(1, Math.abs(ship.speed) / 9) });
      if (trail.length >= TRAIL_POINTS) trail.shift();
    }
  }

  centreOn(focus: { x: number; z: number }, time: number): void {
    // Move in whole texels so that foam does not crawl as the view follows a ship.
    const texel = SIZE / RESOLUTION;
    this.centre.set(Math.round(focus.x / texel) * texel, Math.round(focus.z / texel) * texel);
    let quad = 0;
    const near = this.ships.filter((s) =>
      Math.hypot(s.position.x - focus.x, s.position.z - focus.z) < SIZE).slice(0, MAX_TRAILS);
    for (const ship of near) quad = this.writeTrail(ship, time, quad);
    for (const ring of this.rings) {
      const age = (time - ring.time) / RING_SECONDS;
      if (age < 0 || age >= 1) continue;
      const r = 4 + 9 * Math.sqrt(age);
      for (let i = 0; i < 4; i++) {
        const u = i & 1 ? 1 : -1;
        const v = i & 2 ? 1 : -1;
        this.vertex(quad * 4 + i, ring.x + u * r, ring.z + v * r, u, v, 1 - age, 1);
      }
      quad++;
    }
    for (const spot of this.oil) {
      const age = (time - spot.time) / OIL_SECONDS;
      if (age < 0 || age >= 1) continue;
      const r = (7 + 55 * Math.sqrt(age)) * spot.size;
      for (let i = 0; i < 4; i++) {
        const u = i & 1 ? 1 : -1;
        const v = i & 2 ? 1 : -1;
        this.vertex(quad * 4 + i, spot.x + u * r, spot.z + v * r, u, v, Math.min(1, 1.5 * (1 - age)), 2);
      }
      quad++;
    }
    this.geometry.setDrawRange(0, quad * 6);
    this.geometry.attributes.position!.needsUpdate = true;
    this.geometry.attributes.data!.needsUpdate = true;
  }

  render(renderer: WebGLRenderer): void {
    const previous = renderer.getRenderTarget();
    const clear = renderer.getClearColor(new Color());
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(previous);
    renderer.setClearColor(clear);
  }

  private vertex(i: number, x: number, z: number, u: number, v: number, strength: number, ring: number): void {
    this.positions.set([x - this.centre.x, 0, z - this.centre.y], i * 3);
    this.data.set([u, v, strength, ring], i * 4);
  }

  private writeTrail(ship: Ship, time: number, quad: number): number {
    const bow = ship.toWorld(vec(ship.spec.length * 0.47, 0, 0));
    const points = [...(this.trails.get(ship) ?? []), { x: bow.x, z: bow.z, time, strength: ship.submerged || ship.lost ? 0 : Math.min(1, Math.abs(ship.speed) / 9) }];
    let previous: { lx: number; lz: number; rx: number; rz: number; s: number } | null = null;
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!;
      const a = points[Math.max(0, i - 1)]!;
      const b = points[Math.min(points.length - 1, i + 1)]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const nx = -(b.z - a.z) / len;
      const nz = (b.x - a.x) / len;
      const age = time - p.time;
      // Fans out quickly beside the hull, then slowly behind the ship.
      const travelled = age * (1 + 9 * p.strength);
      const width = ship.spec.beam * (0.1 + 0.62 * Math.min(1, travelled / (ship.spec.length * 0.35)))
        + travelled * 0.035;
      const s = p.strength * Math.max(0, 1 - age / TRAIL_SECONDS) ** 1.3 * (i === 0 ? 0 : 1);
      const edge = { lx: p.x - nx * width, lz: p.z - nz * width, rx: p.x + nx * width, rz: p.z + nz * width, s };
      if (previous && (s > 0.02 || previous.s > 0.02)) {
        this.vertex(quad * 4, previous.lx, previous.lz, -1, 0, previous.s, 0);
        this.vertex(quad * 4 + 1, previous.rx, previous.rz, 1, 0, previous.s, 0);
        this.vertex(quad * 4 + 2, edge.lx, edge.lz, -1, 0, s, 0);
        this.vertex(quad * 4 + 3, edge.rx, edge.rz, 1, 0, s, 0);
        quad++;
      }
      previous = edge;
    }
    return quad;
  }
}
