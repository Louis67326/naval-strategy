import { describe, expect, it } from 'vitest';
import { SHIP_CLASSES, shipClass } from '../src/sim/catalog';
import { expectedValue } from '../src/sim/market';
import { moneyText } from '../src/sim/trade';
import { createTradingGame, type World } from '../src/sim/world';
import { engaged } from '../src/ui/armsPanel';
import { deals } from '../src/ui/deals';
import { matches } from '../src/ui/dom';
import { MessageLog, placeIn } from '../src/ui/messages';
import { compare, findShips, priceOf } from '../src/ui/shopping';

const until = (world: World, done: () => boolean): void => { world.coarse = true; for (let i = 0; i < 300_000 && !done(); i++) world.step(); expect(done()).toBe(true); };

describe('the best trip', () => {
  it('can be bought, pays, and comes first', () => {
    for (const seed of [1, 2, 3, 4]) {
      const world = createTradingGame(seed, true);
      const ship = world.mine[0]!;
      const list = deals(world, ship);
      expect(list.length).toBeGreaterThan(3);
      const rate = list.map((d) => d.profit / (d.minutes + 1));
      expect(rate).toEqual([...rate].sort((a, b) => b - a));
      for (const d of list) {
        expect(d.profit).toBeGreaterThan(0);
        expect(d.cost).toBeLessThanOrEqual(world.trade!.money);
        expect(d.profit).toBeCloseTo(d.value - d.cost - d.fuel - d.dues, 6);
        expect(world.land!.ports[d.portId]!.maxLength).toBeGreaterThanOrEqual(ship.spec.length);
        expect(world.classOf(ship).refuses).not.toContain(d.good);
      }
    }
  });
  it('earns about what was promised for the whole trip, and then says to sell', () => {
    const world = createTradingGame(7);
    const ship = world.mine[0]!;
    const before = world.trade!.money;
    const deal = deals(world, ship)[0]!;
    expect(world.buyGoods(ship.id, deal.good!, deal.tonnes).ok).toBe(true);
    const next = deals(world, ship)[0]!;
    expect(next).toMatchObject({ kind: 'trip', good: null });
    expect(world.setCourse(ship.id, deal.portId).ok).toBe(true);
    until(world, () => ship.dockedAt === deal.portId);
    const there = deals(world, ship)[0]!;
    expect(there.kind).toBe('here');
    expect(world.sellGoods(ship.id, deal.good!, world.trade!.loaded(ship.id)).ok).toBe(true);
    const earned = world.trade!.money - before;
    expect(earned).toBeGreaterThan(0.8 * deal.profit);
    expect(earned).toBeLessThan(1.25 * deal.profit);
  }, 60_000);
  it('counts on lower prices when much is sold at once', () => {
    expect(expectedValue(0, 76, 1)).toBeCloseTo(76, -1);
    expect(expectedValue(0, 76, 60_000) / 60_000).toBeLessThan(70);
  });
  it('has nothing to offer a warship', () => {
    const world = createTradingGame(1);
    world.trade!.money = 1e7;
    expect(world.orderShip('patrol', world.mine[0]!.dockedAt!).ok).toBe(true);
    until(world, () => world.mine.length === 2);
    expect(deals(world, world.mine[1]!)).toEqual([]);
  });
});

describe('finding a ship to buy', () => {
  const world = createTradingGame(1);
  it('goes by job, price and harbour', () => {
    const all = findShips(world, { group: 'cargo', price: null, harbour: null, sort: 'price' });
    expect(all.length).toBe(SHIP_CLASSES.filter((c) => c.group === 'cargo').length);
    expect(all.map((c) => c.price)).toEqual(all.map((c) => c.price).sort((a, b) => a - b));
    const small = findShips(world, { group: 'cargo', price: null, harbour: 'all', sort: 'size' });
    const shortest = Math.min(...world.land!.ports.map((p) => p.maxLength));
    expect(small.map((c) => c.id).sort()).toEqual(SHIP_CLASSES.filter((c) => c.group === 'cargo' && c.spec.length <= shortest).map((c) => c.id).sort());
    expect(small.map((c) => c.capacity)).toEqual(small.map((c) => c.capacity).sort((a, b) => b - a));
    expect(small.map((c) => c.id)).toContain('coaster');
    for (const c of findShips(world, { group: 'war', price: 2_000_000, harbour: null, sort: 'speed' })) expect(priceOf(world, c)).toBeLessThanOrEqual(2_000_000);
    expect(findShips(world, { group: 'war', price: 'money', harbour: null, sort: 'price' })).toEqual([]);
  });
  it('sets two ships side by side and marks the better', () => {
    const rows = compare(world, shipClass('coaster'), shipClass('container'));
    const row = (label: string) => rows.find((r) => r.label === label)!;
    expect(row('Price')).toEqual({ label: 'Price', values: [moneyText(150_000), moneyText(2_500_000)], better: 0 });
    expect(row('Hold').better).toBe(1);
    expect(rows.some((r) => r.label === 'Torpedoes')).toBe(false);
    for (const a of SHIP_CLASSES) for (const b of SHIP_CLASSES) expect(compare(world, a, b).length).toBeGreaterThan(5);
  });
});

