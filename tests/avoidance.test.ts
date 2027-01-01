import { expect, it } from 'vitest';
import { CARGO_SHIP, COASTER } from '../src/sim/shipSpec';
import { World } from '../src/sim/world';

it('ships on autopilot keep clear of each other', () => {
  const pairs: [number, number][] = [[7, 4], [4, 7], [0, 5], [5, 0], [1, 6], [6, 1], [7, 0], [0, 7]];
  const world = new World(1, 0, true);
  world.focusId = 0;
  const ports = world.land!.ports;
  const ships = pairs.map(([from, to], i) => {
    const p = ports[from]!.centre;
    const s = world.addShip(i % 2 ? COASTER : CARGO_SHIP, p.x + 150 * (i % 3), p.z, 0);
    s.dockedAt = from;
    return { s, to };
  });
  for (const { s, to } of ships) expect(world.setCourse(s.id, to).ok).toBe(true);
  for (let i = 0; i < 60 * 60 * 60 && ships.some(({ s, to }) => s.dockedAt !== to); i++) world.step();
  for (const { s, to } of ships) expect(s.dockedAt).toBe(to);
  expect(world.drainEvents().filter((e) => e.type === 'collision' || e.type === 'aground')).toEqual([]);
}, 60000);
