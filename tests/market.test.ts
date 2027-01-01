import { describe, expect, it } from 'vitest';
import { SHIP_CLASSES, bulkIn, shipClass } from '../src/sim/catalog';
import { Land, PORT_DEFINITIONS } from '../src/sim/land';
import { GOODS, Market, PORT_TRADE, goodIndex } from '../src/sim/market';
import { MAX_FLEET, STARTING_MONEY, Trade } from '../src/sim/trade';

const land = new Land();
const coaster = shipClass('coaster');

describe('market', () => {
  it('has a trade profile for every port, with a buyer for everything made', () => {
    expect(PORT_TRADE.length).toBe(PORT_DEFINITIONS.length);
    for (const g of GOODS) {
      expect(PORT_TRADE.some((p) => p.makes.includes(g.id)), g.id).toBe(true);
      expect(PORT_TRADE.some((p) => p.needs.includes(g.id)), g.id).toBe(true);
    }
  });
  it('charges more as you buy and pays less as you sell', () => {
    const m = new Market(7);
    expect(m.costOf(0, 2000)).toBeGreaterThan(2 * m.costOf(0, 1000));
    expect(m.valueOf(0, 2000)).toBeLessThan(2 * m.valueOf(0, 1000));
    const before = m.quote(0).buy;
    m.stock[0]! -= 2000;
    expect(m.quote(0).buy).toBeGreaterThan(before);
  });
  it('matches adding up the price of each tonne, including at the price limits', () => {
    const m = new Market(0);
    for (const stock of [3000, 30000, 200000]) {
      m.stock[0] = stock;
      const quoted = m.costOf(0, 2500);
      let sum = 0;
      for (let i = 0; i < 2500; i++) { sum += m.quote(0).buy; m.stock[0]! -= 1; }
      expect(quoted / sum).toBeCloseTo(1, 2);
    }
  });
  it('gives no profit from buying and selling in the same port', () => {
    for (let port = 0; port < 8; port++) for (let good = 0; good < GOODS.length; good++) {
      for (const tonnes of [1, 100, 500]) {
        const m = new Market(port);
        const cost = m.costOf(good, tonnes);
        m.stock[good]! -= tonnes;
        expect(m.valueOf(good, tonnes)).toBeLessThan(cost);
      }
    }
  });
  it('recovers after a large sale', () => {
    const m = new Market(0);
    const usual = m.quote(0).sell;
    m.stock[0]! += 100_000;
    m.recover(1);
    expect(m.quote(0).sell).toBeLessThan(usual * 0.85);
    for (let i = 0; i < 3600; i++) m.recover(1);
    expect(m.quote(0).sell / usual).toBeGreaterThan(0.99);
  });
});

describe('harbours never run out', () => {
  it('fill every ship that fits with every good it carries, ten times in a row', () => {
    for (const type of SHIP_CLASSES.filter((c) => c.group === 'cargo')) {
      const t = new Trade(land);
      t.money = 1e12;
      for (const port of land.ports.filter((p) => p.maxLength >= type.spec.length)) {
        GOODS.forEach((g, good) => {
          if (type.refuses.includes(g.id)) return;
          for (let i = 0; i < 10; i++) {
            const n = t.maxBuy(i, type, port.id, good);
            expect(n).toBe(Math.floor(type.capacity / bulkIn(type, good)));
            expect(t.buy(i, type, port.id, good, n).ok).toBe(true);
            t.forget(i);
          }
          expect(t.markets[port.id]!.quote(good).buy).toBeLessThanOrEqual(2.5 * 1.02 * g.base + 1e-6);
          for (let i = 0; i < 400; i++) t.markets[port.id]!.recover(10);
        });
      }
    }
  });
  it('charge at most 30% more after filling the largest ship with local goods', () => {
    for (const type of SHIP_CLASSES.filter((c) => c.group === 'cargo')) {
      for (const port of land.ports.filter((p) => p.maxLength >= type.spec.length)) {
        for (const id of port.makes.filter((g) => !type.refuses.includes(g))) {
          const m = new Market(port.id);
          const good = goodIndex(id);
          const before = m.quote(good).buy;
          m.take(good, Math.floor(type.capacity / bulkIn(type, good)));
          expect(m.quote(good).buy / before, `${port.name} ${id}`).toBeLessThanOrEqual(1.3);
        }
      }
    }
  });
  it('give no free money when empty', () => {
    const m = new Market(0);
    m.stock[0] = 100;
    const cost = m.costOf(0, 5000);
    m.take(0, 5000);
    expect(m.stock[0]).toBe(0);
    expect(m.valueOf(0, 5000)).toBeLessThan(cost);
  });
});

