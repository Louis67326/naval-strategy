import { bearingOf, clamp, vec, wrapAngle, type Vec3 } from './math';
import type { Point } from './navigation';
import type { Ship } from './ship';
import type { Result } from './trade';
import type { World } from './world';

/** A helicopter in the air. Those in the hangar are only counted. */
export interface Helicopter {
  id: number;
  homeId: number;
  position: Vec3;
  prevPosition: Vec3;
  heading: number;
  speed: number;
  /** Ship it is to attack, or null if it is only looking. */
  targetId: number | null;
  /** Where to look. Null: round the ship it came from. */
  goal: Point | null;
  /** Still has its torpedo. */
  armed: boolean;
  returning: boolean;
  /** When it has to turn for home. */
  until: number;
}
export interface AirState { aloft: Helicopter[]; hangars: [shipId: number, readyAt: number[]][] }

const SPEED = 75;
const TURN = 0.45;
const HEIGHT = 70;
export const HELICOPTER_REACH = 15_000;
const ENDURANCE = 720;
/** Seconds on deck between flights. */
const TURNAROUND = 90;
/** How far it sees a ship, and how far its sonar on a cable hears a submarine, above and below the layer. */
const SIGHT = 8000;
const DIP = [2800, 1800] as const;
const DROP_RANGE = 850;
const CIRCLE = 1500;
const WATCH = 3500;

const ok = (message: string): Result => ({ ok: true, message });
const fail = (message: string): Result => ({ ok: false, message });
const gap = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Helicopters: eyes and torpedoes far beyond the reach of the ship that carries them. */
export class Air {
  aloft: Helicopter[] = [];
  /** When each helicopter in a hangar can fly again. */
  private readonly hangars = new Map<number, number[]>();

  constructor(private readonly world: World) {}

  save(): AirState { return JSON.parse(JSON.stringify({ aloft: this.aloft, hangars: [...this.hangars] })) as AirState; }
  restore(s: AirState): void {
    this.aloft = s.aloft;
    this.hangars.clear();
    for (const [id, ready] of s.hangars) this.hangars.set(id, ready);
  }

  private hangar(ship: Ship): number[] {
    let hangar = this.hangars.get(ship.id);
    if (!hangar) this.hangars.set(ship.id, hangar = new Array<number>(ship.spec.helicopters ?? 0).fill(0));
    return hangar;
  }
  ready(ship: Ship): number { return ship.spec.helicopters ? this.hangar(ship).filter((t) => t <= this.world.time).length : 0; }
  from(ship: Ship): Helicopter[] { return this.aloft.filter((h) => h.homeId === ship.id); }

  /** Why no helicopter can take off now, or null if one can. */
  problem(ship: Ship): string | null {
    if (!ship.spec.helicopters) return 'No helicopters';
    if (ship.lost) return 'Sinking';
    if (ship.dockedAt !== null) return 'Not in harbour';
    if (Math.abs(ship.roll) > 0.15) return 'Deck not level';
    if (!this.ready(ship)) return this.hangar(ship).length ? 'Getting ready' : 'All in the air';
    return null;
  }

  private takeOff(ship: Ship, targetId: number | null, goal: Point | null): void {
    const hangar = this.hangar(ship);
    hangar.splice(hangar.findIndex((t) => t <= this.world.time), 1);
    const position = vec(ship.position.x, ship.spec.freeboard + 6, ship.position.z);
    this.aloft.push({
      id: this.world.takeId(), homeId: ship.id, position, prevPosition: position, heading: ship.heading, speed: 0,
      targetId, goal, armed: targetId !== null, returning: false, until: this.world.time + ENDURANCE,
    });
  }

