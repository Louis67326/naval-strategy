import { describe, expect, it } from 'vitest';
import { shipClass } from '../src/sim/catalog';
import { HARBOUR_PRICE, ISLAND_PRICE, PLANTS, PLANT_KINDS } from '../src/sim/estate';
import { newStop } from '../src/sim/fleet';
import { createTradingGame, loadGame, saveGame, type World } from '../src/sim/world';

function rich(money = 50e6): World {
  const world = createTradingGame(1);
  world.trade!.money = money;
  world.coarse = true;
  world.focusId = 0;
  return world;
}
const run = (world: World, seconds: number): void => { const until = world.time + seconds; while (world.time < until) world.step(); };
/** An island in open water, with a harbour on its southern side. */
function settle(world: World): number {
  expect(world.estate!.buildIsland(-1000, -3500).ok).toBe(true);
  run(world, 601);
  expect(world.estate!.buildHarbour(-1000, -2850)).toMatchObject({ ok: true });
  run(world, 601);
  return world.land!.ports.length - 1;
}

describe('buying', () => {
  it('sells every factory, harbour and island at its price, once', () => {
    const world = rich(200e6);
    const e = world.estate!;
    for (const p of e.plants) {
      const before = world.trade!.money;
      expect(e.buyPlant(p.id).ok).toBe(true);
      expect(before - world.trade!.money).toBe(PLANTS[p.kind].price);
      expect(e.buyPlant(p.id).ok).toBe(false);
    }
    for (const p of world.land!.ports) expect(e.buyHarbour(p.id).ok && !e.buyHarbour(p.id).ok).toBe(true);
    world.land!.islands.forEach((_, i) => expect(e.buyIsland(i).ok && !e.buyIsland(i).ok).toBe(true));
  });

  it('refuses what you cannot afford, and takes nothing', () => {
    const world = rich(1000);
    const e = world.estate!;
    for (const r of [e.buyPlant(1), e.buyHarbour(0), e.buyIsland(6), e.buildIsland(-1000, -3500), e.buildPlant(0, 'farm')]) expect(r.ok).toBe(false);
    expect(world.trade!.money).toBe(1000);
    expect(e.income).toBe(0);
  });

  it('pays its income every hour, and loses money when sold again', () => {
    const world = rich();
    const e = world.estate!;
    const farm = e.plants.find((p) => p.kind === 'farm')!;
    e.buyPlant(farm.id);
    const before = world.trade!.money;
    run(world, 600);
    expect(world.trade!.money - before).toBeCloseTo(PLANTS.farm.income / 6, -2);
    e.sellPlant(farm.id);
    expect(world.trade!.money).toBeLessThan(50e6);
    expect(e.income).toBe(0);
  });

  it('collects dues from other companies in your harbours only', () => {
    const world = createTradingGame(5, true);
    world.coarse = true; world.focusId = 0;
    world.trade!.money = 100e6;
    for (const p of world.land!.ports) world.estate!.buyHarbour(p.id);
    const before = world.trade!.money;
    run(world, 1800);
    expect(world.trade!.money - before).toBeGreaterThan(world.estate!.income / 2 + 20_000);
  });
});

describe('free fuel and munitions', () => {
  const sail = (world: World): number => {
    const before = world.trade!.money;
    world.setHelm(world.mine[0]!.id, 1, 0);
    run(world, 60);
    return before - world.trade!.money;
  };
  it('charges for fuel until you own an oil field', () => {
    expect(sail(rich())).toBeGreaterThan(20);
    const world = rich();
    world.estate!.buyPlant(world.estate!.plants.find((p) => p.kind === 'oilfield')!.id);
    expect(sail(world)).toBeLessThan(0); // the field earns, and the fuel costs nothing
  });

  it('charges for shells and missiles until you own a munitions factory', () => {
    for (const owner of [false, true]) {
      const world = rich();
      if (owner) { expect(world.estate!.buildPlant(7, 'munitions').ok).toBe(true); run(world, 301); }
      const ship = world.berthNew(shipClass('frigate').spec, 7);
      ship.stores!.missiles = 0;
      const before = world.trade!.money;
      expect(world.rearmCost(ship.id)).toBe(owner ? 0 : 320_000);
      expect(world.rearm(ship.id).ok).toBe(true);
      expect(ship.stores!.missiles).toBe(4);
      expect(before - world.trade!.money).toBe(owner ? 0 : 320_000);
      const port = world.land!.ports[7]!;
      world.place(ship, port.centre.x + port.seaward.x * 900, port.centre.z + port.seaward.z * 900, { x: port.centre.x + port.seaward.x * 5000, z: port.centre.z + port.seaward.z * 5000 });
      world.focusId = ship.id;
      world.setAim(ship.id, { kind: 'point', x: ship.position.x + port.seaward.x * 2000, z: ship.position.z + port.seaward.z * 2000 });
      world.setTrigger(ship.id, true);
      const calm = world.trade!.money;
      run(world, 60);
      const spent = calm - world.trade!.money;
      if (owner) expect(spent).toBeLessThan(0); else expect(spent).toBeGreaterThan(10_000);
    }
  });

  it('makes ships cheaper and repairs free at your own shipyard', () => {
    const world = rich();
    world.estate!.buyPlant(world.estate!.plants.find((p) => p.kind === 'shipyard' && p.portId === 7)!.id);
    const before = world.trade!.money;
    const ship = world.mine[0]!;
    expect(world.orderShip('freighter', ship.dockedAt!).ok).toBe(true);
    expect(before - world.trade!.money).toBe(320_000);
    world.drill(ship.id);
    expect(world.repairCost(ship.id)).toBe(0);
    expect(world.repair(ship.id).ok).toBe(true);
    expect(ship.damage.damaged).toBe(false);
  });
});

