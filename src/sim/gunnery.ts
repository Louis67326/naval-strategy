import { GRAVITY, add, approach, clamp, length, scale, unrotate, rotate, vec, wrapAngle, type Rng, type Vec3 } from './math';
import type { ShellKind } from './damage';
import type { Ship } from './ship';
import type { GunSpec } from './shipSpec';

export interface Shell {
  id: number;
  ownerId: number;
  /** Fired by someone else's ship. */
  foreign?: boolean;
  position: Vec3;
  prevPosition: Vec3;
  velocity: Vec3;
  drag: number;
  age: number;
  calibre: number;
  kind: ShellKind;
}

/** One step of flight under gravity and air drag (midpoint method). */
export function flyShell(position: Vec3, velocity: Vec3, drag: number, dt: number): { position: Vec3; velocity: Vec3 } {
  const acceleration = (v: Vec3): Vec3 => {
    const d = -drag * length(v);
    return vec(v.x * d, v.y * d - GRAVITY, v.z * d);
  };
  const mid = add(velocity, scale(acceleration(velocity), dt / 2));
  return { position: add(position, scale(mid, dt)), velocity: add(velocity, scale(acceleration(mid), dt)) };
}

export interface FiringSolution {
  /** World-space unit vector for the barrel. */
  direction: Vec3;
  timeOfFlight: number;
  /** Predicted impact point. */
  impact: Vec3;
}

const SOLVER_DT = 1 / 30;
const LOFT_LIMIT = Math.PI / 4;

/** Height relative to the muzzle when a shell has covered `range` metres; null if it never does. */
function heightAtRange(gun: GunSpec, elevation: number, range: number, floor: number): number | null {
  // The same sums as flyShell, written out in plain numbers: this runs thousands of times a second.
  const half = SOLVER_DT / 2;
  let x = 0;
  let y = 0;
  let vx = gun.muzzleSpeed * Math.cos(elevation);
  let vy = gun.muzzleSpeed * Math.sin(elevation);
  for (let i = 0; i < 3000; i++) {
    const d = -gun.drag * Math.sqrt(vx * vx + vy * vy);
    const mx = vx + vx * d * half;
    const my = vy + (vy * d - GRAVITY) * half;
    const nx = x + mx * SOLVER_DT;
    const ny = y + my * SOLVER_DT;
    if (nx >= range) return y + (ny - y) * ((range - x) / (nx - x));
    const e = -gun.drag * Math.sqrt(mx * mx + my * my);
    vx += mx * e * SOLVER_DT;
    vy += (my * e - GRAVITY) * SOLVER_DT;
    if (vy < 0 && ny < floor) return null;
    x = nx;
    y = ny;
  }
  return null;
}

function elevationFor(gun: GunSpec, range: number, drop: number): number | null {
  const reaches = (e: number): boolean => {
    const h = heightAtRange(gun, e, range, Math.min(drop, 0) - 1);
    return h !== null && h >= drop;
  };
  let lo = gun.minElevation;
  let hi = Math.min(LOFT_LIMIT, gun.maxElevation);
  if (!reaches(hi)) return null;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (reaches(mid)) hi = mid; else lo = mid;
  }
  return hi;
}

/**
 * Where to point the gun to hit a target moving at constant velocity from a moving ship.
 * Fires a trial shell, measures the miss, shifts the aim by it and repeats.
 * Returns null when out of range.
 */
export function solveFiring(
  gun: GunSpec, muzzle: Vec3, ownVelocity: Vec3, target: Vec3, targetVelocity: Vec3,
): FiringSolution | null {
  let aimX = target.x;
  let aimZ = target.z;
  let solution: FiringSolution | null = null;
  for (let pass = 0; pass < 5; pass++) {
    const dx = aimX - muzzle.x;
    const dz = aimZ - muzzle.z;
    const range = Math.hypot(dx, dz);
    if (range < 1) return null;
    const elevation = elevationFor(gun, range, target.y - muzzle.y);
    if (elevation === null) return null;
    const c = Math.cos(elevation) / range;
    const direction = vec(dx * c, Math.sin(elevation), dz * c);

    // Trial shot, followed until it reaches the target's distance.
    let p = muzzle;
    let v = add(scale(direction, gun.muzzleSpeed), ownVelocity);
    let t = 0;
    const reach = (q: Vec3): number => {
      const tx = target.x + targetVelocity.x * t - muzzle.x;
      const tz = target.z + targetVelocity.z * t - muzzle.z;
      return ((q.x - muzzle.x) * tx + (q.z - muzzle.z) * tz) / (tx * tx + tz * tz);
    };
    while (t < 100) {
      const next = flyShell(p, v, gun.drag, SOLVER_DT);
      t += SOLVER_DT;
      // Above the target plane until it falls through, or passes the target if firing upwards.
      const fell = next.velocity.y < 0 && next.position.y <= target.y;
      if (fell || (target.y > muzzle.y && reach(next.position) >= 1)) {
        const f = fell ? clamp((p.y - target.y) / (p.y - next.position.y), 0, 1) : 1;
        p = add(p, scale(add(next.position, scale(p, -1)), f));
        t -= SOLVER_DT * (1 - f);
        break;
      }
      p = next.position;
      v = next.velocity;
    }
    solution = { direction, timeOfFlight: t, impact: p };
    aimX += target.x + targetVelocity.x * t - p.x;
    aimZ += target.z + targetVelocity.z * t - p.z;
  }
  return solution;
}

