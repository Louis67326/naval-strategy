import { expect, it } from 'vitest';
import { shipClass } from '../src/sim/catalog';
import { collideShips } from '../src/sim/collision';
import { toSea } from '../src/sim/harbour';
import { wrapAngle } from '../src/sim/math';
import type { Ship } from '../src/sim/ship';
import { createTradingGame } from '../src/sim/world';

/** Hulls in one another, measured on stand-ins, since a contact check pushes ships apart. */
const overlap = (a: Ship, b: Ship): number => {
  const [p, q] = [Object.create(a) as Ship, Object.create(b) as Ship];
  return collideShips(p, q) ? Math.hypot(p.position.x - a.position.x, p.position.z - a.position.z) + Math.hypot(q.position.x - b.position.x, q.position.z - b.position.z) : 0;
};

it('takes twelve ships into one harbour and out again without a touch, and none of them turns on the spot', () => {
  const world = createTradingGame(8);
  world.coarse = true;
  world.focusId = 0;
  const port = world.land!.ports[0]!;
  const classes = ['freighter', 'tanker', 'coaster', 'container', 'feeder', 'reefer', 'bulk', 'coaster', 'gas', 'freighter', 'tug', 'destroyer'];
  const ships = classes.map((c, i) => {
    const at = toSea(port, { out: 500 + 3900 * Math.cos(-1.3 + i * 0.24), along: 3900 * Math.sin(-1.3 + i * 0.24) });
    const ship = world.addShip(shipClass(c).spec, at.x, at.z, 0);
    world.place(ship, at.x, at.z, port.centre);
    expect(world.sendTo(ship, 0)).toBe(true);
    return ship;
  });
  let deepest = 0;
  let sharpest = Infinity;
  const before = new Map<Ship, { x: number; z: number; h: number }>();
  const sail = (seconds: number): void => {
    for (let i = 0; i < seconds; i++) {
      const until = world.time + 1;
      while (world.time < until) world.step();
      for (const s of ships) {
        const was = before.get(s);
        const turned = was ? Math.abs(wrapAngle(s.heading - was.h)) : 0;
        if (was && turned > 0.002) sharpest = Math.min(sharpest, (Math.hypot(s.position.x - was.x, s.position.z - was.z) + 0.05) / turned / s.spec.length);
        before.set(s, { x: s.position.x, z: s.position.z, h: s.heading });
      }
      ships.forEach((a, n) => ships.slice(n + 1).forEach((b) => { deepest = Math.max(deepest, overlap(a, b)); }));
    }
  };
  sail(1900);
  for (const s of ships) expect(world.pilots.moored(s), `${s.spec.name} is at its berth`).toBe(true);
  expect(new Set(ships.map((s) => s.berth)).size).toBe(ships.length);
  for (const s of ships) world.sendTo(s, s.id % 2 ? 1 : 3);
  sail(900);
  for (const s of ships) expect(world.pilots.inside(s, port), `${s.spec.name} has left`).toBe(false);
  console.log('deepest overlap', deepest.toFixed(2), 'm; sharpest turn', sharpest.toFixed(2), 'lengths');
  expect(deepest).toBeLessThan(1);
  expect(sharpest).toBeGreaterThan(0.3);
  expect(world.drainEvents().some((e) => e.type === 'collision' || e.type === 'aground' || e.type === 'lost')).toBe(false);
}, 120000);

it('keeps hulls apart when a ship is steered into one at its berth', () => {
  const world = createTradingGame(2);
  const mine = world.mine[0]!;
  const port = world.land!.ports[0]!;
  const moored = world.berthNew(shipClass('freighter').spec, 0);
  const from = { x: moored.position.x + port.seaward.x * 300, z: moored.position.z + port.seaward.z * 300 };
  world.place(mine, from.x, from.z, moored.position);
  const lay = { ...moored.position };
  world.setHelm(mine.id, 0.8, 0);
  let deepest = 0;
  for (let i = 0; i < 90 * 60; i++) { world.step(); deepest = Math.max(deepest, overlap(mine, moored)); }
  expect(deepest).toBeLessThan(1);
  expect(Math.hypot(moored.position.x - lay.x, moored.position.z - lay.z)).toBeLessThan(0.5);
  expect(world.drainEvents().some((e) => e.type === 'collision')).toBe(true);
});

it('does not let a stopped ship turn, whatever helps it', () => {
  const world = createTradingGame(2);
  const ship = world.mine[0]!;
  world.place(ship, world.land!.ports[0]!.centre.x, world.land!.ports[0]!.centre.z, { x: 0, z: 0 });
  const heading = ship.heading;
  world.setHelm(ship.id, 0, 1);
  for (let i = 0; i < 60 * 60; i++) world.step();
  expect(Math.abs(wrapAngle(ship.heading - heading))).toBeLessThan(0.02);
});