describe('messages', () => {
  it('keep what matters until it has been seen', () => {
    const log = new MessageLog();
    log.add('Coaster 1 docked at Westhaven.', 10);
    const sunk = log.add('Feeder 1 is going down.', 20, { important: true });
    log.add('Tug 1 is ready.', 30, { important: true });
    expect(log.pressing.map((m) => m.text)).toEqual(['Feeder 1 is going down.', 'Tug 1 is ready.']);
    log.see(sunk.id);
    expect(log.pressing).toHaveLength(1);
    expect(log.unseen).toBe(2);
    log.see();
    expect(log.unseen).toBe(0);
    expect(log.all).toHaveLength(3);
  });
  it('count repeats instead of listing them', () => {
    const log = new MessageLog();
    for (let i = 0; i < 5; i++) log.add('Coaster 1 was hit by a missile.', i);
    expect(log.all).toHaveLength(1);
    expect(log.all[0]!.count).toBe(5);
    for (let i = 0; i < 200; i++) log.add(`News ${i}`, 10 + i);
    expect(log.all.length).toBeLessThanOrEqual(80);
  });
  it('survive a reload, but not from another game or a broken file', () => {
    const log = new MessageLog();
    log.add('Old', 5);
    log.add('New', 900, { important: true });
    const again = new MessageLog();
    again.restore(log.save(), 1000);
    expect(again.all.map((m) => m.text)).toEqual(['New', 'Old']);
    expect(again.pressing).toHaveLength(1);
    again.add('Later', 1001);
    expect(new Set(again.all.map((m) => m.id)).size).toBe(3);
    again.restore(log.save(), 100);
    expect(again.all.map((m) => m.text)).toEqual(['Old']);
    again.restore('{{', 100);
    expect(again.all).toHaveLength(0);
  });
  it('lead to the ship or harbour they name', () => {
    const ships = [{ id: 4, name: 'Coaster 1' }, { id: 9, name: 'Coaster 12' }];
    const ports = [{ id: 2, name: 'Westhaven' }];
    expect(placeIn('Coaster 12 docked at Westhaven.', ships, ports)).toEqual({ ship: 9 });
    expect(placeIn('The factory at Westhaven is ready.', ships, ports)).toEqual({ port: 2 });
    expect(placeIn('Fog is coming.', ships, ports)).toBeNull();
  });
});

it('weapons show only when there is something to aim at', () => {
  const world = createTradingGame(3);
  world.trade!.money = 1e7;
  world.orderShip('destroyer', world.mine[0]!.dockedAt!);
  until(world, () => world.mine.length === 2);
  const ship = world.mine[1]!;
  expect(engaged(world, ship)).toBe(false);
  world.place(ship, 10_500, 10_500, { x: 11_000, z: 11_000 });
  for (const s of [...world.contacts!.list.keys()]) world.contacts!.list.delete(s);
  expect(engaged(world, ship)).toBe(false);
  world.setAim(ship.id, { kind: 'point', x: 9000, z: 9000 });
  expect(engaged(world, ship)).toBe(true);
});

it('search finds every word, in any order', () => {
  expect(matches('grain west', 'Westhaven', 'Coal, Grain')).toBe(true);
  expect(matches('', 'x')).toBe(true);
  expect(matches('oil', 'Westhaven')).toBe(false);
});
