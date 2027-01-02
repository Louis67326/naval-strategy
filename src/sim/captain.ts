import { approach, bearingOf, clamp } from './math';
import type { Point } from './navigation';
import { PERISCOPE_DEPTH, detects, inSight } from './sensors';
import type { Ship } from './ship';
import { armed } from './shipSpec';
import type { World } from './world';

/** Further than this from where it should be, a ship plans a way round land. */
const FAR = 1500;
const REPLAN = 45;
const GUN_RANGE = 4500;
const HEAVY_RANGE = 9000;
/** How far off a ship opens fire with its guns. */
export const gunReach = (ship: Ship): number => ship.spec.guns?.[0]?.reach ?? ((ship.spec.guns?.[0]?.calibre ?? 0) > 200 ? HEAVY_RANGE : GUN_RANGE);

/** Ship handling shared by everyone's officers: passages, keeping station and gun actions. */
export class Captain {
  constructor(private readonly world: World) {}

  private away(ship: Ship, p: Point): number { return Math.hypot(p.x - ship.position.x, p.z - ship.position.z); }

  /** Full speed to a distant point by a safe way. */
  travel(ship: Ship, to: Point): void {
    ship.dockedAt = null;
    const { time } = this.world;
    if (!ship.course || time >= ship.course.planAt) {
      ship.course = { path: this.world.passage(ship.position, to, []) ?? [], planAt: time + REPLAN };
    }
    if (this.world.standOff(ship)) return;
    const { path } = ship.course;
    if (path.length > 1 && this.away(ship, path[0]!) < ship.spec.length * 1.5) path.shift();
    const error = this.world.steerTowards(ship, path.length > 1 ? path[0]! : to, this.world.avoidance(ship));
    ship.throttleOrder = Math.abs(error) > 0.6 ? 0.4 : 1;
  }

  /** Take and hold a place, either at rest (no velocity) or on a moving ship's beam. */
  keepStation(ship: Ship, point: Point, moving: Point | null, dt: number, drift = 300): void {
    const distance = this.away(ship, point);
    // Far off, or with a headland between: go round by a safe way.
    if (distance > FAR || this.world.landAhead(ship, point) || !this.world.openWater(ship, point)) { this.travel(ship, point); return; }
    ship.course = null;
    if (!moving && distance < (Math.abs(ship.speed) < 1 ? drift : 150)) {
      ship.rudderOrder = 0;
      ship.throttleOrder = approach(ship.throttleOrder, clamp(-0.3 * ship.speed, -0.4, 0), dt);
      return;
    }
    if (this.world.standOff(ship)) return;
    const v = moving ?? { x: 0, z: 0 };
    // Aim at where the station will be, so the ship settles on a parallel course.
    const lead = moving ? 45 : 0;
    const error = this.world.steerTowards(ship, { x: point.x + v.x * lead, z: point.z + v.z * lead }, this.world.avoidance(ship));
    const f = ship.forward;
    const behind = (point.x - ship.position.x) * f.x + (point.z - ship.position.z) * f.z;
    const wanted = moving ? Math.hypot(v.x, v.z) + 0.015 * behind : 0.012 * distance;
    ship.throttleOrder = clamp(wanted / ship.spec.maxSpeed, Math.abs(error) > 1 ? 0.25 : 0.1, 1);
  }

  /** Close to gun range, then circle so that every gun bears. */
  fight(ship: Ship, foe: Ship): void {
    const range = this.away(ship, foe.position);
    const far = gunReach(ship) / GUN_RANGE;
    if (range > 3000 * far || !inSight(this.world.land!, ship.position, foe.position)) { this.travel(ship, foe.position); return; }
    ship.dockedAt = null;
    ship.course = null;
    const bearing = bearingOf(foe.position.x - ship.position.x, foe.position.z - ship.position.z);
    const swing = range > 1800 * far ? 0.6 : range < 1000 * far ? 2.1 : 1.35;
    let best = bearing;
    let room = -Infinity;
    for (const side of ship.id % 2 ? [1, -1] : [-1, 1]) {
      const h = bearing + side * swing;
      const clear = Math.min(500, this.world.land!.shoreDistance(ship.position.x + Math.sin(h) * 600, ship.position.z - Math.cos(h) * 600));
      if (clear > room) { room = clear; best = h; }
    }
    this.world.steerTowards(ship, { x: ship.position.x + Math.sin(best) * 1000, z: ship.position.z - Math.cos(best) * 1000 }, this.world.avoidance(ship));
    ship.throttleOrder = foe.submerged ? 0.55 : 0.85; // slow enough to go on hearing it
  }

