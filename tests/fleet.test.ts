import { describe, expect, it } from 'vitest';
import { shipClass } from '../src/sim/catalog';
import { newStop, planLoad, planSale, type Stop } from '../src/sim/fleet';
import { GOODS, Market } from '../src/sim/market';
import { createTradingGame, loadGame, saveGame, type World } from '../src/sim/world';

const run = (world: World, seconds: number, each?: () => void): void => {
  for (let i = 0; i < seconds * 60; i++) { world.step(); each?.(); }
};
/** A game with extra ships, straight from the yard at Tarn Harbour. */
function game(...classes: string[]): World {
  const world = createTradingGame();
  world.focusId = 0;
  const before = world.trade!.money;
  for (const c of classes) {
    world.trade!.money = 1e7;
    world.trade!.orders.push({ classId: c, portId: 7, readyAt: 0 });
    world.step();
  }
  world.trade!.money = before;
  world.drainEvents();
  return world;
}
const route = (world: World, ...stops: (number | Partial<Stop> & { portId: number })[]): number => {
  const r = world.fleet!.saveRoute(stops.map((s) => (typeof s === 'number' ? newStop(s) : { ...newStop(s.portId), ...s })));
  expect(r.ok, r.message).toBe(true);
  return r.routeId!;
};

describe('cargo planning', () => {
  const grainPort = new Market(7);
  const hungry = new Market(5);
  const none = new Array<number>(7).fill(0);
  const coaster = shipClass('coaster');
  it('fills the hold with goods that pay, within its means', () => {
    const plan = planLoad(grainPort, hungry, coaster, newStop(7), 0, 60_000, none);
    const cost = plan.reduce((a, p) => a + grainPort.costOf(p.good, p.tonnes), 0);
    const gain = plan.reduce((a, p) => a + hungry.valueOf(p.good, p.tonnes), 0) - cost;
    expect(cost).toBeLessThanOrEqual(60_000);
    expect(gain).toBeGreaterThan(5000);
    expect(plan.reduce((a, p) => a + p.tonnes * GOODS[p.good]!.bulk, 0)).toBeLessThanOrEqual(3000);
  });
  it('keeps to price limits and the chosen goods, and allows for cargo already on its way', () => {
    const coal = (stop: Partial<Stop>, inbound = none): number =>
      planLoad(grainPort, hungry, shipClass('giant'), { ...newStop(7), load: 1, ...stop }, 0, 1e9, inbound)[0]?.tonnes ?? 0;
    const free = coal({});
    expect(free).toBeGreaterThan(1000);
    expect(coal({ payUpTo: 0.85 })).toBeLessThan(free);
    expect(coal({ payUpTo: 0.3 })).toBe(0);
    expect(coal({}, none.map(() => 90_000))).toBeLessThan(free);
    expect(coal({ load: 'none' })).toBe(0);
  });
  it('sells down to the floor price and no further', () => {
    const sold = planSale(hungry, 1, 200_000, 1);
    expect(sold).toBeGreaterThan(0);
    expect(sold).toBeLessThan(200_000);
    expect(planSale(hungry, 1, 200_000, null)).toBe(200_000);
  });
});

