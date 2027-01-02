import type { Result } from './trade';
import { halfBreadth } from './shipSpec';
import type { Ship } from './ship';
import type { World } from './world';

/** A mine on its cable. Only the player ever lays any. */
export interface Mine {
  id: number;
  /** The ship that laid it, or null for a dud left over from long ago, which harms nobody. */
  ownerId: number | null;
  x: number;
  z: number;
  armedAt: number;
  /** Ships that have passed it, or heard it and steered round. */
  passed: number[];
  /** Others know that it is there. */
  known: boolean;
  /** Seconds of work a minehunter has put into lifting it. */
  lifted: number;
}
export interface MinesState { list: Mine[]; relicsAt: number }

/** No mines within this distance of the middle of a harbour. */
export const HARBOUR_CLEAR = 1800;
const APART = 90;
const MOST = 90;
/** How near the hull sets one off. */
const TOUCH = 9;
const ARMING = 30;
/** Within this distance a slow ship, or one with a good enough sonar, can hear a mine. */
const HEARD = 320;
const SLOW = 4.6;
/** Minehunters work within this distance, no faster than this, and take so long for each. */
const SWEEP = { reach: 650, speed: 7, seconds: 14 };
/** Old mines that the council pays to have cleared. */
const RELICS = { every: 1800, count: 5, pay: 30_000 };

const gap = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

export class Mines {
  list: Mine[] = [];
  private relicsAt = 300;

  constructor(private readonly world: World) {}
  save(): MinesState { return JSON.parse(JSON.stringify({ list: this.list, relicsAt: this.relicsAt })) as MinesState; }
  restore(s: MinesState): void { this.list = s.list; this.relicsAt = s.relicsAt; }

  /** Why no mine can be laid here, or null. */
  problem(ship: Ship): string | null {
    const { world } = this;
    if (!ship.spec.stores?.mines || ship.foreign) return 'Not carried';
    if (!ship.stores!.mines) return 'No mines left';
    if (ship.lost || ship.damage.output('launchers') === 0) return 'Rails out of action';
    if (world.land?.ports.some((p) => gap(p.centre, ship.position) < HARBOUR_CLEAR)) return 'Too near a harbour';
    if (world.land && world.land.shoreDistance(ship.position.x, ship.position.z) < 150) return 'Too shallow here';
    if (this.list.filter((m) => m.ownerId !== null).length >= MOST) return `No more than ${MOST} at a time`;
    return this.list.some((m) => m.ownerId !== null && gap(m, this.stern(ship)) < APART) ? 'Too close to the last' : null;
  }
  private stern(ship: Ship): { x: number; z: number } {
    const back = 0.5 * ship.spec.length + 8;
    return { x: ship.position.x - ship.forward.x * back, z: ship.position.z - ship.forward.z * back };
  }
  lay(shipId: number): Result {
    const ship = this.world.ship(shipId);
    const problem = this.problem(ship);
    if (problem) return { ok: false, message: problem };
    ship.stores!.mines--;
    const at = this.stern(ship);
    this.list.push({ id: this.world.takeId(), ownerId: ship.id, ...at, armedAt: this.world.time + ARMING, passed: [], known: false, lifted: 0 });
    this.world.report({ type: 'splash', position: { x: at.x, y: 0, z: at.z } });
    return { ok: true, message: 'Mine laid.' };
  }

  /** The nearest mine that others know of. */
  nearestKnown(p: { x: number; z: number }): Mine | null {
    return this.list.filter((m) => m.known && m.ownerId !== null).sort((a, b) => gap(a, p) - gap(b, p))[0] ?? null;
  }

  /** Ten times a second. */
  step(dt: number): void {
    const { world } = this;
    if (world.tick % 60 === 0) this.leaveRelics();
    if (!this.list.length) return;
    for (const ship of [...world.ships]) {
      if (ship.lost || ship.dockedAt !== null) continue;
      if (ship.spec.mineSonar) this.sweep(ship, dt);
      // Nothing of the player's is ever harmed by a mine.
      if (world.trade ? ship.foreign : true) this.meet(ship);
    }
  }

