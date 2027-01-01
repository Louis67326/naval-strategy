import { expect, it } from 'vitest';
import { shipClass } from '../src/sim/catalog';
import { World } from '../src/sim/world';

it('makes a passage in rough sea with full physics, as the player sees it', () => {
  const world = new World(1, 2, true);
  const port = world.land!.ports[7]!;
  const ship = world.addShip(shipClass('freighter').spec, port.centre.x, port.centre.z, 0);
  ship.dockedAt = 7;
  world.focusId = ship.id;
  expect(world.setCourse(ship.id, 6).ok).toBe(true);
  for (let i = 0; i < 60 * 60 * 30 && ship.dockedAt !== 6; i++) world.step();
  expect(ship.dockedAt).toBe(6);
  expect(world.drainEvents().some((e) => e.type === 'aground')).toBe(false);
}, 60000);