  /** Look around a point, or round the ship itself. */
  search(shipId: number, goal: Point | null): Result {
    const ship = this.world.ship(shipId);
    const problem = this.problem(ship);
    if (problem) return fail(problem);
    if (goal && gap(goal, ship.position) > HELICOPTER_REACH) return fail('Too far for a helicopter.');
    this.takeOff(ship, null, goal && { x: goal.x, z: goal.z });
    return ok(goal ? 'A helicopter is on its way to look.' : 'A helicopter is circling the ship.');
  }
  /** The caller has checked that there is a torpedo to take. */
  attack(ship: Ship, target: Ship): void { this.takeOff(ship, target.id, null); }

  /** What a helicopter in the air can make of a ship: the possible error in metres, or null. */
  sees(target: Ship): number | null {
    let best: number | null = null;
    const clear = (this.world.weather?.sight ?? 1) * 0.5 + 0.5;
    for (const h of this.aloft) {
      const range = gap(h.position, target.position);
      if (range < (target.submerged ? DIP[target.depth > 60 ? 1 : 0] : SIGHT * clear)) best = target.submerged ? Math.min(best ?? Infinity, 0.03 * range) : 0;
      if (best === 0) break;
    }
    return best;
  }

  step(dt: number): void {
    const { world } = this;
    if (world.tick % 600 === 0) this.keepWatch();
    for (const h of [...this.aloft]) {
      const home = world.ships.find((s) => s.id === h.homeId && !s.lost);
      if (!home) { this.aloft.splice(this.aloft.indexOf(h), 1); continue; } // it makes for the nearest airfield
      if (world.time > h.until || home.dockedAt !== null) h.returning = true;
      let goal: Point = home.position;
      let hover = false;
      if (!h.returning && h.targetId !== null) {
        const target = world.ships.find((s) => s.id === h.targetId && !s.lost);
        const contact = world.contacts?.list.get(h.targetId);
        if (!target || target.dockedAt !== null || target.foreign?.surrendered || world.contacts && !contact) h.returning = true;
        else {
          goal = contact ?? target.position;
          if (gap(h.position, target.position) < DROP_RANGE && (!contact || contact.error < 400)) {
            world.ordnance.dropTorpedo(home, target, h.position);
            h.armed = false;
            h.returning = true;
          }
        }
      } else if (!h.returning) {
        const around = h.goal ?? home.position;
        const radius = h.goal ? CIRCLE : WATCH;
        const a = Math.atan2(h.position.z - around.z, h.position.x - around.x) + 0.5;
        goal = { x: around.x + radius * Math.cos(a), z: around.z + radius * Math.sin(a) };
      }
      if (h.returning) {
        goal = home.position;
        hover = true;
      }
      const left = gap(goal, h.position);
      const wanted = hover ? clamp(left * 0.12 + 6, 0, SPEED) : SPEED;
      h.speed += clamp(wanted - h.speed, -12 * dt, 6 * dt);
      const error = wrapAngle(bearingOf(goal.x - h.position.x, goal.z - h.position.z) - h.heading);
      h.heading += clamp(error, -TURN * dt, TURN * dt) * (hover && left < 400 ? 3 : 1);
      const height = hover && left < 250 ? home.spec.freeboard + 4 + left * 0.15 : HEIGHT + Math.max(0, world.land?.height(h.position.x, h.position.z) ?? 0);
      h.prevPosition = h.position;
      h.position = vec(h.position.x + Math.sin(h.heading) * h.speed * dt, h.position.y + clamp(height - h.position.y, -6 * dt, 8 * dt), h.position.z - Math.cos(h.heading) * h.speed * dt);
      if (hover && left < 25) {
        this.aloft.splice(this.aloft.indexOf(h), 1);
        this.hangar(home).push(world.time + TURNAROUND);
        if (h.armed && home.stores) home.stores.torpedoes++;
      }
    }
  }

  /** A carrier on escort duty keeps one helicopter in the air. */
  private keepWatch(): void {
    for (const ship of this.world.mine) {
      if (ship.spec.helicopters && ship.duty?.kind === 'escort' && !ship.duty.paused && !this.from(ship).some((h) => h.targetId === null && !h.returning)) this.search(ship.id, null);
    }
  }
}
