import { describe, expect, it } from 'vitest';
import { SHIP_CLASSES } from '../src/sim/catalog';
import { MAX_FLEET } from '../src/sim/trade';
import { createTradingGame, loadGame, saveGame, type World } from '../src/sim/world';
import { canGrow } from '../src/ui/guide';

/** A rich player whose only ship is under way. */
function atSea(): World {
  const world = createTradingGame(5);
  world.trade!.money = 5_000_000;
  const ship = world.mine[0]!;
  expect(world.setCourse(ship.id, 4).ok).toBe(true);
  for (let i = 0; i < 60; i++) world.step();
  expect(world.mine.every((s) => s.dockedAt === null)).toBe(true);
  return world;
}
const until = (world: World, done: () => boolean): void => { world.coarse = true; for (let i = 0; i < 200_000 && !done(); i++) world.step(); expect(done()).toBe(true); };

describe('buying a new ship', () => {
  it('works with every ship at sea, and the ship waits at the yard that built it', () => {
    const world = atSea();
    const { port, price } = world.yards('feeder', world.mine[0]!.position)[0]!;
    const before = world.trade!.money;
    world.drainEvents();
    expect(world.orderShip('feeder', port.id).ok).toBe(true);
    expect(before - world.trade!.money).toBeCloseTo(price, 6);
    until(world, () => world.mine.length === 2);
    const fresh = world.mine[1]!;
    expect(fresh.dockedAt).toBe(port.id);
    expect(world.drainEvents()).toContainEqual({ type: 'delivered', shipId: fresh.id, portId: port.id });
  });
  it('offers only yards that are large enough, the nearest first', () => {
    const world = atSea();
    for (const c of SHIP_CLASSES) {
      const yards = world.yards(c.id, world.mine[0]!.position);
      expect(yards.length).toBeGreaterThan(0);
      for (const y of yards) expect(y.port.shipyard && y.port.maxLength >= c.spec.length).toBe(true);
      expect(yards.map((y) => y.away)).toEqual(yards.map((y) => y.away).sort((a, b) => a - b));
    }
  });
  it('says why a ship cannot be bought', () => {
    const world = atSea();
    expect(world.orderProblem('coaster')).toBeNull();
    expect(world.orderProblem('coaster', 4)).toContain('No shipyard');
    expect(world.orderShip('coaster', 4).ok).toBe(false);
    world.trade!.money = 100_000;
    expect(world.orderProblem('coaster')).toBe('You need $50,000 more.');
    world.trade!.money = 1e9;
    while (world.mine.length + world.trade!.orders.length < MAX_FLEET) expect(world.orderShip('coaster', 7).ok).toBe(true);
    expect(world.orderProblem('coaster')).toContain('limited');
    expect(world.orderShip('coaster', 7).ok).toBe(false);
  });
  it('keeps what is on order in a saved game', () => {
    const world = atSea();
    world.orderShip('coaster', 7);
    const again = loadGame(saveGame(world));
    expect(again.trade!.orders).toEqual(world.trade!.orders);
  });
  it('is pointed out once a second ship can be paid for', () => {
    const world = atSea();
    expect(canGrow(world)).toBe(true);
    world.trade!.money = 120_000;
    expect(canGrow(world)).toBe(false);
    world.trade!.money = 5_000_000;
    world.orderShip('coaster', 7);
    expect(canGrow(world)).toBe(false);
  });
});
