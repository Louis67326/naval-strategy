import { expect, it } from 'vitest';
import { shipClass } from '../src/sim/catalog';
import type { Ship } from '../src/sim/ship';
import { createTradingGame, loadGame, saveGame, type World } from '../src/sim/world';

const run = (world: World, seconds: number, until?: () => boolean): boolean => {
  const end = world.time + seconds;
  while (world.time < end) { if (until?.()) return true; world.step(); }
  return until?.() ?? false;
};
function game(): { world: World; carrier: Ship } {
  const world = createTradingGame(2);
  world.coarse = true;
  world.focusId = 0;
  const carrier = world.addShip(shipClass('carrier').spec, 3000, 2500, 0);
  return { world, carrier };
}
function foe(world: World, id: string, x: number, z: number): Ship {
  const ship = world.addShip(shipClass(id).spec, x, z, 1);
  ship.foreign = { company: 'Navy', role: 'navy', cargo: [], bound: null, nextAt: 0, courage: 9, fear: 0, threats: 0, surrendered: false, robbed: false, prey: null, retiring: false, shells: 0 };
  ship.stores = null;
  return ship;
}

it('a helicopter finds a ship far beyond radar, behind land, and comes back', () => {
  const { world, carrier } = game();
  const ship = foe(world, 'freighter', -3500, -3500);
  run(world, 3);
  expect(world.contacts!.list.has(ship.id)).toBe(false);
  expect(world.air.search(carrier.id, { x: -3000, z: -3000 }).ok).toBe(true);
  expect(run(world, 200, () => world.contacts!.list.has(ship.id))).toBe(true);
  expect(world.air.ready(carrier)).toBe(3);
  const copy = loadGame(saveGame(world));
  copy.coarse = true;
  run(world, 30); run(copy, 30);
  expect(saveGame(copy)).toBe(saveGame(world));
  expect(run(world, 1200, () => world.air.aloft.length === 0)).toBe(true);
  run(world, 100);
  expect(world.air.ready(carrier)).toBe(4);
});

it('helicopters sink a submarine that never hears them coming', () => {
  const { world, carrier } = game();
  const sub = foe(world, 'submarine', 5500, 6500);
  sub.depthOrder = 50;
  run(world, 60);
  world.air.search(carrier.id, { x: 5500, z: 6000 });
  expect(run(world, 300, () => world.contacts!.list.has(sub.id) && world.contacts!.list.get(sub.id)!.error < 300)).toBe(true);
  for (let i = 0; i < 8 && !sub.lost; i++) {
    if (!world.ordnance.problem(carrier, 'torpedoes', sub)) world.ordnance.launch(carrier.id, 'torpedoes', sub.id);
    run(world, 150, () => sub.lost);
    sub.depthOrder = 50;
  }
  expect(sub.lost).toBe(true);
  expect(carrier.hitsTaken).toBe(0);
  expect(carrier.stores!.torpedoes).toBeLessThan(16);
});

it('brings an unused torpedo back', () => {
  const { world, carrier } = game();
  const ship = foe(world, 'freighter', 9000, 2500);
  run(world, 2);
  world.contacts!.list.set(ship.id, { shipId: ship.id, x: 9000, z: 2500, heading: 0, seenAt: world.time, identified: true, error: 0, submerged: false });
  expect(world.ordnance.launch(carrier.id, 'torpedoes', ship.id).ok).toBe(true);
  expect(carrier.stores!.torpedoes).toBe(15);
  run(world, 10);
  world.removeShip(ship);
  expect(run(world, 400, () => world.air.aloft.length === 0)).toBe(true);
  expect(carrier.stores!.torpedoes).toBe(16);
});

it('a carrier on escort duty keeps a helicopter up by itself', () => {
  const { world, carrier } = game();
  const charge = world.addShip(shipClass('freighter').spec, 3400, 2500, 0);
  expect(world.fleet!.assignEscort(carrier.id, { kind: 'ship', id: charge.id }).ok).toBe(true);
  expect(run(world, 30, () => world.air.from(carrier).length === 1)).toBe(true);
});
