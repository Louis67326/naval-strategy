import { expect, it } from 'vitest';
import { shipClass } from '../src/sim/catalog';
import { bearingOf } from '../src/sim/math';
import { World } from '../src/sim/world';

/** Sails one class of ship between every pair of ports it fits, without touching the ground. */
export const voyageSuite = (classId: string): void => {
  it(`${classId} reaches every port on autopilot without grounding`, () => {
    const world = new World(1, 0, true);
    const spec = shipClass(classId).spec;
    const ports = world.land!.ports.filter((p) => p.maxLength >= spec.length);
    world.focusId = 0; // nobody watching: simple physics, which steers the same way
    for (const a of ports) for (const b of ports) {
      if (a === b) continue;
      const ship = world.addShip(spec, a.centre.x, a.centre.z, bearingOf(-a.seaward.x, -a.seaward.z));
      ship.dockedAt = a.id;
      expect(world.setCourse(ship.id, b.id).ok).toBe(true);
      let ticks = 0;
      while (ship.dockedAt !== b.id && ticks++ < 60 * Math.max(3600, 27000 / spec.maxSpeed)) world.step();
      expect(ship.dockedAt, `${a.name} to ${b.name}`).toBe(b.id);
      const grounded = world.drainEvents().some((e) => e.type === 'aground');
      expect(grounded, `${a.name} to ${b.name} touched the ground`).toBe(false);
      world.ships.pop();
    }
  }, 60000);
};
