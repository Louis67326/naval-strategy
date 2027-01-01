import { expect, it } from 'vitest';
import { collideShips } from '../src/sim/collision';
import { newStop } from '../src/sim/fleet';
import { FRIGATE, PATROL_SHIP } from '../src/sim/shipSpec';
import { createTradingGame } from '../src/sim/world';

it('escorts keep company with a ship there and back, without touching anything', () => {
  const world = createTradingGame();
  world.focusId = 0;
  const ship = world.ships[0]!;
  const c = ship.position;
  const guards = [PATROL_SHIP, FRIGATE].map((s, i) => {
    const g = world.addShip(s, c.x, c.z, 0);
    g.dockedAt = 7;
    g.berth = i + 1;
    return g;
  });
  const id = world.fleet!.saveRoute([newStop(7), newStop(4), newStop(0)]).routeId!;
  world.fleet!.assignRoute(ship.id, id);
  expect(world.fleet!.assignEscort(guards[0]!.id, { kind: 'ship', id: ship.id }).ok).toBe(true);
  expect(world.fleet!.assignEscort(guards[1]!.id, { kind: 'route', id }).ok).toBe(true);
  expect(world.fleet!.assignEscort(ship.id, { kind: 'route', id }).ok).toBe(false);
  expect(world.fleet!.assignEscort(guards[1]!.id, { kind: 'ship', id: guards[0]!.id }).ok).toBe(false);
  const apart: number[][] = [[], []];
  let worst = 0;
  let touching = 0;
  for (let s = 0; s < 5400; s++) {
    for (let i = 0; i < 60; i++) world.step();
    // Checked on stand-ins, since a contact check pushes ships apart.
    for (const g of guards) if (s > 300 && collideShips(Object.create(g), Object.create(ship))) touching++;
    if (s < 400 || ship.dockedAt !== null) continue;
    guards.forEach((g, i) => {
      const d = Math.hypot(g.position.x - ship.position.x, g.position.z - ship.position.z);
      apart[i]!.push(d);
      worst = Math.max(worst, d);
    });
  }
  const mean = apart.map((a) => a.reduce((x, y) => x + y, 0) / a.length);
  console.log('mean distance', mean.map(Math.round), 'worst', Math.round(worst), 'sales', world.fleet!.route(id)!.sales);
  for (const m of mean) { expect(m).toBeGreaterThan(200); expect(m).toBeLessThan(800); }
  expect(worst).toBeLessThan(2500);
  console.log('touching seconds', touching);
  expect(touching).toBe(0);
  const bad = world.drainEvents().filter((e) => e.type === 'collision' || e.type === 'aground');
  expect(bad).toEqual([]);
}, 60000);
