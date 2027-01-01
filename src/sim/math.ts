export interface Vec3 { x: number; y: number; z: number }
export interface Quat { x: number; y: number; z: number; w: number }

export const GRAVITY = 9.81;
export const SEA_DENSITY = 1025;
export const KNOT = 0.514444;

export const vec = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3): Vec3 => vec(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a: Vec3, b: Vec3): Vec3 => vec(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a: Vec3, s: number): Vec3 => vec(a.x * s, a.y * s, a.z * s);
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const length = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
/** Move `from` towards `to` by at most `maxStep`. */
export const approach = (from: number, to: number, maxStep: number): number =>
  from + clamp(to - from, -maxStep, maxStep);
/** Wrap an angle to (-PI, PI]. */
export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Rotate v by q. */
export function rotate(q: Quat, v: Vec3): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return vec(
    v.x + q.w * tx + q.y * tz - q.z * ty,
    v.y + q.w * ty + q.z * tx - q.x * tz,
    v.z + q.w * tz + q.x * ty - q.y * tx,
  );
}

export const conjugate = (q: Quat): Quat => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
export const unrotate = (q: Quat, v: Vec3): Vec3 => rotate(conjugate(q), v);

/** Advance orientation by world-space angular velocity w over dt. */
export function integrateQuat(q: Quat, w: Vec3, dt: number): Quat {
  const h = dt / 2;
  const x = q.x + h * (w.x * q.w + w.y * q.z - w.z * q.y);
  const y = q.y + h * (w.y * q.w + w.z * q.x - w.x * q.z);
  const z = q.z + h * (w.z * q.w + w.x * q.y - w.y * q.x);
  const s = q.w - h * (w.x * q.x + w.y * q.y + w.z * q.z);
  const n = 1 / Math.hypot(x, y, z, s);
  return { x: x * n, y: y * n, z: z * n, w: s * n };
}

/** Orientation of a level ship on a compass heading (radians clockwise from north). */
export function quatFromHeading(heading: number): Quat {
  const half = (Math.PI / 2 - heading) / 2;
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
}

/** Compass bearing of a horizontal direction, 0..2PI clockwise from north (-Z). */
export function bearingOf(dx: number, dz: number): number {
  const b = Math.atan2(dx, -dz);
  return b < 0 ? b + 2 * Math.PI : b;
}

/** Small seeded generator (mulberry32) so that every run is repeatable. */
export class Rng {
  constructor(private state: number) {}
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(lo: number, hi: number): number { return lo + (hi - lo) * this.next(); }
  /** Normally distributed, mean 0, standard deviation 1. */
  gaussian(): number {
    return Math.sqrt(-2 * Math.log(1 - this.next())) * Math.cos(2 * Math.PI * this.next());
  }
}