  private meet(ship: Ship): void {
    const { world } = this;
    for (const m of [...this.list]) {
      if (m.ownerId === null || m.ownerId === ship.id || world.time < m.armedAt || m.passed.includes(ship.id)) continue;
      const far = gap(m, ship.position);
      if (far > HEARD + ship.spec.length / 2 || ship.depth > 30) continue;
      if (far < HEARD && !m.passed.includes(-ship.id)) {
        // One chance to hear it in time.
        m.passed.push(-ship.id);
        const chance = ship.spec.mineSonar ? 1 : Math.abs(ship.speed) < SLOW ? 0.85 : ship.spec.sonar && Math.abs(ship.speed) < 9 ? 0.5 * ship.spec.sonar : 0;
        if (chance > 0 && world.rng.next() < chance) { m.passed.push(ship.id); m.known = true; continue; }
      }
      const p = ship.toDesign({ x: m.x, y: ship.position.y, z: m.z });
      if (Math.abs(p.x) > ship.spec.length / 2 + TOUCH || Math.abs(p.z) > halfBreadth(ship.spec, p.x) + TOUCH) continue;
      this.list = this.list.filter((o) => o !== m);
      for (const o of this.list) if (gap(o, m) < 2500) o.known = true;
      world.strikeWith({ kind: 'mine', ownerId: m.ownerId }, ship, { x: m.x, y: -ship.spec.draft, z: m.z });
    }
  }

  /** Lifts the nearest mine, slowly and close by. */
  private sweep(ship: Ship, dt: number): void {
    if (Math.abs(ship.speed) > SWEEP.speed) return;
    const m = this.list.filter((o) => gap(o, ship.position) < SWEEP.reach && (!ship.foreign || o.ownerId !== null))
      .sort((a, b) => gap(a, ship.position) - gap(b, ship.position))[0];
    if (!m) return;
    m.lifted += dt;
    if (m.lifted < SWEEP.seconds) return;
    this.list = this.list.filter((o) => o !== m);
    this.world.report({ type: 'splash', position: { x: m.x, y: 0, z: m.z } });
    if (ship.foreign) return;
    if (m.ownerId === null) {
      this.world.trade!.money += RELICS.pay;
      this.world.report({ type: 'news', message: `${ship.name} has cleared an old mine. The council paid $${RELICS.pay.toLocaleString('en-US')}.`, urgent: false });
    } else this.world.report({ type: 'news', message: `${ship.name} has lifted a mine.`, urgent: false });
  }

  /** With a minehunter in the fleet, the council asks now and then for an old field to be cleared. */
  private leaveRelics(): void {
    const { world } = this;
    if (!world.land || !world.trade || world.time < this.relicsAt) return;
    const hunter = world.mine.find((s) => s.spec.mineSonar && !s.lost);
    if (!hunter || this.list.some((m) => m.ownerId === null)) return;
    for (let i = 0; i < 40; i++) {
      const a = world.rng.range(0, 2 * Math.PI);
      const far = world.rng.range(3000, 7000);
      const c = { x: hunter.position.x + Math.cos(a) * far, z: hunter.position.z + Math.sin(a) * far };
      if (Math.hypot(c.x, c.z) > 10_000 || world.land.shoreDistance(c.x, c.z) < 900 || world.land.ports.some((p) => gap(p.centre, c) < 2500)) continue;
      for (let k = 0; k < RELICS.count; k++) {
        this.list.push({ id: world.takeId(), ownerId: null, x: c.x + world.rng.range(-500, 500), z: c.z + world.rng.range(-500, 500), armedAt: 0, passed: [], known: false, lifted: 0 });
      }
      this.relicsAt = world.time + RELICS.every;
      const near = [...world.land.ports].sort((p, q) => gap(p.centre, c) - gap(q.centre, c))[0]!;
      world.report({ type: 'news', message: `Old mines have been found off ${near.name}. They are marked on the map, and the council pays for each that a minehunter clears.`, urgent: true });
      return;
    }
  }
}
