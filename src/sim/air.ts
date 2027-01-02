import { bearingOf, clamp, vec, wrapAngle, type Vec3 } from './math';
import type { Point } from './navigation';
import type { Ship } from './ship';
import type { Result } from './trade';
import type { World } from './world';

/** A helicopter or jet in the air. Those in the hangar are only counted. */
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
  /** Carries a boarding party to the target. */
  board?: boolean;
  /** Hangs over the ship it was sent to. */
  over?: boolean;
  /** Still has its torpedo. */
  armed: boolean;
  returning: boolean;
  /** When it has to turn for home. */
  until: number;
}
export interface AirState { aloft: Helicopter[]; hangars: [shipId: number, readyAt: number[]][] }

export const HELICOPTER_REACH = 15_000;
/** Seconds on deck between flights. */
const TURNAROUND = 90;
interface Craft { speed: number; turn: number; height: number; reach: number; endurance: number; sight: number; drop: number; power: number }
const HELICOPTER: Craft = { speed: 75, turn: 0.45, height: 70, reach: HELICOPTER_REACH, endurance: 720, sight: 8000, drop: 850, power: 1 };
const JET: Craft = { speed: 200, turn: 0.4, height: 240, reach: 20_000, endurance: 840, sight: 11_000, drop: 6000, power: 3 };
const craftOf = (ship: Ship): Craft => (ship.spec.jets ? JET : HELICOPTER);
export const reachOf = (ship: Ship): number => craftOf(ship).reach;
/** How far a boarding party flies, how long it can wait over a ship, and how long until a lost helicopter is replaced. */
const BOARDING = { reach: 8000, stay: 150, replace: 1200 };
/** Chance each second that an angry warship near by shoots it down. */
const SHOT_DOWN = 0.05;
/** How far it sees a ship, and how far its sonar on a cable hears a submarine, above and below the layer. */
const DIP = [2800, 1800] as const;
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
    if (!ship.spec.helicopters) return 'No aircraft';
    if (ship.lost) return 'Sinking';
    if (ship.dockedAt !== null) return 'Not in harbour';
    if (Math.abs(ship.roll) > 0.15) return 'Deck not level';
    if (!this.ready(ship)) return this.hangar(ship).length ? 'Getting ready' : 'All in the air';
    return null;
  }

  private takeOff(ship: Ship, targetId: number | null, goal: Point | null, board = false): void {
    const hangar = this.hangar(ship);
    hangar.splice(hangar.findIndex((t) => t <= this.world.time), 1);
    const position = vec(ship.position.x, ship.spec.freeboard + 6, ship.position.z);
    this.aloft.push({
      id: this.world.takeId(), homeId: ship.id, position, prevPosition: position, heading: ship.heading, speed: 0,
      targetId, goal, armed: targetId !== null && !board, returning: false, until: this.world.time + craftOf(ship).endurance, ...(board ? { board } : {}),
    });
  }

  /** Look around a point, or round the ship itself. */
  search(shipId: number, goal: Point | null): Result {
    const ship = this.world.ship(shipId);
    const problem = this.problem(ship);
    if (problem) return fail(problem);
    const name = ship.spec.jets ? 'jet' : 'helicopter';
    if (goal && gap(goal, ship.position) > reachOf(ship)) return fail(`Too far for a ${name}.`);
    this.takeOff(ship, null, goal && { x: goal.x, z: goal.z });
    return ok(goal ? `A ${name} is on its way to look.` : `A ${name} is circling the ship.`);
  }
  /** The caller has checked that there is a torpedo to take. */
  attack(ship: Ship, target: Ship): void { this.takeOff(ship, target.id, null); }

  /** Why no boarding party can fly to that ship, or null. */
  boardProblem(ship: Ship, target: Ship | null): string | null {
    if (!ship.spec.boarders) return 'No boarding party';
    if (!target?.foreign || target.lost) return 'Tap a ship to aim';
    if (!target.foreign.surrendered) return 'It has not surrendered';
    if (gap(ship.position, target.position) > BOARDING.reach) return 'Too far to board';
    return this.from(ship).some((h) => h.board && h.targetId === target.id) ? 'On its way' : this.problem(ship);
  }
  board(shipId: number, targetId: number): Result {
    const ship = this.world.ship(shipId);
    const target = this.world.ships.find((s) => s.id === targetId) ?? null;
    const problem = this.boardProblem(ship, target);
    if (problem) return fail(problem);
    this.takeOff(ship, targetId, null, true);
    return ok(`A boarding party is flying to ${target!.name}.`);
  }
  /** A boarding party from this ship hangs over that one. */
  over(shipId: number, targetId: number): boolean { return this.aloft.some((h) => h.over && !h.returning && h.homeId === shipId && h.targetId === targetId); }

  /** Shot at by warships that are after the player. */
  private hit(h: Helicopter): boolean {
    const { world } = this;
    const foe = world.ships.find((s) => s.foreign && s.foreign.prey !== null && !s.lost && !s.submerged && (s.spec.closeIn || s.spec.guns || s.spec.laser)
      && gap(s.position, h.position) < (s.spec.closeIn || s.spec.guns?.some((g) => g.flak) ? 2000 : 1200));
    if (!foe || world.rng.next() >= SHOT_DOWN) return false;
    world.report({ type: 'burst', position: h.position });
    world.report({ type: 'news', message: `${foe.name} has shot down one of your aircraft.`, urgent: true });
    return true;
  }

  /** What a helicopter in the air can make of a ship: the possible error in metres, or null. */
  sees(target: Ship): number | null {
    let best: number | null = null;
    const clear = (this.world.weather?.sight ?? 1) * 0.5 + 0.5;
    for (const h of this.aloft) {
      const home = this.world.ships.find((s) => s.id === h.homeId);
      const craft = home ? craftOf(home) : HELICOPTER;
      if (craft === JET && target.submerged) continue;
      const range = gap(h.position, target.position);
      if (range < (target.submerged ? DIP[target.depth > 60 ? 1 : 0] : craft.sight * clear)) best = target.submerged ? Math.min(best ?? Infinity, 0.03 * range) : 0;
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
      const craft = craftOf(home);
      if (world.tick % 60 === 0 && !h.returning && this.hit(h)) {
        this.aloft.splice(this.aloft.indexOf(h), 1);
        this.hangar(home).push(world.time + BOARDING.replace);
        continue;
      }
      if (world.time > h.until || home.dockedAt !== null) h.returning = true;
      let goal: Point = home.position;
      let hover = false;
      let low = home;
      if (h.board && !h.returning) {
        const target = world.ships.find((s) => s.id === h.targetId && !s.lost);
        if (!target?.foreign?.surrendered || target.foreign.robbed) h.returning = true;
        else {
          goal = target.position;
          low = target;
          hover = true;
          if (!h.over && gap(goal, h.position) < 30) {
            h.over = true;
            h.until = world.time + BOARDING.stay;
            world.report({ type: 'alongside', shipId: home.id, targetId: target.id });
          }
        }
      } else if (!h.returning && h.targetId !== null) {
        const target = world.ships.find((s) => s.id === h.targetId && !s.lost);
        const contact = world.contacts?.list.get(h.targetId);
        if (!target || target.dockedAt !== null || target.foreign?.surrendered || world.contacts && !contact) h.returning = true;
        else {
          goal = contact ?? target.position;
          if (gap(h.position, target.position) < craft.drop && (!contact || contact.error < 400)) {
            if (craft === JET) world.ordnance.dropMissile(home, target, h.position); else world.ordnance.dropTorpedo(home, target, h.position);
            h.armed = false;
            h.returning = true;
          }
        }
      } else if (!h.returning) {
        const around = h.goal ?? home.position;
        const radius = h.goal && craft === HELICOPTER ? CIRCLE : WATCH;
        const a = Math.atan2(h.position.z - around.z, h.position.x - around.x) + 0.5;
        goal = { x: around.x + radius * Math.cos(a), z: around.z + radius * Math.sin(a) };
      }
      if (h.returning) {
        goal = home.position;
        low = home;
        hover = true;
      }
      const left = gap(goal, h.position);
      const wanted = hover ? clamp(left * 0.12 + 6, 0, craft.speed) : craft.speed;
      h.speed += clamp(wanted - h.speed, -12 * craft.power * dt, 6 * craft.power * dt);
      const error = wrapAngle(bearingOf(goal.x - h.position.x, goal.z - h.position.z) - h.heading);
      h.heading += clamp(error, -craft.turn * dt, craft.turn * dt) * (hover && left < 400 ? 3 : 1);
      const height = hover && left < 250 ? low.spec.freeboard + (low === home ? 4 : 0.2 * low.spec.length) + left * 0.15 : craft.height + Math.max(0, world.land?.height(h.position.x, h.position.z) ?? 0);
      h.prevPosition = h.position;
      h.position = vec(h.position.x + Math.sin(h.heading) * h.speed * dt, h.position.y + clamp(height - h.position.y, -6 * craft.power * dt, 8 * craft.power * dt), h.position.z - Math.cos(h.heading) * h.speed * dt);
      if (h.returning && left < 25) {
        this.aloft.splice(this.aloft.indexOf(h), 1);
        this.hangar(home).push(world.time + TURNAROUND);
        if (h.armed && home.stores) home.stores[home.spec.jets ? 'missiles' : 'torpedoes']++;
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
