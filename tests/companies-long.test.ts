import { expect, it } from 'vitest';
import { SHIP_CLASSES, bulkIn } from '../src/sim/catalog';
import { GOODS, goodIndex } from '../src/sim/market';
import { createTradingGame } from '../src/sim/world';

it('keeps the companies in business for twenty hours, and harms nobody', () => {
  const world = createTradingGame(1, true);
  world.focusId = 0;
  world.coarse = true;
  const { companies, trade, estate } = world;
  const mine = world.mine[0]!;
  const money = trade!.money;
  const traded = new Set<number>();
  for (let hour = 1; hour <= 20; hour++) {
    for (const end = hour * 3600; world.time < end;) world.step();
    for (const s of world.traffic!.merchants()) if (s.dockedAt !== null) traded.add(s.dockedAt);
    expect(companies!.list.length, `${hour} h`).toBeGreaterThanOrEqual(2);
    for (const c of companies!.list) {
      expect(Math.abs(c.opening + Object.values(c.books).reduce((a, b) => a + b, 0) - c.money)).toBeLessThan(1);
      expect(companies!.loose(c)).toBeGreaterThanOrEqual(0);
      // Nobody ends up owning everything.
      expect(companies!.harbours(c).length).toBeLessThanOrEqual(2);
      expect(companies!.plants(c).length).toBeLessThan(estate!.plants.length / 2);
      const all = companies!.list.reduce((a, o) => a + companies!.value(o), 0);
      expect(companies!.value(c)).toBeLessThan(0.75 * all);
    }
  }
  // We did nothing, so nothing was done to us.
  expect(mine.hitsTaken).toBe(0);
  expect(mine.damage.damaged).toBe(false);
  expect(trade!.money).toBe(money);
  // Every harbour is open, and can fill a ship.
  expect(traded.size).toBeGreaterThan(4);
  for (const port of world.land!.ports) {
    // A kind of ship that takes something made here; oil and gas need their own.
    const type = SHIP_CLASSES.find((c) => c.group === 'cargo' && c.spec.length <= port.maxLength && port.makes.some((g) => !c.refuses.includes(g)))!;
    const ship = world.berthNew(type.spec, port.id);
    trade!.money = 1e8;
    const good = port.makes.map(goodIndex).find((g) => !type.refuses.includes(GOODS[g]!.id))!;
    expect(trade!.maxBuy(ship.id, type, port.id, good), port.name).toBeGreaterThanOrEqual(Math.floor(type.capacity / bulkIn(type, good)) - 1);
  }
}, 400_000);
