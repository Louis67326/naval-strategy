import type { Land } from './land';
import { clamp } from './math';
import type { Ship } from './ship';
import type { World } from './world';

/** What the player knows of someone else's ship. */
export interface Contact {
  shipId: number;
  x: number;
  z: number;
  heading: number;
  seenAt: number;
  /** Close enough at some time to read its name and papers. */
  identified: boolean;
}

/** Radar reach in metres on an average ship. The map is small, so this is far short of a real set. */
const WARSHIP_RADAR = 9000;
const CARGO_RADAR = 5000;
const READ_NAME = 4000;
const MEMORY = 240;
/** Rough seas hide ships in the clutter. */
const CLUTTER = [1, 0.9, 0.75];

/** True if no high ground stands between two points at sea. */
export function inSight(land: Land, a: { x: number; z: number }, b: { x: number; z: number }): boolean {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 250);
  for (let i = 1; i < n; i++) {
    const f = i / n;
    if (land.shoreDistance(a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f) < -120) return false;
  }
  return true;
}

/** Both sides are bound by the same rule: a ship knows only what this lets it see. */
export function detects(world: World, watcher: Ship, target: Ship): boolean {
  const size = clamp(Math.sqrt(target.spec.length / 150), 0.7, 1.2);
  const reach = (watcher.spec.guns ? WARSHIP_RADAR : CARGO_RADAR) * size * CLUTTER[world.seaState]!;
  const distance = Math.hypot(target.position.x - watcher.position.x, target.position.z - watcher.position.z);
  return distance < reach && inSight(world.land!, watcher.position, target.position);
}

/** The player's shared picture of other people's ships. Rebuilt from scratch after loading. */
export class Contacts {
  readonly list = new Map<number, Contact>();

  constructor(private readonly world: World) {}

  update(): void {
    const { world } = this;
    for (const ship of world.ships) {
      if (!ship.foreign || ship.lost) { this.list.delete(ship.id); continue; }
      const watcher = world.mine.find((s) => !s.lost && detects(world, s, ship));
      if (!watcher) continue;
      const near = world.mine.some((s) => !s.lost
        && Math.hypot(s.position.x - ship.position.x, s.position.z - ship.position.z) < READ_NAME);
      this.list.set(ship.id, {
        shipId: ship.id, x: ship.position.x, z: ship.position.z, heading: ship.heading, seenAt: world.time,
        identified: near || (this.list.get(ship.id)?.identified ?? false),
      });
    }
    for (const [id, c] of this.list) {
      if (world.time - c.seenAt > MEMORY || !world.ships.some((s) => s.id === id)) this.list.delete(id);
    }
  }
}