describe('building', () => {
  it('adds a factory that changes what the port sells', () => {
    const world = rich();
    const steel = (): number => world.trade!.markets[7]!.quote(3).buy;
    const before = steel();
    expect(world.estate!.buildPlant(7, 'steelworks').ok).toBe(true);
    expect(world.land!.ports[7]!.makes).not.toContain('steel');
    run(world, 3000);
    expect(world.land!.ports[7]!.makes).toContain('steel');
    expect(world.land!.ports[7]!.needs).not.toContain('steel');
    expect(steel()).toBeLessThan(before * 0.75);
  });

  it('has room for only so many factories, and one shipyard', () => {
    const world = rich(100e6);
    const e = world.estate!;
    expect(e.buildPlant(7, 'shipyard').ok).toBe(false);
    let n = 0;
    while (e.buildPlant(7, 'farm').ok) n++;
    expect(n + e.plants.filter((p) => p.portId === 7).length).toBe(6);
    expect(PLANT_KINDS.length).toBe(16);
  });

  it('raises an island, then a harbour that ships can use and trade at', () => {
    const world = rich();
    const before = world.trade!.money;
    expect(world.land!.height(-1000, -3500)).toBeLessThan(0);
    const portId = settle(world);
    expect(world.land!.height(-1000, -3500)).toBeGreaterThan(5);
    expect(world.trade!.money).toBeLessThan(before - ISLAND_PRICE - 0.7 * HARBOUR_PRICE);
    expect(world.estate!.ownsHarbour(portId)).toBe(true);
    const ship = world.mine[0]!;
    world.buyGoods(ship.id, 0, 500);
    expect(world.setCourse(ship.id, portId).ok).toBe(true);
    for (let i = 0; i < 60 && ship.dockedAt !== portId; i++) run(world, 60);
    expect(ship.dockedAt).toBe(portId);
    expect(world.sellGoods(ship.id, 0, 500)).toMatchObject({ ok: true, profit: expect.any(Number) });
    for (const p of world.land!.ports) expect(world.passage(world.land!.ports[portId]!.centre, p.centre, []), p.name).not.toBeNull();
  });

  it('refuses bad places', () => {
    const world = rich();
    const e = world.estate!;
    const port = world.land!.ports[7]!;
    expect(e.islandProblem(port.centre.x, port.centre.z)).toMatch(/close/);
    expect(e.islandProblem(11_000, -2000)).toMatch(/edge/);
    expect(e.planHarbour(300, 1400)).toMatch(/Buy/);
    e.buyIsland(5);
    expect(e.planHarbour(port.quay.x, port.quay.z)).toMatch(/harbour/);
    const via = { x: -1000, z: -3500 };
    world.fleet!.saveRoute([{ ...newStop(0), via: [via] }, newStop(5)]);
    expect(e.islandProblem(via.x, via.z)).toMatch(/route/);
  });

  it('never raises land under a ship', () => {
    const world = rich();
    world.place(world.mine[0]!, -1000, -3500, { x: 0, z: 0 });
    world.estate!.buildIsland(-1000, -3500);
    run(world, 700);
    expect(world.land!.islands.length).toBe(8);
    world.place(world.mine[0]!, 1500, -3500, { x: 3000, z: -3500 });
    run(world, 2);
    expect(world.land!.islands.length).toBe(9);
  });
});

it('saves land, harbours, factories and building work exactly', () => {
  const world = rich();
  settle(world);
  world.estate!.buildPlant(8, 'oilfield');
  world.estate!.buildIsland(1000, -3500);
  const copy = loadGame(saveGame(world));
  copy.coarse = true;
  expect(saveGame(copy)).toBe(saveGame(world));
  run(world, 700); run(copy, 700);
  expect(saveGame(copy)).toBe(saveGame(world));
  expect(copy.estate!.freeFuel).toBe(true);
});
