import { describe, expect, it } from 'vitest';
import { vec } from '../src/sim/math';
import type { Ship } from '../src/sim/ship';
import type { ShipSpec } from '../src/sim/shipSpec';
import { World } from '../src/sim/world';

function sea(spec: ShipSpec): { world: World; ship: Ship } {
  const world = new World(4, 0);
  return { world, ship: world.addShip(spec, 0, 0, 0) };
}
const run = (world: World, seconds: number, each?: () => void): void => {
  for (let i = 0; i < seconds * 60; i++) { world.step(); each?.(); }
};
/** Crew standing idle, to see what the water does alone. */
const noCrew = (ship: Ship): void => { ship.damage.teams = []; ship.damage.systems.find((s) => s.id === 'pumps')!.health = 0; };

/** One file per class so they run in parallel. */
export const sinkingSuite = (spec: ShipSpec): void => { describe(spec.name, () => {
  it('stays afloat with any one compartment open to the sea', () => {
    for (let i = 0; i < spec.compartments; i++) {
      const { world, ship } = sea(spec);
      noCrew(ship);
      for (const z of [-9, 9]) ship.damage.openHole(vec(ship.damage.centreX(i), -spec.draft * 0.7, z), 8);
      run(world, 120);
      expect(ship.lost, `compartment ${i}`).toBe(false);
    }
  });
  it('goes down when opened from end to end, and the wreck is cleared', () => {
    const { world, ship } = sea(spec);
    for (let i = 0; i < spec.compartments; i++) for (const z of [-9, 9]) {
      ship.damage.breach(vec(ship.damage.centreX(i), -spec.draft * 0.7, z), 3);
    }
    let seconds = 0;
    while (!ship.lost && seconds < 1200) { run(world, 1); seconds++; }
    expect(ship.lost).toBe(true);
    expect(seconds).toBeGreaterThan(spec.submarine ? 1 : spec.length < 60 ? 5 : 10); // little of a submarine is above water
    run(world, 95);
    expect(Number.isFinite(ship.position.y)).toBe(true);
    expect(ship.toWorld(vec(0, spec.freeboard, 0)).y).toBeLessThan(-8);
    run(world, 10);
    expect(world.ships.length).toBe(0);
    expect(world.drainEvents().map((e) => e.type)).toContain('sunk');
  });
}); };
