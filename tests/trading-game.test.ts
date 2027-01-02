import { expect, it } from 'vitest';
import { GOODS } from '../src/sim/market';
import { createTradingGame, loadGame, saveGame, type World } from '../src/sim/world';

const sail = (world: World, id: number, port: number): void => {
  expect(world.setCourse(id, port).ok).toBe(true);
  for (let i = 0; world.ship(id).dockedAt !== port; i++) {
    if (i > 60 * 60 * 60) throw new Error(`never reached port ${port}`);
    world.step();
  }
};

it('goes from the starter ship to a second ship by trading', () => {
  const world = createTradingGame();
  const id = world.ships[0]!.id;
  world.focusId = 0; // nobody watching: simple physics
  const trade = world.trade!;
  let trips = 0;
  while (trade.money < 400_000 && trips < 25) {
    const here = world.ship(id).dockedAt!;
    let best = { gain: 0, good: 0, to: (here + 1) % 8, n: 0 };
    for (let good = 0; good < GOODS.length; good++) {
      const n = trade.maxBuy(id, world.classOf(world.ship(id)), here, good);
      for (let to = 0; to < 8; to++) {
        if (to === here) continue;
        const gain = trade.markets[to]!.valueOf(good, n) - trade.markets[here]!.costOf(good, n);
        if (gain > best.gain) best = { gain, good, to, n };
      }
    }
    if (best.n) expect(world.buyGoods(id, best.good, best.n).ok).toBe(true);
    sail(world, id, best.to);
    if (best.n) expect(world.sellGoods(id, best.good, best.n).ok).toBe(true);
    trips++;
  }
  console.log('trips:', trips, 'minutes at 1x:', Math.round(world.time / 60));
  expect(trade.money).toBeGreaterThanOrEqual(400_000);
  if (!trade.port(world.ship(id).dockedAt!).shipyard) sail(world, id, 0);
  const fleet = world.ships.length;
  trade.money = Math.max(trade.money, 400_000); // fuel for the last leg
  expect(world.orderShip('freighter', world.ship(id).dockedAt!).ok).toBe(true);
  for (let i = 0; i < 60 * 241; i++) world.step();
  expect(world.ships.length).toBe(fleet + 1);
  expect(new Set(world.ships.map((s) => s.name)).size).toBe(world.ships.length);
  expect(world.ships.at(-1)!.dockedAt).toBe(world.ship(id).dockedAt);
}, 60000);

it('carries on exactly the same after saving and loading', () => {
  const a = createTradingGame(3);
  const id = a.ships[0]!.id;
  a.focusId = id;
  a.buyGoods(id, 0, 900);
  a.setCourse(id, 4);
  a.setSeaState(1);
  for (let i = 0; i < 400; i++) a.step();
  const b = loadGame(saveGame(a));
  expect(saveGame(b)).toBe(saveGame(a));
  for (let i = 0; i < 1800; i++) { a.step(); b.step(); }
  expect(saveGame(b)).toBe(saveGame(a));
});

it('rejects damaged saves', () => {
  expect(() => loadGame('nonsense')).toThrow();
  expect(() => loadGame('{}')).toThrow();
  expect(() => loadGame('{"version":1,"ships":[]}')).toThrow();
});

it('only trades when docked, and needs low speed to dock', () => {
  const world = createTradingGame();
  const ship = world.ships[0]!;
  expect(world.buyGoods(ship.id, 0, 10).ok).toBe(true);
  world.setHelm(ship.id, 1, 0);
  expect(world.sellGoods(ship.id, 0, 10).ok).toBe(false);
  for (let i = 0; i < 60 * 40; i++) world.step();
  expect(world.dock(ship.id)).toBe(false);
  expect(world.trade!.carrying(ship.id, 0)).toBe(10);
});

it('stops ships at the shore and lets them back off', () => {
  const world = createTradingGame();
  const ship = world.ships[0]!;
  const port = world.land!.ports[7]!;
  // Turn round and run at the town.
  ship.orientation = { x: 0, y: ship.orientation.w, z: 0, w: -ship.orientation.y };
  world.setHelm(ship.id, 1, 0);
  for (let i = 0; i < 60 * 180; i++) world.step();
  expect(world.drainEvents().some((e) => e.type === 'aground')).toBe(true);
  const inshore = (): number => world.land!.shoreDistance(ship.position.x, ship.position.z);
  expect(inshore()).toBeGreaterThan(20);
  world.setHelm(ship.id, -0.4, 0);
  const before = Math.hypot(ship.position.x - port.quay.x, ship.position.z - port.quay.z);
  for (let i = 0; i < 60 * 120; i++) world.step();
  expect(Math.hypot(ship.position.x - port.quay.x, ship.position.z - port.quay.z)).toBeGreaterThan(before + 50);
});