describe('routes', () => {
  it('a coaster works a two-port route by itself and makes money', () => {
    const world = game();
    const id = route(world, 7, 5);
    expect(world.fleet!.assignRoute(world.ships[0]!.id, id).ok).toBe(true);
    run(world, 3600);
    const r = world.fleet!.route(id)!;
    expect(r.sales).toBeGreaterThanOrEqual(3);
    expect(world.fleet!.profitPerHour(r)).toBeGreaterThan(20_000);
    expect(world.fleet!.losingMoney(r)).toBe(false);
  });
  it('refuses impossible routes and ships that do not fit', () => {
    const world = game('container', 'patrol');
    const f = world.fleet!;
    expect(f.saveRoute([newStop(7)]).ok).toBe(false);
    expect(f.saveRoute([newStop(7), newStop(7)]).ok).toBe(false);
    const small = route(world, 7, 2);
    const [, container, patrol] = world.ships;
    expect(f.assignRoute(container!.id, small).ok).toBe(false);
    expect(f.assignRoute(patrol!.id, small).ok).toBe(false);
    const big = route(world, 7, 5);
    expect(f.assignRoute(container!.id, big).ok).toBe(true);
    expect(f.saveRoute([newStop(7), newStop(2)], big).ok).toBe(false);
  });
  it('waits for the right price when told to', () => {
    const world = game();
    const ship = world.ships[0]!;
    world.fleet!.assignRoute(ship.id, route(world, { portId: 7, load: 0, payUpTo: 0.1, wait: true }, 5));
    run(world, 200);
    expect(ship.dockedAt).toBe(7);
    expect(ship.duty).toMatchObject({ waiting: true });
  });
  it('keeps the reserve in hand', () => {
    const world = game();
    world.fleet!.reserve = 50_000;
    world.fleet!.assignRoute(world.ships[0]!.id, route(world, 7, 5));
    run(world, 40);
    expect(world.trade!.money).toBeGreaterThan(49_500);
    expect(world.trade!.money).toBeLessThan(52_000);
  });
  it('follows a detour', () => {
    const world = game();
    const ship = world.ships[0]!;
    const via = { x: 0, z: 10500 };
    expect(world.land!.shoreDistance(via.x, via.z)).toBeGreaterThan(400);
    world.fleet!.assignRoute(ship.id, route(world, { portId: 7, via: [via] }, 5));
    let nearest = Infinity;
    for (let i = 0; i < 3600 && ship.dockedAt !== 5; i++) {
      run(world, 1);
      nearest = Math.min(nearest, Math.hypot(ship.position.x - via.x, ship.position.z - via.z));
    }
    expect(ship.dockedAt).toBe(5);
    expect(nearest).toBeLessThan(200);
  });
  it('stops for the player, and can be resumed', () => {
    const world = game();
    const ship = world.ships[0]!;
    world.fleet!.assignRoute(ship.id, route(world, 7, 5));
    run(world, 120);
    world.setHelm(ship.id, 0, 0);
    run(world, 120);
    expect(ship.destination).toBeNull();
    world.fleet!.resume(ship.id);
    run(world, 2);
    expect(ship.destination).toBe(5);
    world.fleet!.deleteRoute((ship.duty as { routeId: number }).routeId);
    expect(ship.duty).toBeNull();
    run(world, 2);
  });
  it('repairs its ships in port and counts losses', () => {
    const world = game('freighter');
    const [a, b] = world.ships;
    const id = route(world, 7, 5);
    world.fleet!.assignRoute(a!.id, id);
    world.fleet!.assignRoute(b!.id, id);
    a!.damage.wreck[2] = 0.1;
    run(world, 2);
    expect(a!.damage.damaged).toBe(false);
    b!.damage.water = b!.damage.water.map((_, i) => b!.damage.capacity[i >> 1]!);
    run(world, 40);
    expect(b!.lost).toBe(true);
    expect(world.fleet!.route(id)!.shipsLost).toBe(1);
    run(world, 100);
  });
});

describe('saving', () => {
  it('carries on exactly the same, and reads saves from before routes', () => {
    const a = game('patrol');
    const id = route(a, 7, 5, 0);
    a.fleet!.assignRoute(a.ships[0]!.id, id);
    a.fleet!.assignEscort(a.ships[1]!.id, { kind: 'route', id });
    run(a, 200);
    const b = loadGame(saveGame(a));
    expect(saveGame(b)).toBe(saveGame(a));
    run(a, 400); run(b, 400);
    expect(saveGame(b)).toBe(saveGame(a));

    const old = JSON.parse(saveGame(createTradingGame()));
    old.version = 2;
    delete old.fleet;
    for (const s of old.ships) { delete s.duty; delete s.berth; }
    const world = loadGame(JSON.stringify(old));
    run(world, 2);
    expect(world.fleet!.routes).toEqual([]);
  });
});