export type GunStatus = 'idle' | 'out-of-range' | 'blocked' | 'turning' | 'loading' | 'ready' | 'damaged';

/** A turret: turns at a limited rate, holds its aim as the ship rolls, and reloads. */
export class Gun {
  /** Radians from the mount's facing, positive clockwise. */
  traverse = 0;
  elevation = 0;
  cooldown = 0;
  status: GunStatus = 'idle';
  solution: FiringSolution | null = null;

  /** `systemId` is the gun's entry in the ship's damage report. */
  constructor(readonly spec: GunSpec, readonly systemId: string) {}

  private localDirection(): Vec3 {
    const c = Math.cos(this.elevation);
    const a = this.spec.facing + this.traverse;
    return vec(c * Math.cos(a), Math.sin(this.elevation), c * Math.sin(a));
  }

  muzzle(ship: Ship): Vec3 {
    return ship.toWorld(add(this.spec.pivot, scale(this.localDirection(), this.spec.barrelLength)));
  }

  step(dt: number, ship: Ship, hasTarget: boolean): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (ship.lost || ship.damage.output(this.systemId) === 0 || this.spec.rail && ship.damage.output('engine') < 0.5) { this.status = 'damaged'; return; }
    let traverse = 0;
    let elevation = 0;
    let blocked = false;
    if (this.solution) {
      const want = unrotate(ship.orientation, this.solution.direction);
      const t = wrapAngle(Math.atan2(want.z, want.x) - this.spec.facing);
      const e = Math.asin(clamp(want.y, -1, 1));
      traverse = clamp(t, -this.spec.maxTraverse, this.spec.maxTraverse);
      elevation = clamp(e, this.spec.minElevation, this.spec.maxElevation);
      blocked = traverse !== t || elevation !== e;
    }
    // Plain difference, never wrapped: the turret may not swing through its own superstructure.
    this.traverse = approach(this.traverse, traverse, this.spec.traverseRate * dt);
    this.elevation = approach(this.elevation, elevation, this.spec.elevationRate * dt);
    const aligned = Math.abs(this.traverse - traverse) < 0.001 && Math.abs(this.elevation - elevation) < 0.001;

    if (!hasTarget) this.status = 'idle';
    else if (!this.solution) this.status = 'out-of-range';
    else if (blocked) this.status = 'blocked';
    else if (!aligned) this.status = 'turning';
    else this.status = this.cooldown > 0 ? 'loading' : 'ready';
  }

  /** Fires every barrel if ready. */
  salvo(ship: Ship, nextId: () => number, rng: Rng, kind: ShellKind = 'HE'): Shell[] {
    if (this.status !== 'ready') return [];
    this.cooldown = this.spec.reload;
    this.status = 'loading';
    return Array.from({ length: this.spec.barrels }, (_, i) => this.shot(ship, nextId(), rng, kind, i - (this.spec.barrels - 1) / 2));
  }

  /** One shell, from a barrel so many places to the side of the middle of the turret. */
  private shot(ship: Ship, id: number, rng: Rng, kind: ShellKind, place: number): Shell {
    const local = this.localDirection();
    const level = Math.hypot(local.x, local.z) || 1;
    const off = (place * this.spec.calibre * 7) / 1000;
    const position = ship.toWorld(add(add(this.spec.pivot, scale(local, this.spec.barrelLength)), vec((-local.z / level) * off, 0, (local.x / level) * off)));
    const spread = this.spec.dispersion;
    const bent = vec(
      local.x + spread * rng.gaussian(), local.y + spread * rng.gaussian(), local.z + spread * rng.gaussian());
    const direction = rotate(ship.orientation, scale(bent, 1 / length(bent)));
    return {
      id, ownerId: ship.id, foreign: ship.foreign !== null, position, prevPosition: position,
      velocity: add(scale(direction, this.spec.muzzleSpeed), ship.velocity),
      drag: this.spec.drag, age: 0, calibre: this.spec.calibre, kind,
    };
  }
}
