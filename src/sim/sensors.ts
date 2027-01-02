import type { Land } from './land';
import { bearingOf, clamp, wrapAngle } from './math';
import { noise } from './ordnance';
import type { Ship } from './ship';
import { armed } from './shipSpec';
import type { World } from './world';

/** What the player knows of someone else's ship. */
export interface Contact {
  shipId: number;
  /** Where it is thought to be. */
  x: number;
  z: number;
  heading: number;
  seenAt: number;
  /** Close enough at some time to read its name and papers. */
  identified: boolean;
  /** How far off the position may be, in metres. 0 when it can be seen. */
  error: number;
  /** Under water when last noticed. */
  submerged: boolean;
}

/** Radar reach in metres on an average ship. The map is small, so this is far short of a real set. */
const WARSHIP_RADAR = 9000;
const CARGO_RADAR = 5000;
const PERISCOPE_VIEW = 4500;
/** A submarine deeper than this has only its ears. */
export const PERISCOPE_DEPTH = 15;
const READ_NAME = 4000;
const MEMORY = 240;
/** What jamming and smoke leave of a radar's reach. Inside the second distance the echo is too strong to hide. */
const JAMMED = { share: 0.45, through: 3000 };
const SMOKED = { share: 0.45, through: 2200 };
/** Rough seas hide ships in the clutter. */
const CLUTTER = [1, 0.9, 0.75];
/** Warm water above, cold below: sound bends away from the boundary between them. */
export const LAYER = 60;
const LISTENING = 6500;
const PING = 3500;
/** A radar or a sonar pulse is heard much further off than it can see. */
const RADAR_HEARD = 1.5;
const PING_HEARD = 9000;
/** Water rushing past makes a ship deaf at this speed, m/s. */
const DEAF_SPEED = 11;

/** True if no high ground stands between two points at sea. */
export function inSight(land: Land, a: { x: number; z: number }, b: { x: number; z: number }): boolean {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 250);
  for (let i = 1; i < n; i++) {
    const f = i / n;
    if (land.shoreDistance(a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f) < -120) return false;
  }
  return true;
}

/** How one ship knows of another. `error` is the share of the range by which the position may be out. */
export interface Sense { how: 'seen' | 'ping' | 'heard'; error: number }

export function radarReach(world: World, watcher: Ship, target: Ship): number {
  if (target.submerged || watcher.depth > PERISCOPE_DEPTH + 3) return 0;
  const size = clamp(Math.sqrt(target.spec.length / 150), 0.7, 1.2) * (target.spec.submarine ? 0.7 : 1) * (target.spec.stealth ?? 1);
  if (watcher.submerged) return PERISCOPE_VIEW * (watcher.spec.radar ?? 1) * size * (world.weather?.sight ?? 1) * CLUTTER[world.seaState]!;
  const set = armed(watcher.spec) && !watcher.spec.submarine ? WARSHIP_RADAR * (0.4 + 0.6 * watcher.damage.output('sensors')) : CARGO_RADAR;
  let reach = set * (watcher.spec.radar ?? 1) * size * CLUTTER[world.seaState]!;
  const hide = ({ share, through }: typeof JAMMED): void => { reach = Math.max(reach * share, Math.min(reach, through * (target.spec.stealth ?? 1))); };
  if (target.jamming) {
    const to = bearingOf(watcher.position.x - target.position.x, watcher.position.z - target.position.z);
    if (target.jamBearing === null || Math.abs(wrapAngle(to - target.jamBearing)) < 0.8) hide(JAMMED);
  }
  if (world.ordnance.inSmoke(target.position)) hide(SMOKED);
  return reach;
}

/** Everyone is bound by the same rules: a ship knows only what these let it notice. */
export function sense(world: World, watcher: Ship, target: Ship): Sense | null {
  const distance = Math.hypot(target.position.x - watcher.position.x, target.position.z - watcher.position.z);
  if (distance > 20_000) return null;
  const sight = (): boolean => !world.land || inSight(world.land, watcher.position, target.position);
  if (distance < radarReach(world, watcher, target)) return sight() ? { how: 'seen', error: 0 } : null;
  const ears = (watcher.spec.sonar ?? 0) * watcher.damage.output('sensors');
  if (ears > 0 && watcher.dockedAt === null && target.dockedAt === null) {
    const quiet = Math.max(0.05, 1 - (watcher.speed / DEAF_SPEED) ** 2);
    const layer = watcher.depth > LAYER === target.depth > LAYER ? 1 : 0.35;
    if (watcher.pinging && distance < PING * ears * layer * Math.max(0.35, quiet)) return sight() ? { how: 'ping', error: 0.015 } : null;
    if (target.pinging && distance < PING_HEARD) return sight() ? { how: 'heard', error: 0.06 } : null;
    if (distance < LISTENING * ears * quiet * layer * noise(target)) return sight() ? { how: 'heard', error: 0.25 } : null;
  }
  // A warship's radar gives it away to any warship that can listen for it.
  const radiates = target.spec.guns && target.dockedAt === null && !target.submerged && watcher.depth <= PERISCOPE_DEPTH + 3;
  if (radiates && armed(watcher.spec) && distance < WARSHIP_RADAR * RADAR_HEARD) return sight() ? { how: 'heard', error: 0.2 } : null;
  return null;
}

/** Well enough to steer for or shoot at. A radar heard over the horizon is not enough. */
export function detects(world: World, watcher: Ship, target: Ship): boolean {
  const s = sense(world, watcher, target);
  return s !== null && (s.how !== 'heard' || target.submerged || watcher.submerged);
}

/** The player's shared picture of other people's ships. Rebuilt from scratch after loading. */
export class Contacts {
  readonly list = new Map<number, Contact>();
  /** Seconds each ship has been listened to without a break: the longer, the better the fix. */
  private readonly tracked = new Map<number, number>();

  constructor(private readonly world: World) {}

  /** Once a second. */
  update(): void {
    const { world } = this;
    const own = world.mine.filter((s) => !s.lost);
    for (const ship of world.ships) {
      if (!ship.foreign || ship.lost) { this.list.delete(ship.id); this.tracked.delete(ship.id); continue; }
      let best = Infinity;
      for (const s of own) {
        const found = sense(world, s, ship);
        if (found) best = Math.min(best, found.error * Math.hypot(s.position.x - ship.position.x, s.position.z - ship.position.z));
        if (best === 0) break;
      }
      const fromAir = world.air.sees(ship);
      if (fromAir !== null) best = Math.min(best, fromAir);
      if (world.ordnance.sees(ship)) best = 0;
      if (best === Infinity) { this.tracked.delete(ship.id); continue; }
      const held = (this.tracked.get(ship.id) ?? 0) + 1;
      this.tracked.set(ship.id, held);
      // Bearings taken over time cross closer and closer to the truth.
      const error = best * (0.12 + 0.88 * Math.exp(-held / 45));
      const astray = ship.id * 2.4 + world.time / 90;
      const near = !ship.submerged && own.some((s) => Math.hypot(s.position.x - ship.position.x, s.position.z - ship.position.z) < READ_NAME * (world.weather?.sight ?? 1));
      this.list.set(ship.id, {
        shipId: ship.id, x: ship.position.x + 0.7 * error * Math.cos(astray), z: ship.position.z + 0.7 * error * Math.sin(astray),
        heading: ship.heading, seenAt: world.time, error, submerged: ship.submerged,
        identified: near || (this.list.get(ship.id)?.identified ?? false),
      });
    }
    for (const [id, c] of this.list) {
      if (world.time - c.seenAt > MEMORY || !world.ships.some((s) => s.id === id)) this.list.delete(id);
    }
  }
}