  /** Submarine tactics: creep up under water, fire, then slip away deep while the torpedoes run. */
  stalk(ship: Ship, foe: Ship): void {
    const range = this.away(ship, foe.position);
    const running = this.world.ordnance.items.some((m) => (m.kind === 'torpedo' || m.kind === 'cruise') && m.ownerId === ship.id);
    if (!running && range > 1800) {
      ship.depthOrder = PERISCOPE_DEPTH;
      this.travel(ship, foe.position);
      ship.throttleOrder = Math.min(ship.throttleOrder, range > 4000 ? 1 : 0.5);
      return;
    }
    ship.depthOrder = running ? 100 : PERISCOPE_DEPTH;
    const far = { x: 2 * ship.position.x - foe.position.x, z: 2 * ship.position.z - foe.position.z };
    if (this.world.land!.shoreDistance(far.x, far.z) > 400) { ship.course = null; this.world.steerTowards(ship, far, this.world.avoidance(ship)); } else this.travel(ship, foe.position);
    ship.throttleOrder = 0.4;
  }

  /** Missiles from a distance, torpedoes closer in, no more than two of each at a time. */
  launch(ship: Ship, foe: Ship | null, missiles: boolean): void {
    if (!foe || !ship.stores) return;
    const { ordnance } = this.world;
    const range = this.away(ship, foe.position);
    const running = (...kinds: string[]): number => ordnance.items.filter((m) => kinds.includes(m.kind) && m.ownerId === ship.id).length;
    if (missiles && range > 2000 && running('missile', 'supersonic', 'cruise') < 2) {
      const kind = (['supersonic', 'missiles', 'cruise'] as const).find((k) => ship.stores![k] && !ordnance.byAir(ship, k) && !ordnance.problem(ship, k, foe));
      if (kind && detects(this.world, ship, foe)) ordnance.launch(ship.id, kind, foe.id);
    }
    if (foe.submerged && running('charge') < 2 && !ordnance.problem(ship, 'charges', foe) && detects(this.world, ship, foe)) ordnance.launch(ship.id, 'charges', foe.id);
    if (ship.spec.helicopters) {
      const load = ship.spec.jets ? 'missiles' : 'torpedoes';
      if (this.world.air.from(ship).filter((h) => h.targetId === foe.id).length + running('torpedo') < 2 && !ordnance.problem(ship, load, foe)) ordnance.launch(ship.id, load, foe.id);
      return;
    }
    // Lay off long shots: a ship that turns and runs can outlast a torpedo.
    for (const [kind, far] of [['heavy', 4500], ['torpedoes', 2800]] as const) {
      if (range < far && running('torpedo', 'heavy') < 2 && !ordnance.problem(ship, kind, foe) && detects(this.world, ship, foe)) ordnance.launch(ship.id, kind, foe.id);
    }
  }

  /** Can this ship fire on another now? Nobody shoots into a harbour. */
  canEngage(ship: Ship, foe: Ship): boolean {
    return !foe.lost && !foe.submerged && this.away(ship, foe.position) < gunReach(ship)
      && !this.world.land!.harbourAt(foe.position.x, foe.position.z)
      && !this.world.land!.harbourAt(ship.position.x, ship.position.z)
      && inSight(this.world.land!, ship.position, foe.position);
  }

  /** Point the guns and open fire, or cease fire. Merchants are shot at above the water, to stop and not sink them. `scatter` is the gunners' error, in radians. */
  shoot(ship: Ship, foe: Ship | null, scatter: number): void {
    const arm = this.world.weapons(ship.id);
    if (!arm) return;
    const target = foe && this.canEngage(ship, foe) ? foe : null;
    if (!target) { if (arm.trigger) this.world.setTrigger(ship.id, false); return; }
    if (arm.aim?.kind !== 'ship' || arm.aim.shipId !== target.id) this.world.setAim(ship.id, { kind: 'ship', shipId: target.id });
    this.world.setAimHeight(ship.id, armed(target.spec) ? 'waterline' : 'deck');
    this.world.setScatter(ship.id, scatter);
    this.world.setTrigger(ship.id, true);
  }
}
