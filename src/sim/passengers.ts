import type { ShipClass } from './catalog';
import type { Port } from './land';
import type { Ship } from './ship';
import type { World } from './world';

/** People aboard a ship, what the keenest of them would pay for each kilometre, and how eager they were on average. */
export interface Travellers { from: number; to: number; count: number; eager: number; since: number }
export interface PeopleState { carried: [from: number, to: number, recently: number][] }

/** A ticket for a kilometre at the speed of an ordinary ship, without comfort. */
const FARE = 60;
const USUAL_SPEED = 8.5;
/** Saving time is worth a little less than it costs in fuel. */
const HURRY = 0.7;
/** After this many people on one passage, those who still want to go pay much less, until others turn up. */
const CROWD = 4000;
const RETURNS = 900;

const km = (a: Port, b: Port): number => Math.hypot(a.centre.x - b.centre.x, a.centre.z - b.centre.z) / 1000;

/**
 * People who want to travel between harbours. There are always enough to fill any ship, but those who pay best go first:
 * the more have left lately for the same place, the lower the fares. They pay on arrival, for speed and for comfort.
 */
export class Passengers {
  private carried = new Map<string, number>();

  constructor(private readonly world: World) {}

  save(): PeopleState { return { carried: [...this.carried].map(([k, n]) => [...k.split('|').map(Number), n] as [number, number, number]) }; }
  restore(s: PeopleState): void { this.carried = new Map(s.carried.map(([a, b, n]) => [`${a}|${b}`, n])); }

  /** Some passages are in fashion. */
  private fashion(from: number, to: number): number { return 1 + 0.25 * Math.sin(from * 2.4 + to * 5.1 + 1); }
  /** How much of the best fare a shipload pays on average, after those who have gone before. */
  eager(from: number, to: number, count: number): number {
    const before = this.carried.get(`${from}|${to}`) ?? 0;
    return (CROWD / count) * (Math.exp(-before / CROWD) - Math.exp(-(before + count) / CROWD));
  }

  /** What these people pay after so many seconds at sea. */
  private fares(type: ShipClass, t: Pick<Travellers, 'from' | 'to' | 'count' | 'eager'>, at: number, seconds: number): number {
    const { ports } = this.world.land!;
    const way = km(ports[t.from]!, ports[at]!);
    const speed = Math.min(20, (way * 1000) / Math.max(60, seconds));
    return Math.round(t.count * t.eager * way * FARE * type.comfort! * (speed / USUAL_SPEED) ** HURRY * this.fashion(t.from, at) * (at === t.to ? 1 : 0.5));
  }
  /** What a full ship would earn by sailing now, if it takes so many seconds. */
  expected(type: ShipClass, from: number, to: number, seconds: number): number {
    const count = type.cabins!;
    return this.fares(type, { from, to, count, eager: this.eager(from, to, count) }, to, seconds);
  }

  /** A ship sets out: everyone who fits comes along. */
  board(ship: Ship, from: number, to: number): void {
    const count = this.world.classOf(ship).cabins;
    if (!count || from === to || ship.people) return;
    ship.people = { from, to, count, eager: this.eager(from, to, count), since: this.world.time };
    const key = `${from}|${to}`;
    this.carried.set(key, (this.carried.get(key) ?? 0) + count);
  }
  /** A ship has tied up: they go ashore and pay. Returns how many, and how much. */
  land(ship: Ship): { count: number; money: number } | null {
    const t = ship.people;
    if (!t || ship.dockedAt === null) return null;
    ship.people = null;
    return { count: t.count, money: this.fares(this.world.classOf(ship), t, ship.dockedAt, this.world.time - t.since) };
  }

  /** More people turn up. */
  recover(seconds: number): void {
    for (const [key, n] of this.carried) {
      const left = n * Math.exp(-seconds / RETURNS);
      if (left < 1) this.carried.delete(key); else this.carried.set(key, left);
    }
  }
}