describe('trading', () => {
  it('conserves money and cargo', () => {
    const t = new Trade(land);
    const stock = t.markets[7]!.stock[0]!;
    const cost = t.markets[7]!.costOf(0, 1000);
    expect(t.buy(1, coaster, 7, 0, 1000).ok).toBe(true);
    expect(t.money).toBe(STARTING_MONEY - cost);
    expect(t.markets[7]!.stock[0]).toBe(stock - 1000);
    expect(t.hold(1)).toEqual([{ good: 0, tonnes: 1000, paid: cost, here: { portId: 7, tonnes: 1000 } }]);
    const value = t.markets[0]!.valueOf(0, 400);
    expect(t.sell(1, 0, 0, 400).ok).toBe(true);
    expect(t.money).toBe(STARTING_MONEY - cost + value);
    expect(t.carrying(1, 0)).toBe(600);
  });
  it('refuses impossible deals and changes nothing', () => {
    const t = new Trade(land);
    const before = JSON.stringify(t.save());
    for (const n of [0, -5, 1.5, NaN, 3001]) expect(t.buy(1, coaster, 7, 0, n).ok).toBe(false);
    expect(t.buy(1, coaster, 3, goodIndex('oil'), 10).ok).toBe(false);
    expect(t.sell(1, 7, 0, 1).ok).toBe(false);
    expect(t.order('freighter', 7, 0, 1).ok).toBe(false);
    t.money = 1e9;
    expect(t.order('coaster', 4, 0, 1).ok).toBe(false); // no yard
    expect(t.order('coaster', 7, 0, MAX_FLEET).ok).toBe(false); // fleet full
    t.money = STARTING_MONEY;
    expect(JSON.stringify(t.save())).toBe(before);
  });
  it('never lets money run out for good', () => {
    const t = new Trade(land);
    t.payRunning(1e9);
    expect(t.money).toBe(0);
    expect(t.relieve()).toBe(true);
    expect(t.maxBuy(1, coaster, 7, 0)).toBeGreaterThan(100);
    expect(t.relieve()).toBe(false);
  });
  it('lets a sensible trader afford a freighter in a fair number of trips', () => {
    const t = new Trade(land);
    let port = 7;
    let trips = 0;
    while (t.money < 400_000 && trips < 40) {
      let best = { gain: 0, good: 0, to: 0, n: 0 };
      for (let good = 0; good < GOODS.length; good++) {
        const n = t.maxBuy(1, coaster, port, good);
        for (let to = 0; to < 8; to++) {
          if (to === port) continue;
          const gain = t.markets[to]!.valueOf(good, n) - t.markets[port]!.costOf(good, n);
          if (gain > best.gain) best = { gain, good, to, n };
        }
      }
      if (best.gain > 0) t.buy(1, coaster, port, best.good, best.n);
      port = best.gain > 0 ? best.to : (port + 1) % 8;
      t.recover(900);
      if (best.gain > 0) t.sell(1, port, best.good, best.n);
      trips++;
    }
    console.log('trips to freighter:', trips);
    expect(trips).toBeGreaterThanOrEqual(4);
    expect(trips).toBeLessThanOrEqual(14);
  });
});
